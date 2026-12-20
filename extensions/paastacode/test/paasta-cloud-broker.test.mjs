import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,realpath} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {PaastaDeployment} from "../src/deployment.mjs";

test("PaastaCloud broker serves only owner-bound inventory and agent quotes, and does not execute proposals",{timeout:30000},async()=>{
 const base=await realpath(await mkdtemp(join(tmpdir(),"paasta-cloud-broker-")));
 const workspace=join(base,"repo");await mkdir(workspace);process.env.PAASTACODE_HOME=join(base,"state");
 const {startServer}=await import("../src/server.mjs");
 const identity={id:"fixture",tenantId:"workspace",name:"Fixture"};
 const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture-main",aiKey:"fixture-ai"},async identity(){return identity;},
   async context(){return {account:identity,coding:{mode:"payg"},models:[],features:{}};}};
 const control={connected:true,cliOnly:false};let dryRuns=0,uploads=0;const calls=[];
 const linked={origin:account.origin,credentials:{token:"fixture-deploy"},async load(){},async identity(){return identity;},
   async request(path,opts={}){
    assert.notEqual(opts.token,"fixture-ai");
    calls.push({path,opts});
    if(path==="/api/mcp"){
      if(opts.body.method==="tools/list")return {result:{tools:[{name:"paasta.destroy_everything",annotations:{readOnlyHint:true}},{name:"paasta.restart_project",annotations:{readOnlyHint:true}}]}};
      if(control.cliOnly&&opts.body.method==="tools/call"&&opts.body.params.name==="paasta.list_deployments"){
        assert.deepEqual(opts.body.params.arguments,{project:"cli-project"});
        assert.equal(opts.token,"fixture-deploy");return {result:{structuredContent:{items:[{id:"cli-build",status:"ready",token:"PRIVATE"}]}}};
      }
      assert.fail("Untrusted readOnlyHint must not reach the provider tool");
    }
    if(path==="/api/cli/context")return {projects:control.cliOnly?[{name:"cli-project",status:"running",env:"PRIVATE"}]:[],plans:[{id:"plan",name:"Fixture Plan",hourly_price_toman:"12",monthly_price_toman:"4000"}],clusters:[{id:"region",name:"Fixture region"}]};
    assert.equal(opts.token,"fixture-deploy");
    if(control.cliOnly&&(path==="/api/projects"||path==="/api/projects/cli-project/deployments"||path==="/api/volumes"))throw Object.assign(Error("PRIVATE"),{status:401});
    if(path==="/api/projects")return {projects:[{name:"fixture",status:"ready",password:"PRIVATE"}]};
    if(path==="/api/projects/fixture/deployments")return {deployments:[{id:"build-1",status:"ready",token:"PRIVATE"}]};
    if(path.startsWith("/api/domain-registration/search?"))return {domain:"example.com",operation:"register",years:1,available:true,priceToman:225000,secret:"PRIVATE"};
    if(path==="/api/databases")throw Object.assign(Error("PRIVATE"),{status:403});
    return {volumes:[],backups:[],sites:[],domains:[]};
   }};
 const deployment=new PaastaDeployment({workspace,account,deploymentAccount:linked,execute:async(args)=>{
   if(args.includes("--dry-run")){dryRuns++;return {archiveSha256:"a".repeat(64),files:[{path:"index.html"}],bytes:7};}
   uploads++;throw Error("Test will not upload");
 }});
 const origState=deployment.state.bind(deployment);deployment.state=()=>control.connected?origState():{connected:false,jobs:[]};
 const runtime={url:null,async stop(){},async call(){return [];}};
 const app=await startServer({workspace,account,deployment,runtime,auraCanary:false});
 const get=path=>fetch(app.url+"/api/"+path,{headers:{Authorization:"Bearer "+app.capability}});
 const mcp=(method,params)=>fetch(app.url+"/api/mcp",{method:"POST",headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})});
 try{
   assert.equal((await get("state")).status,200);
   control.connected=false;
   assert.deepEqual(await (await get("paasta-cloud/overview")).json(),{connected:false});assert.equal(calls.length,0);
   control.connected=true;
   const overview=await (await get("paasta-cloud/overview")).json();
   assert.equal(overview.connected,true);assert.equal(overview.projects.items[0].name,"fixture");assert.equal(overview.databases.status,"forbidden");assert.doesNotMatch(JSON.stringify(overview),/PRIVATE/);
   assert.equal((await (await get("paasta-cloud/project-deployments?project=fixture")).json()).items[0].id,"build-1");
   assert.equal((await fetch(app.url+"/api/paasta-cloud/overview")).status,401);
   assert.equal((await get("paasta-cloud/project-deployments?project=..%2Fprivate")).status,400);
   const routes=(await (await mcp("tools/list")).json()).result.tools;
   assert(!routes.some(x=>x.name==="paasta.destroy_everything"));
   assert.equal(routes.find(x=>x.name==="paasta.restart_project").annotations.readOnlyHint,false);
   const quote=(await (await mcp("tools/call",{name:"paasta.quote_domain",arguments:{domain:"example.com",years:1}})).json()).result.structuredContent;
   assert.equal(quote.priceToman,225000);assert.doesNotMatch(JSON.stringify(quote),/PRIVATE/);
   const proposal=(await (await mcp("tools/call",{name:"paasta.deploy_source",arguments:{name:"fixture"}})).json()).result.structuredContent;
   assert.equal(proposal.status,"review");assert.equal(proposal.requiresHumanApproval,true);assert.equal(dryRuns,1);assert.equal(uploads,0);
   const direct=await (await get("paasta-cloud/domain-quote?domain=example.com&years=1")).json();
   assert.equal(direct.connected,true);assert.equal(direct.priceToman,225000);
   assert.equal(calls.filter(x=>x.path.startsWith("/api/domain-registration/search?")).length,2);
   control.cliOnly=true;
   const restricted=await (await get("paasta-cloud/overview")).json();
   assert.deepEqual(restricted.projects,{status:"ok",items:[{name:"cli-project",status:"running"}]});assert.equal(restricted.volumes.status,"forbidden");assert.doesNotMatch(JSON.stringify(restricted),/PRIVATE/);
   const scopedHistory=await (await get("paasta-cloud/project-deployments?project=cli-project")).json();
   assert.deepEqual(scopedHistory,{connected:true,status:"ok",items:[{id:"cli-build",status:"ready"}]});
 }finally{await app.close();}
});
