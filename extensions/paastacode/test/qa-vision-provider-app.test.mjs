import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,rm,realpath} from "node:fs/promises";
import {join,dirname} from "node:path";
import {tmpdir} from "node:os";
const jpeg="/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAMABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD2eiiiqEf/2Q==";
const binary=process.env.PAASTACODE_V2_LIVE_TEST_BINARY;
test("normal /qa surfaces safe exact provider outcomes and same-session support correlation without saving pixels or prose",{skip:!binary,timeout:40000},async()=>{
 const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paasta-qa-provider-")));
 const workspace=join(root,"workspace"),home=join(root,"state");await mkdir(workspace);await mkdir(home);
 process.env.PAASTACODE_HOME=home;
 const {startServer}=await import("../src/server.mjs"),{OpenCodeV2Runtime}=await import("../src/opencode-v2-runtime.mjs");
 const main="fixture/main",vision="minimax/minimax-m3.1-flash",origin="https://console.paasta.cloud";
 const identity={id:"synthetic-qa-owner",tenantId:"synthetic-qa-tenant",name:"QA only"};
 const model={name:"Fixture",supported_parameters:["tools"],input_toman_per_million:100000,output_toman_per_million:100000,input_modalities_source:"paasta-subscription",codingSubscription:true};
 const details={account:identity,models:[{...model,id:main,input_modalities:["text"]},{...model,id:vision,input_modalities:["text","image"]}],creditWeights:{weights:{[main]:.5,[vision]:.5}},features:{},coding:{mode:"subscription",active:true}};
 const account={origin,credentials:{token:"fixture",aiKey:"synthetic-key-must-not-leak"},async context(){return details;},async refreshModelModalities(){return details;},async identity(){return identity;}};
 const ids={request:"cb4d432e-23fa-46a1-9e6d-793c804711ac",diagnostic:"8a06725c-e4ea-42a8-88e8-90b6581a493e"};
 const frames={
   http:()=>Response.json({error:{code:"provider_rejected",param:"image_url",message:"PRIVATE_PROVIDER_PROSE"}},{status:400,headers:{"x-paasta-diagnostic-id":ids.diagnostic}}),
   connect:()=>{throw Error("PRIVATE_CONNECTION_PROSE");},
   shape:()=>Response.json({choices:[{finish_reason:"stop",message:{content:"PRIVATE_PROVIDER_PROSE"}}]},{headers:{"x-paasta-request-id":ids.request}}),
   limit:()=>Response.json({choices:[{finish_reason:"length",message:{content:"PRIVATE_PROVIDER_PROSE"}}]},{headers:{"x-paasta-request-id":ids.request}}),
   success:()=>Response.json({choices:[{finish_reason:"stop",message:{reasoning_content:"PRIVATE_REASONING_PROSE",content:[{type:"text",text:"\x60\x60\x60json\n"},{type:"text",text:'{"observations":[{"kind":"overflow","region":"whole","severity":"major"}]}\n\x60\x60\x60'}]}}]},{headers:{"x-paasta-request-id":ids.request}}),
 };
 let app,mode,total=0;
 try{
  app=await startServer({workspace,account,runtime:new OpenCodeV2Runtime(workspace,{binary,home}),daemon:true,auraCanary:false,
    deployment:{async state(){return {connected:false};}},qaReviewFetch:async(url,request)=>{
      total++;
      assert.equal(url,origin+"/api/ai/v1/chat/completions");assert.equal(request.redirect,"error");
      const body=JSON.parse(request.body);assert.equal(body.model,vision);assert.equal(body.messages.length,1);
      assert.match(body.messages[0].content[1].image_url.url,/^data:image\/jpeg;base64,/);
      assert.equal(body.stream,false);return frames[mode]();
    }});
  await app.ensureReady();
  const api=async(path,body)=>{
   const response=await fetch(app.url+"/api/"+path,{method:body?"POST":"GET",headers:{authorization:"Bearer "+app.capability,"content-type":"application/json","x-paasta-render-evidence":"1"},...(body?{body:JSON.stringify(body)}:{})});
   return {status:response.status,data:await response.json()};
  };
  const expected=[
   ["http","qa-vision-provider-http-error","provider_rejected",400,"response"],
   ["connect","qa-vision-provider-connect-error","qa_connection_failed",null,"transport-error"],
   ["shape","qa-vision-provider-response-shape","qa_invalid_response_shape",200,"qa-response-invalid"],
   ["limit","qa-vision-provider-output-limit","qa_output_incomplete",200,"qa-response-invalid"],
   ["success","qa-vision-ok",null,200,"response"],
  ];
  for(const [name,code,failureCode,httpStatus,outcome] of expected){
    mode=name;
    const before=total,{data:{id}}=await api("sessions",{});
    await api("desk/next");
    const pending=api("v2/qa/review",{id,model:main,previewUrl:"http://127.0.0.1:3010/fixture"});
    let task;
    for(let i=0;i<80;i++){task=(await api("desk/next")).data;if(task.id)break;await new Promise(r=>setTimeout(r,25));}
    assert.equal(task?.screenshotMode,"qa-review");
    assert.equal(total,before,"No transport before approval");
    await api("desk/result",{id:task.id,check:true});
    await api("desk/result",{id:task.id,result:{image:jpeg}});
    const report=(await pending).data;
    assert.equal(report.code,code,name);
    if(name==="success")assert.deepEqual(report.observations,[{kind:"overflow",region:"whole",severity:"major"}]);
    else assert.deepEqual(report,{code});
    assert.equal(total,before+1,"No retry or alternate dispatch");
    const logs=(await api("diagnostics/provider?id="+id)).data;
    assert.equal(logs.rows.length,1);
    const [row]=logs.rows;
    assert.equal(row.phase,"qa-review");assert.equal(row.model,vision);assert.equal(row.httpStatus,httpStatus);assert.equal(row.outcome,outcome);
    assert.equal(row.failureCode,failureCode);assert.equal(row.shape.imageInputParts,1);
    if(httpStatus===200)assert.equal(row.requestId,ids.request);
    if(name==="http")assert.equal(row.diagnosticId,ids.diagnostic);
    const exported=(await api("diagnostics/provider?format=support&id="+id)).data;
    assert.equal(exported.focus.failureCode,failureCode);
    assert.doesNotMatch(JSON.stringify({logs,exported,report}),/PRIVATE_|data:image|\/9j\/4AAQ|synthetic-key/);
  }
 }finally{
  await app?.close();
  if(dirname(root)===base&&await realpath(root).catch(()=>null)===root)await rm(root,{recursive:true,force:true});
 }
});
