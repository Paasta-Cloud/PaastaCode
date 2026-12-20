import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,mkdir,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {PaastaDeployment} from "../src/deployment.mjs";
import {PaastaAccount,readPrivate} from "../src/account.mjs";

test("PaastaCloud reauthorization uses actual authenticated broker and preserves the old grant unless a same-tenant new grant works",{timeout:30000},async()=>{
 const root=await mkdtemp(join(tmpdir(),"paasta-cloud-reauth-"));
 const workspace=join(root,"repo");await mkdir(workspace);process.env.PAASTACODE_HOME=join(root,"state");
 const {startServer}=await import("../src/server.mjs");
 const identity={id:"test-owner",tenantId:"test-team",name:"Fixture"};
 const old="paasta_"+"a".repeat(43),candidate="paasta_"+"b".repeat(43);
 const control={tenant:"test-team",grant:false,pending:true,devices:0,polls:0};
 const fixture=createServer(async(req,res)=>{
   const send=(value,status=200)=>{res.writeHead(status,{"Content-Type":"application/json"});res.end(JSON.stringify(value));};
   const token=req.headers.authorization;
   const candidateKey=token==="Bearer "+candidate;
   if(req.url==="/api/cli/device"){
     assert.equal(token,undefined);assert.equal(req.method,"POST");
     const body=JSON.parse(await new Promise(resolve=>{let s="";req.on("data",b=>s+=b);req.on("end",()=>resolve(s));}));
     assert.deepEqual(body,{clientId:"paastacode-deploy",clientName:"PaastaCode deployment"});
     control.devices++;
     return send({clientId:body.clientId,deviceCode:"fixture-private",userCode:"TEST-CODE",verificationUriComplete:origin+"/cli/authorize?code=TEST-CODE",expiresIn:60});
   }
   if(req.url==="/api/cli/device/token"){
     assert.equal(token,undefined);control.polls++;
     return send(control.pending?{error:"authorization_pending"}:{token:candidate});
   }
   assert(candidateKey||token==="Bearer "+old);
   if(req.url==="/api/paastacode/identity")return send({...identity,...(candidateKey?{tenantId:control.tenant}:{})});
   if(req.url==="/api/databases")return candidateKey&&control.grant?send({databases:[{name:"fixture-data",password:"PRIVATE"}]}):send({error:"PRIVATE"},403);
   if(req.url==="/api/projects")return send({projects:[{name:"fixture-project",status:"ready"}]});
   if(req.url==="/api/volumes")return send({volumes:[]});
   if(req.url==="/api/backups")return send({backups:[]});
   if(req.url==="/api/cdn/sites")return send({error:"PRIVATE"},401);
   if(req.url==="/api/domain-registration/domains")return send({domains:[]});
   send({},404);
 });
 await new Promise(resolve=>fixture.listen(0,"127.0.0.1",resolve));const origin="http://127.0.0.1:"+fixture.address().port;
 const account={origin,credentials:{token:"fixture-main",aiKey:"fixture-ai"},async identity(){return identity;},async context(){return {account:identity,coding:{mode:"payg"},models:[],features:{}};}};
 const linked=new PaastaAccount(origin,root,{deployment:true});linked.load=async()=>{linked.credentials={origin,token:old};};
 const deployment=new PaastaDeployment({workspace,account,deploymentAccount:linked});
 const runtime={url:null,async stop(){},async call(){return [];}};
 const app=await startServer({workspace,account,deployment,runtime,auraCanary:false});
 const request=(path,{resource,method="GET",authed=true}={})=>fetch(app.url+"/api/"+path,{method,headers:{...(authed?{Authorization:"Bearer "+app.capability}:{}),...(resource?{"Content-Type":"application/json"}:{})},...(resource?{body:JSON.stringify({resource})}:{})});
 const begin=(resource)=>resource?request("paasta-cloud/reauthorize",{method:"POST",resource}):fetch(app.url+"/api/paasta-cloud/reauthorize",{method:"POST",headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json"},body:"{}"});
 const poll=()=>request("paasta-cloud/reauthorize/poll",{method:"POST"});
 const cancel=()=>request("paasta-cloud/reauthorize/cancel",{method:"POST"});
 const overview=async()=>await (await request("paasta-cloud/overview")).json();
 try{
   assert.equal((await request("state")).status,200);
   assert.equal((await request("paasta-cloud/reauthorize",{method:"POST",resource:"databases",authed:false})).status,401);
   assert.equal((await begin("unknown")).status,400);
   assert.equal(control.devices,0);
   assert.equal((await overview()).databases.status,"forbidden");
   const started=await (await begin()).json();
   assert.deepEqual(started,{url:origin+"/cli/authorize?code=TEST-CODE",code:"TEST-CODE"});
   assert.deepEqual(await (await begin()).json(),started);
   assert.equal(control.devices,1);
   assert.deepEqual(await (await poll()).json(),{pending:true});
   assert.deepEqual(await (await poll()).json(),{pending:true});
   assert.equal(control.polls,1);
   assert.equal(linked.credentials.token,old);
   assert.equal(await readPrivate(linked.path),null);
   assert.equal((await cancel()).status,200);
   assert.equal((await poll()).status,409);
   control.pending=false;control.tenant="wrong-team";
   assert.equal((await begin()).status,200);
   assert.equal((await poll()).status,409);
   assert.equal(linked.credentials.token,old);
   control.tenant="test-team";
   assert.equal((await begin()).status,200);
   assert.deepEqual(await (await poll()).json(),{pending:false,renewed:false});
   assert.equal(linked.credentials.token,old);
   assert.equal((await overview()).reauthorization.available,false);
   assert.equal((await begin()).status,409);
   assert.equal(control.devices,3);
   // A new connection can try again. This simulates another freshly authorized
   // developer login with a new bearer in the fixture, not an automatic retry.
   account.credentials={...account.credentials,token:"fixture-main-new"};
   control.grant=true;
   assert.equal((await begin()).status,200);
   assert.deepEqual(await (await poll()).json(),{pending:false,renewed:true});
   assert.equal(linked.credentials.token,candidate);
   assert.equal((await readPrivate(linked.path)).token,candidate);
   const live=await overview();
   assert.deepEqual(live.databases,{status:"ok",items:[{name:"fixture-data"}]});
   assert.equal(live.projects.items[0].name,"fixture-project");
   assert.equal(live.cdn.status,"forbidden");
   assert.equal(live.reauthorization.available,false);
   assert.equal((await begin()).status,409);
   assert.doesNotMatch(JSON.stringify(live),/PRIVATE|fixture-private|TEST-CODE/);
 }finally{await app.close();await new Promise(resolve=>fixture.close(resolve));await rm(root,{force:true,recursive:true});}
});
