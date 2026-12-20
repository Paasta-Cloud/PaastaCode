import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,rm,realpath} from "node:fs/promises";
import {dirname,join} from "node:path";
import {tmpdir} from "node:os";
import {isRuneReadIndexRequest,runeReadIndex} from "../src/rune-read-index.mjs";
const upstream="/api/session?parentID=null&archived=false&order=desc&limit=500";
test("strict upstream request only; Rune envelope strips native contents and rejects foreign scope",()=>{
 const make=(method,path)=>({method,url:new URL(path,"http://127.0.0.1:99")});
 assert.equal(isRuneReadIndexRequest(make("GET",upstream)),true);
 assert.equal(isRuneReadIndexRequest(make("POST",upstream)),false);
 for(const path of [upstream+"&limit=500",upstream+"&directory=other","/api/session",upstream.replace("false","true")])
  assert.equal(isRuneReadIndexRequest(make("GET",path)),false);
 const workspace=process.cwd();
 assert.deepEqual(runeReadIndex([{id:"ses_X",title:"Test",directory:workspace,time:{created:10,updated:20},messages:["raw"]},
  {id:"ses_Y",title:"Foreign",directory:tmpdir(),time:{created:10,updated:20}}],workspace),
 {data:[{id:"ses_X",title:"Test",location:{directory:workspace},time:{created:10,updated:20}}],cursor:{next:null}});
});
test("authenticated Paasta service defaults off and retains scope on opt-in",async()=>{
 const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paasta-rune-index-test-")));
 try{
  const workspace=join(root,"project");await mkdir(workspace);process.env.PAASTACODE_HOME=join(root,"home");
  const {startServer}=await import("../src/server.mjs");
  const windows=(id,title,more={})=>({id,title,directory:workspace,time:{created:8,updated:12},...more});
  const eligible=windows("ses_fixture","Local Chat",{hiddenReceipt:"NOT IN OUTPUT"});
  const rows=[eligible,windows("ses_archived","Archived",{time:{created:8,updated:12,archived:13}}),
   windows("ses_child","Child",{parentID:eligible.id}),windows("ses_other","Other Project",{directory:join(root,"other")}),
   windows("ses_bad","Broken fixture",{time:{created:12,updated:8}})];
  let enumerations=0,unexpected=0;
  const runtime={restricted:true,url:"http://127.0.0.1:1",async stop(){},async call(path,opts){
   if(path==="/session"&&(!opts||opts.method==="GET")){enumerations++;return rows;}
   unexpected++;throw Error("unexpected");
  }};
  const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
   async context(){return {account:{id:"local-fixture",tenantId:"test-fixture"},coding:{mode:"subscription",active:true},features:{},models:[]};},
   async request(){unexpected++;throw Error("No third-party calls allowed");}};
  const run=async(runeReadIndexEnabled,check)=>{
   const app=await startServer({workspace,account,runtime,runeReadIndexEnabled,auraCanary:false});
   try{
    const auth={Authorization:"Bearer "+app.capability};
    const request=(path,headers=auth)=>fetch(app.url+path,{headers});
    assert.equal((await request("/api/state")).status,200);
    await check(request,auth);
   }finally{await app.close();}
  };
  await run(false,async req=>{
   const disabled=await req(upstream);
   assert.notEqual(disabled.status,200);
   assert.equal(enumerations,0);
  });
  await run(true,async(req,auth)=>{
   assert.equal((await req(upstream,{})).status,401);
   assert.equal((await req(upstream,{...auth,Origin:"http://127.0.0.1:2"})).status,403);
   assert.equal((await req(upstream,{...auth,"X-PaastaCode-Account":"99999"})).status,403);
   assert.notEqual((await req(upstream+"&directory=foreign")).status,200);
   assert.equal(enumerations,0);
   const response=await req(upstream);
   assert.equal(response.status,200);
   assert.equal(response.headers.get("cache-control"),"no-store");
   const payload=await response.json();
   assert.deepEqual(payload,{data:[{id:eligible.id,title:eligible.title,location:{directory:workspace},time:eligible.time}],cursor:{next:null}});
   assert.equal(enumerations,1);
   assert.equal(unexpected,0);
  });
 }finally{
  if(dirname(root)===base&&await realpath(root).catch(()=>null)===root)await rm(root,{force:true,recursive:true});
 }
});

