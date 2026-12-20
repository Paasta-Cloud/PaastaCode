import {test} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,rm,realpath} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {PaastaAccount} from "../src/account.mjs";
import {PaastaDeployment} from "../src/deployment.mjs";
test("deployment requires matching identity and one-use review; model arguments cannot authorize cost or select an external directory",async()=>{
  const workspace=await realpath(await mkdtemp(join(tmpdir(),"paastacode-deploy-")));
  let uploads=0,wrongIdentity=false,viewer=false,changedPrice=false,projectRows=[],logReads=0,listReads=0,denyLogs=false;
  const roleScopes={primary:['paastacode:read'],deployment:['paastacode:read','projects:read','deployments:write','logs:read']};
  const plan={id:"synthetic-plan",name:"پلن آزمایشی",hourly_price_toman:"10",monthly_price_toman:"5000"};
  const server=createServer(async(req,res)=>{
    const token=req.headers.authorization?.replace('Bearer ','');
    const json=(value,status=200)=>{res.writeHead(status,{"Content-Type":"application/json"});res.end(JSON.stringify(value));};
    if(!roleScopes[token]||viewer)return json({error:"Current role rejected"},403);
    if(req.url==="/api/paastacode/identity")return json({id:wrongIdentity&&token==='deployment'?"other-user":"synthetic-user",tenantId:"synthetic-tenant"});
    if(!roleScopes[token].includes('projects:read'))return json({error:"Scope rejected"},403);
    if(req.url==="/api/cli/context")return json({plans:[{...plan,hourly_price_toman:changedPrice?"11":"10"}],clusters:[{id:"synthetic-region",name:"ناحیه آزمایشی"}]});
    if(req.url==="/api/projects"){listReads++;return json({projects:projectRows});}
    if(req.url==="/api/projects/deploy/synthetic-build/logs"){
      logReads++;return denyLogs?json({error:"logs scope required"},403):json({status:"ready",logs:"synthetic ready"});
    }
    if(req.url==="/api/projects/deploy/synthetic-build")return json({status:"ready",domain:"fixture.example.test"});
    if(req.url==="/api/mcp"){
      let raw="";for await(const chunk of req)raw+=chunk;const rpc=JSON.parse(raw);
      if(rpc.method==="tools/list")return json({jsonrpc:"2.0",id:rpc.id,result:{tools:[{name:"paasta.list_projects",annotations:{readOnlyHint:true}},{name:"paasta.restart_project",annotations:{readOnlyHint:false}}]}});
      return json({jsonrpc:"2.0",id:rpc.id,result:{content:[{type:"text",text:"[]"}],structuredContent:[],isError:false}});
    }
    json({error:"Unexpected request"},404);
  });
  await new Promise(r=>server.listen(0,"127.0.0.1",r));const origin="http://127.0.0.1:"+server.address().port;
  const base=new PaastaAccount(origin,workspace);base.credentials={token:"primary"};
  const deploy=new PaastaAccount(origin,workspace,{deployment:true});deploy.credentials={token:"deployment"};deploy.load=async()=>deploy;
  const commands=[];
  const controller=new PaastaDeployment({workspace,account:base,deploymentAccount:deploy,execute:async(args,options)=>{
    commands.push({args,options});
    if(args.includes("--dry-run"))return {archiveSha256:"a".repeat(64),files:[{path:"index.html",bytes:7}],bytes:7,environmentFiles:[".env"]};
    uploads++;return {deployment:"synthetic-build",status:"queued"};
  }});
  try{
    await assert.rejects(controller.request('paasta.deploy_source',{directory:'../outside',confirm:true}),/آرگومان/);assert.equal(uploads,0);
    const first=await controller.request('paasta.deploy_source',{name:'fixture'});assert.equal(first.status,'review');assert.equal(uploads,0);
    await controller.reject(first.id);await assert.rejects(controller.approve(first.id));assert.equal(uploads,0);
    const job=await controller.request('paasta.deploy_source',{name:'fixture'});
    const results=await Promise.allSettled([controller.approve(job.id),controller.approve(job.id)]);
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    for(let i=0;i<30&&uploads===0;i++)await new Promise(r=>setTimeout(r,20));assert.equal(uploads,1);
    const command=commands.find(c=>c.args.includes('--yes'));assert(command.args.includes('--no-env'));assert.equal(command.args[command.args.indexOf('--source-sha256')+1],'a'.repeat(64));assert.equal(command.options.token,'deployment');
    const ready=await controller.status(job.id);
    assert.equal(ready.status,"ready");assert.equal(ready.result.logs,"synthetic ready");assert.equal(logReads,1);
    assert(listReads>=1,"projects fallback uses the documented route");
    const withoutLogs=await controller.request("paasta.deploy_source",{name:"fixture"});denyLogs=true;await controller.approve(withoutLogs.id);
    for(let i=0;i<30&&!((await controller.job(withoutLogs.id)).deployId);i++)await new Promise(r=>setTimeout(r,20));
    assert.equal((await controller.status(withoutLogs.id)).status,"ready","403 logs cannot block ready status");
    assert.equal(uploads,2);
    const stable={id:"stable-target",name:"fixture",service_plan_id:"synthetic-plan",cluster_id:"synthetic-region",billing_mode:"payg"};
    async function blocked(before,after){
      projectRows=before;
      const proposed=await controller.request("paasta.deploy_source",{name:"fixture"});
      projectRows=after;await controller.approve(proposed.id);
      for(let i=0;i<30&&(await controller.job(proposed.id)).status==="deploying";i++)await new Promise(r=>setTimeout(r,20));
      assert.equal((await controller.job(proposed.id)).status,"failed");
      assert.equal(uploads,2);
    }
    await blocked([],[stable]);
    await blocked([stable],[]);
    await blocked([stable],[{...stable,id:"recreated-target"}]);
    projectRows=[];
    const priceJob=await controller.request('paasta.deploy_source',{name:'fixture'});changedPrice=true;await controller.approve(priceJob.id);
    for(let i=0;i<30&&(await controller.job(priceJob.id)).status==='deploying';i++)await new Promise(r=>setTimeout(r,20));assert.equal((await controller.job(priceJob.id)).status,'failed');assert.equal(uploads,2);
    wrongIdentity=true;await assert.rejects(controller.request('paasta.list_projects'),/یکسان نیست/);assert.deepEqual((await controller.state()).jobs,[]);
    wrongIdentity=false;viewer=true;await assert.rejects(controller.request('paasta.list_projects'));assert.equal(uploads,2);
  }finally{await new Promise(r=>server.close(r));assert(workspace.startsWith(join(await realpath(tmpdir()),'paastacode-deploy-')));await rm(workspace,{recursive:true,force:true});}
});

test("deployment state exposes only jobs owned by the active account and tenant",async()=>{
  const owners=[{id:"owner-a",tenantId:"tenant-1"},{id:"owner-b",tenantId:"tenant-1"}];
  let primary=owners[0],linked=owners[0];
  const account={origin:"https://fixture.invalid",async identity(){return {...primary};}};
  const deploymentAccount={credentials:{fixture:true},async load(){},async identity(){return {...linked};}};
  const controller=new PaastaDeployment({workspace:process.cwd(),account,deploymentAccount,execute:()=>assert.fail("state must not execute a deployment")});
  for(const [i,identity] of owners.entries())controller.jobs.set("job-"+i,{id:"job-"+i,identity,status:"ready",project:"fixture-"+i});
  assert.deepEqual((await controller.state()).jobs.map(j=>j.id),["job-0"]);
  primary=linked=owners[1];
  assert.deepEqual((await controller.state()).jobs.map(j=>j.id),["job-1"]);
  primary=linked={...owners[0],tenantId:"tenant-2"};
  assert.deepEqual(await controller.state(),{connected:true,jobs:[]});
  linked=owners[0]; // A mismatched deployment connection must never expose any job.
  const disconnected=await controller.state();
  assert.equal(disconnected.connected,false);
  assert.deepEqual(disconnected.jobs,[]);
});