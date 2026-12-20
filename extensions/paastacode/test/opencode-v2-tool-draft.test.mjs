import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, mkdir, realpath, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,dirname,basename} from "node:path";
import {createLocalToolDrafts,parseToolDraft,runToolDraft} from "../src/opencode-v2-tool-draft.mjs";

const proposed={name:"sort-lines",description:"Sort input lines in descending order.",operation:"text.sort-lines",options:{order:"desc"}};
const raw=JSON.stringify(proposed);
test("only declarative pure operations and bounded own JSON paths are executable",()=>{
 assert.equal(runToolDraft(parseToolDraft(raw),"z\nb\nc"),"z\nc\nb");
 const fence=String.fromCharCode(96).repeat(3),wrapped=fence+"json\n"+raw+"\n"+fence;
 assert.deepEqual(parseToolDraft(wrapped),parseToolDraft(raw));
 assert.throws(()=>parseToolDraft("The result is:\n"+wrapped),{code:"tool-draft-invalid"});
 assert.throws(()=>parseToolDraft(wrapped+"\n"+wrapped),{code:"tool-draft-invalid"});
 assert.equal(runToolDraft(parseToolDraft(JSON.stringify({...proposed,operation:"json.select",options:{path:["rows",0,"name"]}})),'{"rows":[{"name":"sample"}]}'),'"sample"');
 for(const draft of [{...proposed,endpoint:"https://fixture.invalid"},{...proposed,operation:"shell"},{...proposed,operation:"json.select",options:{path:["__proto__"]}}, {...proposed,options:{order:"asc",url:"x"}}])
   assert.throws(()=>parseToolDraft(JSON.stringify(draft)),{code:"tool-draft-invalid"});
 assert.throws(()=>runToolDraft(parseToolDraft(raw),"x".repeat(16385)),{code:"tool-draft-invalid-input"});
});
test("draft creation, exact revision, single-use save, persisted isolation, no second model dispatch",async()=>{
 const state=new Map(),sample={owner:"fixture",session:"ses_fixture",revision:1,current:()=>true};
 const make=()=>createLocalToolDrafts({load:o=>state.get(o),store:(o,rows)=>state.set(o,rows)});
 const lane=make();let calls=0;
 const input={id:"ses_fixture",model:"fixture",brief:"Sort lines descending",approved:true};
 const dispatch=async()=>{calls++;return raw;};
 await assert.rejects(lane.propose(sample,{...input,approved:false},dispatch),{status:403});
 const draft=await lane.propose(sample,input,dispatch);
 assert.equal(state.size,0);
 const save={id:"ses_fixture",reviewId:draft.review.id,approved:true};
 for(const changed of [{session:"ses_other"},{owner:"other"},{revision:2}])await assert.rejects(lane.save({...sample,...changed},save),{status:404});
 const {tool}=await lane.save(sample,save);
 await assert.rejects(lane.save(sample,save),{status:404});
 const resumed=make();
 assert.deepEqual((await resumed.list(sample)).tools,[tool]);
 assert.deepEqual(await resumed.list({...sample,owner:"other"}),{tools:[]});
 assert.deepEqual(await resumed.run(sample,{id:sample.session,toolId:tool.id,input:"a\nz",approved:true}),{output:"z\na"});
 assert.equal(calls,1);
});
const binary=process.env.PAASTACODE_V2_LIVE_TEST_BINARY;
test("normal local Paasta API drafts with actual pinned V2 exactly once and only runs approved saved data transforms",{skip:!binary,timeout:35000},async()=>{
 const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paasta-tool-draft-")));
 const workspace=join(root,"workspace"),home=join(root,"state");await mkdir(workspace);await mkdir(home);
 const old=process.env.PAASTACODE_HOME;process.env.PAASTACODE_HOME=home;
 const {OpenCodeV2Runtime}=await import("../src/opencode-v2-runtime.mjs");
 const {startServer}=await import("../src/server.mjs");
 let app,count=0,error;
 const provider=createServer(async(req,res)=>{
    try{
      const payload=JSON.parse(await Array.fromAsync(req).then(chunks=>Buffer.concat(chunks).toString()));
      assert.equal(req.url,"/api/ai/v1/chat/completions");
      assert.equal(payload.model,"fixture");
      const calls=count;
      if(calls===0){
        assert.equal(payload.tools,undefined);
        assert.match(payload.messages.at(-1).content,/approved data tool|declarative local data tool/);
      }else if(calls===1){
        assert.equal(payload.tools.length,1);
        assert.equal(payload.tools[0].function.name,"paasta_scope_project_data_transform");
        assert.deepEqual(payload.tools[0].function.parameters,{type:"object",additionalProperties:false,required:[],properties:{}});
        assert.doesNotMatch(JSON.stringify(payload),/selected-input-A|selected-input-Z|tool_[0-9a-f]{32}/);
      }else{
        assert.equal(payload.tools,undefined);
        assert.deepEqual(JSON.parse(payload.messages.at(-1).content),{code:"project-data-transform-ok",toolName:"sort-lines",output:"selected-input-Z\nselected-input-A"});
      }
      assert.doesNotMatch(JSON.stringify(payload),/paasta-tool-draft-|secret-input/);
      count++;
      res.writeHead(200,{"Content-Type":"text/event-stream"});
      const frame=(delta,reason=null)=>"data: "+JSON.stringify({id:"chatcmpl-fixture",object:"chat.completion.chunk",created:1,model:"fixture",choices:[{index:0,delta,finish_reason:reason}]})+"\n\n";
      const call={index:0,id:"call_project_data_fixture",type:"function",function:{name:"paasta_scope_project_data_transform",arguments:"{}"}};
      if(calls===1)res.end(frame({role:"assistant",tool_calls:[call]})+frame({},"tool_calls")+"data: [DONE]\n\n");
      else {
        if(calls===2){
          res.write(frame({role:"assistant"}));
          await new Promise(resolve=>setTimeout(resolve,750));
        }
        res.end(frame({role:"assistant",content:calls===0?raw:"The approved fixture lines were sorted."})+frame({},"stop")+"data: [DONE]\n\n");
      }
    }catch(e){error=e;res.writeHead(400,{"Content-Type":"application/json"}).end("{}");}
 });
 await new Promise(resolve=>provider.listen(0,"127.0.0.1",resolve));
 const origin="http://127.0.0.1:"+provider.address().port;
 const identity={id:"fixture-user",tenantId:"fixture-tenant"};
 const account={origin,credentials:{token:"fixture",aiKey:"synthetic"},identity:async()=>identity,context:async()=>({account:identity,models:[{id:"fixture",supported_parameters:["tools"],input_toman_per_million:1,output_toman_per_million:2}],features:{},coding:{mode:"subscription",active:true}})};
 try{
   app=await startServer({workspace,account,runtime:new OpenCodeV2Runtime(workspace,{binary,home}),deployment:{state:async()=>({connected:false})},auraCanary:false,evolutionCanary:false});
   await app.ensureReady();
   const api=async(path,data)=>{const r=await fetch(app.url+"/api/"+path,{method:data?"POST":"GET",headers:{authorization:"Bearer "+app.capability,"content-type":"application/json"},body:data&&JSON.stringify(data)});return {status:r.status,data:await r.json()};};
   assert.equal((await api("state")).data.features.projectToolDrafts,true);
   const id=(await api("sessions",{})).data.id,other=(await api("sessions",{})).data.id;
   const proposal={id,model:"fixture",brief:"Sort provided lines descending",approved:true};
   assert.equal((await api("v2/tool-draft/propose",{...proposal,approved:false})).status,403);
   assert.equal(count,0);
   const draft=await api("v2/tool-draft/propose",proposal);
   assert.ifError(error);
   assert.equal(draft.status,200,JSON.stringify(draft.data));assert.equal(count,1);
   const save={id,reviewId:draft.data.review.id,approved:true};
   assert.equal((await api("v2/tool-draft/save",{...save,id:other})).status,404);
   assert.deepEqual((await api("v2/tool-draft/list",{id})).data,{tools:[]});
   const saved=await api("v2/tool-draft/save",save);
   assert.equal(saved.status,200,JSON.stringify(saved.data));
   assert.equal((await api("v2/tool-draft/save",save)).status,404);
   const run={id:other,input:"a\nsecret-input\nz",toolId:saved.data.tool.id,approved:true};
   assert.equal((await api("v2/tool-draft/run",{...run,approved:false})).status,403);
   assert.deepEqual((await api("v2/tool-draft/run",run)).data,{output:"z\nsecret-input\na"});
   assert.equal(count,1);assert.ifError(error);
   const preview={id,model:"fixture",toolId:saved.data.tool.id,input:"selected-input-A\nselected-input-Z"};
   assert.equal((await api("v2/tool-draft/preview-use",{...preview,input:"password: synthetic-test-value"})).status,422);
   const reviewed=await api("v2/tool-draft/preview-use",preview);
   assert.equal(reviewed.status,200,JSON.stringify(reviewed.data));
   assert.equal(reviewed.data.output,"selected-input-Z\nselected-input-A");
   assert.equal(count,1);
   const decision={id,model:"fixture",toolId:saved.data.tool.id,ticket:reviewed.data.ticket,approved:true};
   assert.equal((await api("v2/tool-draft/use",{...decision,id:other})).status,404);
   assert.equal((await api("v2/tool-draft/use",{...decision,approved:false})).status,403);
   assert.equal((await api("v2/tool-draft/use",{...decision,input:"different raw data"})).status,403);
   assert.equal(count,1);
   const usage=await api("v2/tool-draft/use",decision);
   assert.ifError(error);assert.equal(usage.status,200,JSON.stringify(usage.data));
   assert.deepEqual(usage.data,{used:true,summary:"The approved fixture lines were sorted."});
   assert.equal(count,3);
   assert.equal((await api("v2/tool-draft/use",decision)).status,404);
   assert.equal(count,3);
 }finally{
   await app?.close();
   provider.closeAllConnections();await new Promise(resolve=>provider.close(resolve));
   if(old===undefined)delete process.env.PAASTACODE_HOME;else process.env.PAASTACODE_HOME=old;
   if(dirname(root)===base&&/^paasta-tool-draft-/.test(basename(root)))await rm(root,{recursive:true,force:true,maxRetries:3,retryDelay:150});
 }
});
