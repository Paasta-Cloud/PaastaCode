import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createServer} from "node:http";
import {mkdtemp, writeFile, rm, realpath} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,join} from "node:path";
import {planCampaign,runCampaign} from "../scripts/paasta-live-read-campaign.mjs";

async function setup(t, count=7){
 const root=await realpath(await mkdtemp(join(tmpdir(),"paasta-live-qa-test-")));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const file=Array.from({length:count},(_,i)=>"alpha"+i).join("\n");
 await writeFile(join(root,"source.txt"),file);
 const manifest={repositories:[{root,files:[{path:"source.txt",sha256:createHash("sha256").update(file).digest("hex")}]}]};
 return manifest;
}
test("plans 1900 distinct file/range/metric cases offline; refuses duplicate source or budget overflow",async t=>{
 const manifest=await setup(t,2400);
 const plan=await planCampaign({manifest,limit:1900});
 assert.equal(plan.cases.length,1900);
 assert.equal(new Set(plan.cases.map(x=>JSON.stringify([x.repo,x.file,x.start,x.end,x.metric]))).size,1900);
 await assert.rejects(planCampaign({manifest,limit:1901}),/manifest-invalid/);
 await assert.rejects(planCampaign({manifest,limit:1+(2400/7)*6|0}),/insufficient-distinct-cases|manifest-invalid/);
});
async function mock(t,{billing="subscription",signal}={}){
 let call=[],releaseCount=0,dispatch=0,abort=0;
 const manifest=await setup(t);
 return {call,get releaseCount(){return releaseCount;},get dispatch(){return dispatch;},get abort(){return abort;},
  options:{manifest,limit:1,model:"fixture",timeoutMs:100,migrationReady:true,confirmedPublicTransfer:true,
  acquireAccountLock:async({owner})=>{assert.match(owner,/^[a-f0-9]{64}$/);return async()=>{releaseCount++;}},
  emit:async row=>call.push(row),signal,
  openApp:async({workspace})=>{
   const server=createServer(async(req,res)=>{
    let body="";for await(const chunk of req)body+=chunk;
    const value=body?JSON.parse(body):null;
    let data;
    if(req.url==="/api/state")data={configured:true,connected:true,engineTextOnly:true,engineWorkspaceRead:true,
      workspace:basename(workspace),accountRevision:1,billingStatus:{mode:billing,active:true},account:{id:"test",tenantId:"test"},models:[{id:"fixture"}]};
    else if(req.url==="/api/status")data={};
    else if(req.url==="/api/sessions")data={id:"ses_mock"};
    else if(req.url==="/api/prompt"){
     dispatch++;
     assert.equal(req.headers["x-paastacode-account"],"1");
     assert.deepEqual(value.v2Read,{path:"source.txt",start:1,end:7,confirmed:true});
     assert.equal(value.workspaceTools,undefined);
     assert.doesNotMatch(body,/alpha0|billing|wallet/);
     data={accepted:true};
    }
    else if(req.url==="/api/abort"){abort++;data={};}
    else if(req.url==="/api/messages?id=ses_mock"){
     data=signal?[]:[{info:{role:"assistant",finish:"stop",time:{completed:1}},parts:[{type:"text",text:"7"},
      {type:"tool",tool:"paasta_scope_workspace_read",state:{status:"completed",metadata:{workspaceRead:{start:1,end:7,lineCount:7,truncated:false}}}}]}];
    }
    else{res.writeHead(500).end();return;}
    res.writeHead(200,{"content-type":"application/json"}).end(JSON.stringify(data));
   });
   await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
   return {url:"http://127.0.0.1:"+server.address().port,capability:"mock",subscriptionOnly:true,noFallback:true,
    close:async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));}};
  }}};
}
test("normal app pipeline success requires exact read receipt and oracle; report metadata only",async t=>{
 const m=await mock(t);
 assert.deepEqual(await runCampaign(m.options),{planned:1,attempted:1,reported:1,passed:1});
 assert.equal(m.dispatch,1);assert.equal(m.releaseCount,1);
 assert.deepEqual(Object.keys(m.call[0]),["case","repository","metric","outcome","elapsedMs"]);
});
test("migration/public gates and non-subscription context never reach model",async t=>{
 const m=await mock(t,{billing:"wallet"});
 await assert.rejects(runCampaign({...m.options,migrationReady:false}),/campaign-not-approved/);
 await assert.rejects(runCampaign({...m.options,limit:1001}),/campaign-not-approved/);
 const outcome=await runCampaign(m.options);
 assert.equal(outcome.attempted,0); assert.equal(m.dispatch,0);
 assert.equal(m.call[0].outcome,"subscription-gate");
});
test("timeout attempts abort once and does not retry or fall back",async t=>{
 const signal=new AbortController().signal;
 const m=await mock(t,{signal});
 const outcome=await runCampaign(m.options);
 assert.equal(outcome.attempted,1);
 assert.equal(m.call[0].outcome,"turn-timeout");
 assert.equal(m.abort,1);assert.equal(m.dispatch,1);assert.equal(m.releaseCount,1);
});


test("public manifest is content-pinned before the project app is opened",async t=>{
 const m=await mock(t);
 const repo=m.options.manifest.repositories[0];
 repo.files[0].sha256="0".repeat(64);
 let calls=0;
 await assert.rejects(runCampaign({...m.options,openApp:async()=>{calls++;}}),/file-hash-mismatch/);
 assert.equal(calls,0);
});
test("cancellation before opening starts no server or requests",async t=>{
 const controller=new AbortController();
 const m=await mock(t,{signal:controller.signal});
 controller.abort();
 await assert.rejects(runCampaign(m.options),/cancelled/);
 assert.equal(m.dispatch,0); assert.equal(m.abort,0);
});

