import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,rm,realpath,writeFile} from "node:fs/promises";
import {dirname,join} from "node:path";
import {tmpdir} from "node:os";
const binary=process.env.PAASTACODE_V2_LIVE_TEST_BINARY;
test("normal app /qa uses a managed project build, without manual URL or extra modal",{skip:!binary,timeout:45000},async()=>{
 const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-qa-project-preview-")));
 const workspace=join(root,"project"),home=join(root,"state"),dist=join(workspace,"dist");
 await mkdir(dist,{recursive:true});
 await writeFile(join(dist,"index.html"),"<title>Static QA fixture</title><h1>Local synthetic build</h1>");
 process.env.PAASTACODE_HOME=home;
 const {startServer}=await import("../src/server.mjs"),{OpenCodeV2Runtime}=await import("../src/opencode-v2-runtime.mjs");
 const main="fixture/main",vision="fixture/vision",origin="https://console.paasta.cloud";
 const identity={id:"synthetic-qa-preview-owner",tenantId:"synthetic-qa-tenant",name:"QA only"};
 const model={name:"Fixture",supported_parameters:["tools"],input_toman_per_million:100000,output_toman_per_million:100000,input_modalities_source:"paasta-subscription",codingSubscription:true};
 const details={account:identity,models:[{...model,id:main,input_modalities:["text"]},{...model,id:vision,input_modalities:["text","image"]}],creditWeights:{weights:{[main]:.5,[vision]:.5}},features:{},coding:{mode:"subscription",active:true}};
 const account={origin,credentials:{token:"fixture",aiKey:"synthetic-not-an-api-key"},async context(){return details;},async refreshModelModalities(){return details;},async identity(){return identity;}};
 let app,spendAttempts=0;
 try{
  app=await startServer({workspace,account,runtime:new OpenCodeV2Runtime(workspace,{binary,home}),daemon:true,auraCanary:false,
    deployment:{async state(){return {connected:false};}},qaReviewFetch:async()=>{spendAttempts++;throw Error("must not dispatch without consent");}});
  await app.ensureReady();
  const api=async(path,body)=>{
   const response=await fetch(app.url+"/api/"+path,{method:body?"POST":"GET",headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json","x-paasta-render-evidence":"1"},...(body?{body:JSON.stringify(body)}:{})});
   return {status:response.status,data:await response.json()};
  };
  const waitTask=async()=>{
   for(let i=0;i<80;i++){const reply=(await api("desk/next")).data;if(reply.id)return reply;await new Promise(r=>setTimeout(r,40));}
   assert.fail("Desktop task not received");
  };
  assert.equal((await api("state")).data.engineVersion,"2.6.4");
  const {data:{id}}=await api("sessions",{});
  await api("desk/next");
  const pending=api("v2/qa/review",{id,model:main});
  const probe=await waitTask();assert.equal(probe.action,"qa-preview-probe");assert.equal(probe.target,"");assert.equal(probe.qaQuote,undefined);
  assert.equal((await api("desk/result",{id:probe.id,qaPreviewCheck:true})).status,200);
  assert.equal((await api("desk/result",{id:probe.id,result:{code:"project-preview-missing"}})).status,200);
  const review=await waitTask();assert.equal(review.screenshotMode,"qa-review");
  assert.match(review.target,/^http:\/\/127\.0\.0\.1:[0-9]+\/__paasta_preview\//);
  assert.equal(review.qaQuote.staticPreview,true);
  const rendered=await fetch(review.target);assert.match(await rendered.text(),/Local synthetic build/);
  assert.match(rendered.headers.get("content-security-policy"),/connect-src 'none'/);
  assert.equal(spendAttempts,0);
  await api("desk/result",{id:review.id,result:{code:"qa-vision-denied"}});
  assert.deepEqual((await pending).data,{code:"qa-vision-denied"});
  assert.equal(spendAttempts,0);
  const second=join(workspace,"web","dist");await mkdir(second,{recursive:true});await writeFile(join(second,"index.html"),"<h1>ambiguous</h1>");
  await api("desk/next");
  const ambiguous=await api("v2/qa/review",{id,model:main});
  assert.deepEqual(ambiguous.data,{code:"qa-vision-preview-ambiguous"});
  assert.deepEqual((await api("desk/next")).data,{});
  await app.close();app=null;
  await assert.rejects(fetch(review.target),TypeError);
 }finally{
  await app?.close();
  if(dirname(root)===temp&&await realpath(root).catch(()=>null)===root)await rm(root,{recursive:true,force:true});
 }
});
