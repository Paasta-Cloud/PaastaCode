import {test} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {createHash} from "node:crypto";
import {mkdtemp,mkdir,readFile,realpath,rm,writeFile,link,symlink,lstat} from "node:fs/promises";
import {join,resolve,basename,sep} from "node:path";
import {tmpdir} from "node:os";
import {changeWorkspaceFile,changeFilePermission,workspaceChangeReview} from "../src/workspace-change.mjs";
import {workspaceInspect} from "../src/workspace-inspect.mjs";
import {sessionPermissions} from "../src/access.mjs";
process.env.PAASTACODE_HOME=resolve(".artifacts/workspace-change-"+process.pid);
const {CodeRuntime,providerConfig}=await import("../src/runtime.mjs");
const hash=text=>createHash("sha256").update(text).digest("hex");
async function withFolder(fn){
  const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paasta-change-")));
  try{await fn(root);}
  finally{
    assert.equal(root,join(base,basename(root)));
    assert(root.startsWith(base+sep+"paasta-change-"));
    await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  }
}
test("create, unique replace, copy, move and permanent remove use exact bytes and never overwrite a destination",()=>withFolder(async root=>{
  await mkdir(join(root,"src"));
  const c=args=>changeWorkspaceFile(root,args),body="\uFEFFconst a = 1;\r\n";
  assert.deepEqual((await c({action:"create",path:"src/alpha.js",text:body})).lineChanges,{added:1,removed:0,exact:true});
  const overview=JSON.parse(await workspaceInspect(root,"file_overview",{paths:["src/alpha.js"]}));
  assert.equal(overview.results[0].sha256,hash(body));
  await assert.rejects(c({action:"create",path:"src/alpha.js",text:"overwritten"}),/destination_exists/);
  const a=await c({action:"replace",path:"src/alpha.js",expected:hash(body),find:"1",text:"2"});
  const changed=body.replace("1","2");
  assert.deepEqual(a.lineChanges,{added:1,removed:1,exact:true});assert.equal(a.sha256,hash(changed));assert.equal(await readFile(join(root,"src/alpha.js"),"utf8"),changed);
  await assert.rejects(c({action:"remove",path:"src/alpha.js",expected:hash(body)}),/file_changed/);
  await c({action:"copy",path:"src/alpha.js",destination:"src/copy.js",expected:a.sha256});
  await assert.rejects(c({action:"move",path:"src/alpha.js",destination:"src/copy.js",expected:a.sha256}),/destination_exists/);
  await c({action:"move",path:"src/alpha.js",destination:"src/step.js",expected:a.sha256});
  await assert.rejects(lstat(join(root,"src/alpha.js")),/ENOENT/);
  assert.equal(await readFile(join(root,"src/step.js"),"utf8"),changed);
  await c({action:"remove",path:"src/step.js",expected:a.sha256});
  await assert.rejects(lstat(join(root,"src/step.js")),/ENOENT/);
  assert.equal(await readFile(join(root,"src/copy.js"),"utf8"),changed);
}));
test("invalid paths, junctions, hard links and ambiguous edits do not mutate files",()=>withFolder(async root=>{
  const c=args=>changeWorkspaceFile(root,args),body="aaa\n";
  await mkdir(join(root,"src"));await writeFile(join(root,"src/base.js"),body);
  await link(join(root,"src/base.js"),join(root,"src/second.js"));
  await assert.rejects(c({action:"remove",path:"src/base.js",expected:hash(body)}),/unavailable_path/);
  await rm(join(root,"src/second.js"));
  await assert.rejects(c({action:"replace",path:"src/base.js",expected:hash(body),find:"aa",text:"b"}),/replacement_not_unique/);
  const sensitive="-----BEGIN PRIVATE KEY-----";
  await assert.rejects(c({action:"create",path:"src/odd.txt",text:sensitive}),/sensitive_file/);
  for(const path of ["../outside.js","src/.env","src/auth-tokens.json","src/CON.txt","src/abc.js:stream","src\\base.js","/base.js"])
    await assert.rejects(c({action:"create",path,text:"read-only fixture"}),/invalid_path/);
  await symlink(join(root,"src"),join(root,"linked"),process.platform==="win32"?"junction":"dir");
  await assert.rejects(c({action:"create",path:"linked/new.js",text:"no"}),/unavailable_path/);
  assert.equal(await readFile(join(root,"src/base.js"),"utf8"),body);
}));
test("pinned engine offers file changes in build only, Review asks and Full Access runs without prompts",{timeout:85000},()=>withFolder(async root=>{
  const runtime=new CodeRuntime(root),shown={},results={};
  const wait=async fn=>{for(let i=0;i<130;i++){const value=await fn();if(value)return value;await new Promise(r=>setTimeout(r,150));}throw Error("Timed out");};
  const provider=createServer(async(req,res)=>{
    let raw=""; for await(const chunk of req)raw+=chunk;
    const input=JSON.parse(raw);
    const task=[...input.messages].reverse().find(m=>m.role==="user")?.content;
    const stage=JSON.stringify(task).match(/fixture-(plan|create|remove)/)?.[1];
    if(!stage){res.writeHead(400).end();return;}
    const name=changeFilePermission;
    const available=!!input.tools?.some(t=>t.function.name===name);
    shown[stage]=available;
    const tool=input.messages.filter(m=>m.role==="tool").at(-1);
    if(tool)results[stage]=tool.content;
    const call=available&&!tool&&stage!=="plan";
    const args=stage==="create"?{action:"create",path:"sample.js",text:"const sample = 2;\n"}:
      {action:"remove",path:"sample.js",expected:hash("const sample = 2;\n")};
    const delta=call?{tool_calls:[{index:0,id:"call_"+stage,type:"function",function:{name,arguments:JSON.stringify(args)}}]}:{content:"Fixture complete."};
    res.writeHead(200,{"content-type":"text/event-stream"});
    for(const [d,f] of [[delta,null],[{},call?"tool_calls":"stop"]])res.write("data: "+JSON.stringify({id:"synthetic",object:"chat.completion.chunk",created:1,model:"synthetic",choices:[{index:0,delta:d,finish_reason:f}],usage:{prompt_tokens:10,completion_tokens:10,total_tokens:20}})+"\n\n");
    res.end("data: [DONE]\n\n");
  });
  await new Promise(r=>provider.listen(0,"127.0.0.1",r));
  try{
    await runtime.start(providerConfig([{id:"synthetic",supported_parameters:["tools"],input_toman_per_million:10,output_toman_per_million:30}],"fixture","http://127.0.0.1:"+provider.address().port));
    for(const stage of ["plan","create","remove"]){
      const plan=stage==="plan";
      const s=await runtime.call("/session",{method:"POST",body:{title:"File tool test",permission:sessionPermissions(stage==="remove"?"full":"review",plan?"plan":"build")}});
      await runtime.call("/session/"+s.id+"/prompt_async",{method:"POST",body:{agent:plan?"paasta-plan":"build",model:{providerID:"paasta",modelID:"synthetic"},parts:[{type:"text",text:"fixture-"+stage}]}});
      if(plan){
        await wait(()=>Object.hasOwn(shown,stage));assert.equal(shown.plan,false);continue;
      }
      if(stage==="remove"){
        for(let i=0;i<130&&!results[stage];i++){
          assert(!(await runtime.call("/permission")).some(p=>p.sessionID===s.id),"Full Access must not show a prompt");
          await new Promise(r=>setTimeout(r,150));
        }
        assert.match(JSON.stringify(results[stage]),/removed.*1/);
        await assert.rejects(lstat(join(root,"sample.js")),/ENOENT/);
        continue;
      }
      const pending=await wait(async()=>(await runtime.call("/permission")).find(p=>p.sessionID===s.id));
      assert.equal(pending.permission,changeFilePermission);
      const review=await workspaceChangeReview(runtime,pending);assert.equal(review?.preview.path,"sample.js");assert.equal(review.preview.action,stage);
      await assert.rejects(lstat(join(root,"sample.js")),/ENOENT/);
      await runtime.call("/permission/"+pending.id+"/reply",{method:"POST",body:{reply:"once"}});
      await wait(()=>results[stage]);assert.match(JSON.stringify(results[stage]),/sha256/);
      assert.equal(await readFile(join(root,"sample.js"),"utf8"),"const sample = 2;\n");
    }
  }finally{await runtime.stop();provider.closeAllConnections();await new Promise(r=>provider.close(r));}
}));


test("app broker binds Review to a fresh preview and clears a pending file operation after Full Access",async()=>{
  const {startServer}=await import("../src/server.mjs");
  const session={id:"ses_fixture",directory:process.cwd()};
  let pending=true,actionPath="example.js",replies=0;
  const permission={id:"per_fixture",permission:changeFilePermission,sessionID:session.id,tool:{messageID:"msg_fixture",callID:"call_fixture"}};
  const account={credentials:{token:"fixture",aiKey:"fixture"},context:async()=>({account:{id:"file-review-fixture",tenantId:"test"},models:[]})};
  const runtime={url:"http://127.0.0.1:1",async stop(){},async call(path,opts={}){
    if(path==="/session")return [session];
    if(path==="/session/"+session.id)return session;
    if(path==="/session/"+session.id+"/message/msg_fixture")return {info:{id:"msg_fixture",sessionID:session.id},
      parts:[{tool:changeFilePermission,callID:"call_fixture",state:{status:"running",input:{action:"remove",path:actionPath,expected:hash("data")}}}]};
    if(path==="/permission")return pending?[permission]:[];
    if(path==="/permission/per_fixture/reply"){assert.equal(opts.body.reply,"once");pending=false;replies++;return true;}
    throw Error("Unexpected fixture request");
  }};
  const app=await startServer({account,runtime});
  const headers={Authorization:"Bearer "+app.capability,"Content-Type":"application/json"};
  const get=path=>fetch(app.url+"/api/"+path,{headers});
  const post=(path,b)=>fetch(app.url+"/api/"+path,{method:"POST",headers,body:JSON.stringify(b)});
  try{
    await get("state");assert.equal((await post("access",{mode:"review"})).status,200);
    await new Promise(r=>setTimeout(r,1200));assert.equal(replies,0);
    const [item]=await (await get("permissions")).json();assert.equal(item.workspaceChange.preview.path,"example.js");
    assert.equal((await post("permission",{id:permission.id,reply:"once"})).status,409);
    actionPath="other.js";
    assert.equal((await post("permission",{id:permission.id,reply:"once",workspaceChangeVersion:item.workspaceChange.version})).status,409);
    const [fresh]=await (await get("permissions")).json();
    assert.equal(fresh.workspaceChange.preview.path,"other.js");
    assert.equal((await post("permission",{id:permission.id,reply:"once",workspaceChangeVersion:fresh.workspaceChange.version})).status,200);
    assert.equal(replies,1);
    pending=true;assert.equal((await post("access",{mode:"full"})).status,200);
    for(let i=0;i<30&&pending;i++)await new Promise(r=>setTimeout(r,100));
    assert.equal(pending,false);assert.equal(replies,2);assert.deepEqual(await (await get("permissions")).json(),[]);
  }finally{await app.close();}
});

