import {test} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {execFileSync} from "node:child_process";
import {mkdtemp,mkdir,readFile,realpath,rm,writeFile} from "node:fs/promises";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
process.env.PAASTACODE_HOME=resolve(".artifacts/workspace-helper-engine-"+process.pid);
const {CodeRuntime,providerConfig}=await import("../src/runtime.mjs");
const {sessionPermissions}=await import("../src/access.mjs");
const {workspaceHelper,helperTools}=await import("../src/workspace-helpers.mjs");
test("pinned engine discovers and runs legacy and parallel read-only tools without requiring write approval",{timeout:85000},async()=>{
  const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paastacode-helpers-"))),providerResults=[];
  const runtime=new CodeRuntime(root);
  const marker="never-return-my-script-or-secret";
  const body=JSON.stringify({scripts:{test:"node task.js",lint:marker,build:"npm run lint"},dependencies:{privateDep:marker}});
  const git=(...args)=>execFileSync("git",args,{cwd:root,stdio:"ignore",windowsHide:true});
  await mkdir(join(root,"src"));
  await writeFile(join(root,"package.json"),body);
  await writeFile(join(root,"src/fixture.ts"),"export const fixtureCaption = 'sample';\nexport const another = 2;\n");
  await writeFile(join(root,".env"),marker);
  await writeFile(join(root,"fixture.log"),"error TS2322: "+marker+"\n");
  git("init","-q");git("add","package.json");
  const plan=JSON.parse(await workspaceHelper(root,"project_brief"));
  assert.deepEqual(plan.npmScripts,["build","lint","test"]);assert.deepEqual(plan.folders,["src"]);
  assert(!JSON.stringify(plan).includes(marker));
  const status=JSON.parse(await workspaceHelper(root,"git_changes"));
  assert.equal(status.staged,1);assert.deepEqual(status.paths,["A  package.json","?? fixture.log","?? src/"]);assert.equal(status.omitted,1);
  assert.equal(JSON.parse(await workspaceHelper(join(root,"src"),"git_changes")).available,false);
  await assert.rejects(workspaceHelper(root,"project_brief",{path:"../"}));
  let budgetDenied=0;const batches=[];
  const legacyNames=["paasta_workspace_code_map","paasta_workspace_git_changes","paasta_workspace_project_brief"];
  const provider=createServer(async(req,res)=>{
    if(req.method==="GET"){
      assert.equal(req.headers.authorization,"Bearer budget-test");
      return res.writeHead(200,{"content-type":"application/json"}).end(JSON.stringify({id:"00000000-0000-4000-8000-000000000001",limitToman:50000}));
    }
    let raw="";for await(const chunk of req)raw+=chunk;
    const input=JSON.parse(raw);
    if(JSON.stringify(input.messages).includes("simulated-budget-limit-only")){
      budgetDenied++;
      assert.equal(req.headers["x-paasta-task-budget"],undefined);
      return res.writeHead(409,{"content-type":"application/json"}).end(JSON.stringify({error:{code:"task_budget_exceeded"}}));
    }
    const results=input.messages.filter(m=>m.role==="tool");
    const names=(input.tools||[]).map(t=>t.function.name).filter(n=>n.startsWith("paasta_workspace_"));
    const isBatch=JSON.stringify(input.messages).includes("run the parallel fixture");
    if(results.length){
      if(isBatch)batches.push({results,names});
      else providerResults.push({results,names,tools:(input.tools||[]).map(t=>t.function.name)});
    }
    const operations=[
      {tool:"read_ranges",id:"a",args:{ranges:[{path:"src/fixture.ts",start:1,end:1}]}},
      {tool:"project_scripts",id:"b"},
      {tool:"list_tree",id:"c",args:{path:"src",depth:1,limit:10}},
      {tool:"source_outline",id:"d",args:{paths:["src/fixture.ts"]}},
      {tool:"find_project_paths",id:"e",args:{filter:"fixture"}},
      {tool:"dependency_inventory",id:"f",args:{paths:["package.json"]}},
      {tool:"check_json_file",id:"g",args:{path:"package.json"}},
      {tool:"diagnose_build_log",id:"h",args:{paths:["fixture.log"]}},
      {tool:"development_inventory",id:"i"}, {tool:"locate_symbols",id:"j",args:{paths:["src/fixture.ts"],symbols:["fixtureCaption"]}}, {tool:"source_imports",id:"k",args:{paths:["src/fixture.ts"]}}, {tool:"find_references",id:"l",args:{folder:"src",symbol:"fixtureCaption"}}
    ];
    const delta=results.length?{content:"Fixture results received."}:isBatch?
      {tool_calls:[{index:0,id:"call_workspace_batch",type:"function",function:{name:"paasta_workspace_workspace_batch",arguments:JSON.stringify({operations})}}]}:
      {tool_calls:legacyNames.map((name,index)=>({index,id:"call_workspace_"+index,type:"function",function:{name,arguments:"{}"}}))};
    const finish=delta.tool_calls?"tool_calls":"stop";
    res.writeHead(200,{"Content-Type":"text/event-stream"});
    for(const [d,f] of [[delta,null],[{},finish]])res.write("data: "+JSON.stringify({id:"synthetic",object:"chat.completion.chunk",created:1,model:"synthetic",choices:[{index:0,delta:d,finish_reason:f}],usage:{prompt_tokens:10,completion_tokens:10,total_tokens:20}})+"\n\n");
    res.end("data: [DONE]\n\n");
  });
  await new Promise(r=>provider.listen(0,"127.0.0.1",r));
  try{
    runtime.budgetBridge={url:"http://127.0.0.1:"+provider.address().port+"/budget",capability:"budget-test"};
    await runtime.start(providerConfig([{id:"synthetic",supported_parameters:["tools"],input_toman_per_million:10,output_toman_per_million:30}],"fixture","http://127.0.0.1:"+provider.address().port));
    assert.equal((await runtime.call("/mcp")).paasta_workspace?.status,"connected");
    for(const stage of ["plan","build"]){
      const session=await runtime.call("/session",{method:"POST",body:{title:"Local tool fixture "+stage,permission:sessionPermissions("review",stage)}});
      await runtime.call("/session/"+session.id+"/prompt_async",{method:"POST",body:{agent:stage==="plan"?"paasta-plan":"build",model:{providerID:"paasta",modelID:"synthetic"},parts:[{type:"text",text:"Summarize package commands and local changes."}]}});
      for(let i=0;i<100;i++){
        const permissions=await runtime.call("/permission");
        assert(!permissions.some(p=>p.sessionID===session.id),"Read-only built-in should not request approval");
        if(providerResults.length>=(stage==="plan"?1:2))break;
        await new Promise(r=>setTimeout(r,150));
      }
      const result=providerResults[stage==="plan"?0:1];
      assert.deepEqual(result?.names.sort(),[...helperTools.map(x=>"paasta_workspace_"+x.name),...(stage==="build"?["paasta_workspace_change_file"]:[])].sort());
      assert.equal(result.results.length,3);
      assert(result.tools.includes('websearch'),'General development chat offers the built-in web search');
      assert(result.tools.includes('read')&&result.tools.includes('grep'));
      const data=JSON.stringify(result.results);
      assert(data.length<1250&&data.includes("npmScripts")&&data.includes("staged"));
      assert(!data.includes(marker)&&!data.includes(".env"));
    }
    const batchSession=await runtime.call("/session",{method:"POST",body:{title:"Parallel fixture",permission:sessionPermissions("review","build")}});
    await runtime.call("/session/"+batchSession.id+"/prompt_async",{method:"POST",body:{agent:"build",model:{providerID:"paasta",modelID:"synthetic"},parts:[{type:"text",text:"Please run the parallel fixture."}]}});
    for(let i=0;i<100&&!batches.length;i++){
      const permissions=await runtime.call("/permission");
      assert(!permissions.some(p=>p.sessionID===batchSession.id));
      if(!batches.length)await new Promise(r=>setTimeout(r,150));
    }
    assert.equal(batches[0]?.results.length,1);
    const batch=JSON.parse(batches[0].results[0].content);
    assert.deepEqual(batch.results.map(x=>[x.id,x.ok]),[["a",true],["b",true],["c",true],["d",true],["e",true],["f",true],["g",true],["h",true],["i",true],["j",true],["k",true],["l",true]]);
    assert.equal(batch.peakParallel,4);
    assert.match(JSON.stringify(batch.results[4]),/src\/fixture\.ts/);
    assert.match(JSON.stringify(batch.results[5]),/"directOnly":true/);
    assert.match(JSON.stringify(batch.results[6]),/"rootType":"object"/);
    assert.match(JSON.stringify(batch.results[7]),/"code":"TS2322"/);
    assert.match(JSON.stringify(batch.results[8]),/"programsLaunched":0/);
    assert.match(JSON.stringify(batch.results[9]),/"name":"fixtureCaption"/);
    assert.match(JSON.stringify(batch.results[10]),/"imports":\[\]/);
    assert.match(JSON.stringify(batch.results[3]),/"line":1,"name":"fixtureCaption","kind":"const"/);
    assert.match(JSON.stringify(batch.results[11]),/"line":1,"column":14/);
    assert(JSON.stringify(batch).includes("fixtureCaption")&&!JSON.stringify(batch).includes(marker));

    const budgetSession=await runtime.call("/session",{method:"POST",body:{title:"Budget fixture",permission:sessionPermissions("review","build")}});
    await runtime.call("/session/"+budgetSession.id+"/prompt_async",{method:"POST",body:{agent:"build",model:{providerID:"paasta",modelID:"synthetic"},parts:[{type:"text",text:"simulated-budget-limit-only"}]}});
    let last;
    for(let i=0;i<60;i++){
      const state=(await runtime.call("/session/status"))[budgetSession.id];
      assert.notEqual(state?.type,"retry","the 409 spending decision must not be retried");
      last=(await runtime.call("/session/"+budgetSession.id+"/message")).at(-1)?.info;
      if(last?.error&&(!state||state.type==="idle"))break;
      await new Promise(r=>setTimeout(r,150));
    }
    assert.match(JSON.stringify(last?.error),/task_budget_exceeded|بودجهٔ این تسک/);
    assert.equal(budgetDenied,1);
    assert.equal(await readFile(join(root,"package.json"),"utf8"),body);
    assert.equal(await readFile(join(root,".env"),"utf8"),marker);
  }finally{
    await runtime.stop();provider.closeAllConnections();await new Promise(r=>provider.close(r));
    assert(root.startsWith(join(base,"paastacode-helpers-")));await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  }
});
