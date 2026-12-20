import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,mkdir,rm,realpath,writeFile} from "node:fs/promises";
import {join,dirname} from "node:path";
import {tmpdir} from "node:os";
import {openCodeV2WorkspaceQaToolName as visual,openCodeV2WorkspacePreviewCheckToolName as structural} from "../src/opencode-v2-workspace-tools.mjs";
const result={code:"preview-check-ok",viewport:{width:840,height:600},horizontalOverflowPx:12,visibleElements:6,visibleControls:2,titled:true};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const binary=process.env.PAASTACODE_V2_LIVE_TEST_BINARY;
test("real OpenCode QA chat offers two optional paths, uses only the selected one, or neither",{skip:!binary,timeout:60000},async()=>{
 const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paasta-choice-native-")));
 const workspace=join(root,"project"),home=join(root,"state");await mkdir(workspace);await mkdir(home);process.env.PAASTACODE_HOME=home;
 const {startServer}=await import("../src/server.mjs"),{OpenCodeV2Runtime}=await import("../src/opencode-v2-runtime.mjs");
 const main="fixture/main",viewer="fixture/viewer",origin="https://console.paasta.cloud";
 const identity={id:"synthetic-choice-owner",tenantId:"synthetic-choice-tenant",name:"QA only"};
 const model={name:"Fixture",supported_parameters:["tools"],input_toman_per_million:100000,output_toman_per_million:100000,input_modalities_source:"paasta-subscription",codingSubscription:true};
 const details={account:identity,models:[{...model,id:main,input_modalities:["text"]},{...model,id:viewer,input_modalities:["text","image"]}],creditWeights:{weights:{[main]:.5,[viewer]:.5}},features:{},coding:{mode:"subscription",active:true}};
 const account={origin,credentials:{token:"fixture",aiKey:"synthetic-key"},async context(){return details;},async refreshModelModalities(){return details;},async identity(){return identity;}};
 const calls=[],errors=[],desktop=[];let mode="neither",app,imageDispatches=0;
 const provider=createServer(async(req,res)=>{
  try{
   const bytes=[];for await(const chunk of req)bytes.push(chunk);
   const payload=JSON.parse(Buffer.concat(bytes).toString()),receipt=payload.messages?.findLast(m=>m.role==="tool");
   assert.equal(payload.model,main);assert.equal(payload.tool_choice,undefined);
   const selected=mode.startsWith("structural")?structural:visual;
   const frame=(delta,finish_reason=null)=>"data: "+JSON.stringify({id:"choice-"+mode,object:"chat.completion.chunk",model:main,choices:[{index:0,delta,finish_reason}]})+"\n\n";
   if(receipt){
    assert.equal(payload.tools,undefined);
    assert.equal(payload.messages.at(-2).tool_calls[0].function.name,selected);
    assert.deepEqual(JSON.parse(receipt.content),mode==="structural-bootstrap"?{...result,attempts:3}:mode==="structural"?result:{code:"qa-vision-denied"});
   }else assert.deepEqual(payload.tools.map(t=>t.function.name),[visual,structural]);
   calls.push({mode,continued:!!receipt});
   const end=receipt||mode==="neither";
   res.writeHead(200,{"content-type":"text/event-stream"});
   res.end((end?frame({role:"assistant",content:"Choice complete: "+mode})+frame({},"stop"):frame({role:"assistant",tool_calls:[{index:0,id:"call_choice",type:"function",function:{name:selected,arguments:"{}"}}]})+frame({},"tool_calls"))+"data: [DONE]\n\n");
  }catch(error){errors.push(error);if(!res.headersSent)res.writeHead(400);res.end("{}");}
 });
 await new Promise(r=>provider.listen(0,"127.0.0.1",r));
 const fetcher=globalThis.fetch;
 globalThis.fetch=(input,init)=>String(input)===origin+"/api/ai/v1/chat/completions"?fetcher("http://127.0.0.1:"+provider.address().port+"/chat/completions",init):fetcher(input,init);
 try{
  app=await startServer({workspace,account,runtime:new OpenCodeV2Runtime(workspace,{binary,home:process.env.PAASTACODE_HOME}),daemon:true,auraCanary:false,
   deployment:{async state(){return {connected:false};}},qaReviewFetch:async()=>{imageDispatches++;throw Error("vision dispatch not approved");}});
  await app.ensureReady();
  const api=async(path,body)=>{const response=await fetcher(app.url+"/api/"+path,{method:body?"POST":"GET",headers:{authorization:"Bearer "+app.capability,"content-type":"application/json","x-paasta-render-evidence":"1"},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,data:await response.json()};};
  let bootstrapId,shown;
  for(const choice of ["neither","structural","visual","structural-bootstrap"]){
   mode=choice;
   const {data:{id}}=await api("sessions",{});
   if(choice==="structural-bootstrap"){
    bootstrapId=id;await mkdir(join(workspace,"dist"));await writeFile(join(workspace,"dist","index.html"),"<title>Static fixture</title><p>Owned static fixture</p>");
   }
   await api("desk/next");
   assert.equal((await api("prompt",{id,text:"QA: choose "+choice,model:main,workspaceTools:true})).status,200);
   let complete=false;
   for(let i=0;i<100&&!complete;i++){
    assert.ifError(errors[0]);
    const task=(await api("desk/next")).data;
    if(task.id){
     desktop.push(task.action);assert.notEqual(choice,"neither");
     if(task.action==="qa-preview-probe"){
       assert.equal(choice,"structural-bootstrap");
       await api("desk/result",{id:task.id,qaPreviewCheck:true});
       await api("desk/result",{id:task.id,result:{code:"project-preview-missing"}});
       continue;
     }
     if(task.action==="qa-preview-show-owned"){
       assert.equal(choice,"structural-bootstrap");
       assert.match(await (await fetcher(task.target)).text(),/Owned static fixture/);
       shown=task.target;
       for(let j=0;j<2;j++)assert.equal((await api("desk/result",{id:task.id,check:true})).status,200);
       await api("desk/result",{id:task.id,result:{code:"project-preview-tab-shown"}});
       continue;
     }
     if(choice==="structural-bootstrap"&&task.action==="qa-preview-check"&&!shown){
       await api("desk/result",{id:task.id,result:{code:"preview-check-no-preview"}});continue;
     }
     assert.equal(task.action,choice.startsWith("structural")?"qa-preview-check":"screenshot");
     if(choice.startsWith("structural")){
      assert.equal((await api("desk/result",{id:task.id,check:true})).status,200);
      assert.equal((await api("desk/result",{id:task.id,check:true})).status,200);
     }
     assert.equal((await api("desk/result",{id:task.id,result:choice.startsWith("structural")?{...result,privateText:"must not survive"}:{code:"qa-vision-denied"}})).status,200);
    }
    const rows=(await api("messages?id="+id)).data;
    complete=Array.isArray(rows)&&rows.some(m=>m.parts?.some(part=>part.text==="Choice complete: "+choice));
    if(!complete)await wait(35);
   }
   assert.equal(complete,true,choice);
  }
  assert.deepEqual(desktop,["qa-preview-check","screenshot","qa-preview-check","qa-preview-check","qa-preview-probe","qa-preview-show-owned","qa-preview-check"]);
  assert.deepEqual(calls,["neither","structural","visual","structural-bootstrap"].flatMap(mode=>[{mode,continued:false},...(mode==="neither"?[]:[{mode,continued:true}])]));
  assert.equal(imageDispatches,0);
  const old=shown;
  async function lifecycle(action,expected){
    let complete=null;
    const pending=api("v2/qa-preview/lifecycle",{id:bootstrapId,action,confirmed:true}).then(r=>complete=r);
    for(let i=0;i<60&&!complete;i++){
      const task=(await api("desk/next")).data;
      if(task.id){
        if(task.action==="qa-preview-probe"){
          assert.equal(action,"check");
          await api("desk/result",{id:task.id,qaPreviewCheck:true});
          await api("desk/result",{id:task.id,result:{code:"project-preview-missing"}});
          continue;
        }
        if(task.action==="qa-preview-check"){
          assert.equal(action,"check");
          for(let j=0;j<2;j++)assert.equal((await api("desk/result",{id:task.id,check:true})).status,200);
          await api("desk/result",{id:task.id,result});
          continue;
        }
        const showing=task.action==="qa-preview-show-owned";
        if(showing){shown=task.target;assert.match(await (await fetcher(shown)).text(),/Owned static fixture/);}
        else assert.equal(task.action,"qa-preview-close-owned");
        for(let j=0;j<(showing?2:1);j++)assert.equal((await api("desk/result",{id:task.id,check:true})).status,200);
        assert.equal((await api("desk/result",{id:task.id,result:{code:showing?"project-preview-tab-shown":"project-preview-tab-closed"}})).status,200);
      }
      await wait(35);
    }
    await pending;assert.deepEqual(complete,{status:200,data:action==="check"?result:{code:expected}});
  }
  await lifecycle("show","project-preview-shown");assert.equal(shown,old);
  await lifecycle("restart","project-preview-restarted");assert.notEqual(shown,old);await assert.rejects(fetcher(old));
  const beforeAudit=calls.length;await lifecycle("check","preview-check-ok");assert.equal(calls.length,beforeAudit);
  await lifecycle("stop","project-preview-stopped");await assert.rejects(fetcher(shown));
  assert.equal((await api("v2/qa-preview/lifecycle",{id:bootstrapId,action:"stop",confirmed:true})).data.code,"project-preview-no-active");
 }finally{
  globalThis.fetch=fetcher;await app?.close();provider.closeAllConnections();await new Promise(r=>provider.close(r));
  if(dirname(root)===base&&await realpath(root).catch(()=>null)===root)await rm(root,{recursive:true,force:true});
 }
});
