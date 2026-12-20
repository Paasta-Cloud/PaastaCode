
import test from "node:test";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
process.env.PAASTACODE_HOME=resolve(".artifacts/chat-tail-backend-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const {CodeRuntime}=await import("../src/runtime.mjs");
const workspace=resolve(".artifacts/chat-tail-backend-project-"+process.pid);
await mkdir(workspace,{recursive:true});
const msg=(i,out)=>({info:{id:"msg_fixture"+i,role:"assistant",time:{created:i}},
  parts:[{id:"prt_"+i,type:"tool",tool:"read",state:{status:"completed",output:out}}]});
const long=Array.from({length:210},(_,i)=>msg(i,String(i).padStart(3,"0")+"X".repeat(34*1024)));
const exact=Array.from({length:24},(_,i)=>msg(i,"short"));
const giant=[msg(0,"older"),msg(1,"X".repeat(430*1024))];
const sessions=["long","exact","giant","foreign"].map(id=>({id:"ses_"+id,title:id,directory:id==="foreign"?resolve("another-project"):workspace}));
const histories={ses_long:long,ses_exact:exact,ses_giant:giant};
let reads=0,fulls=0,release,started;
const blocked=new Promise(resolve=>{release=resolve;});
const entering=new Promise(resolve=>{started=resolve;});
class FixtureNative extends CodeRuntime{
  async start(){this.url="http://127.0.0.1:1";}
  async stop(){this.url=null;}
  async call(path){
    if(path==="/session/status")return {};
    const [,root,id,verb]=path.split("/");
    if(root==="session"&&verb?.startsWith("message")){
      if(verb==="message?limit=25"){
        reads++;if(id==="ses_long"){started();await blocked;}
        return histories[id].slice(-25);
      }
      assert.equal(verb,"message");fulls++;
      return histories[id];
    }
    const session=sessions.find(session=>session.id===id);
    return session||[];
  }
}
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
  async context(){return {account:{id:"local",tenantId:"test-fixture"},coding:{mode:"payg"},
   models:[{id:"fixture",input_toman_per_million:1,output_toman_per_million:2,supported_parameters:["tools"]}],features:{}};},
  async request(){throw Error("unexpected external call");}
};

test("fast native transcript previews stay small and duplicate reads share work; full history remains exact",async()=>{
  const app=await startServer({workspace,auraCanary:false,account,runtime:new FixtureNative(workspace)});
  const get=path=>fetch(app.url+"/api/"+path,{headers:{Authorization:"Bearer "+app.capability}});
  try{
    await get("state");
    const noAuth=await fetch(app.url+"/api/messages?id=ses_long&tail=1");
    assert.equal(noAuth.status,401);
    const outOfProject=await get("messages?id=ses_foreign&tail=1");
    assert(!outOfProject.ok);
    assert.equal(reads,0,"foreign session is rejected before pulling any transcript");
    const req=get("messages?id=ses_long&tail=1");
    await entering;
    const second=get("messages?id=ses_long&tail=1");
    await new Promise(resolve=>setTimeout(resolve,150));
    assert.equal(reads,1);
    release();
    const [a,b]=await Promise.all([req.then(r=>r.text()),second.then(r=>r.text())]);
    assert.equal(a,b);
    const {messages,complete}=JSON.parse(a);
    assert.equal(complete,false);
    assert.deepEqual(messages,long.slice(-messages.length));
    assert(Buffer.byteLength(a)<390*1024);
    assert.equal(fulls,0);
    const full=await (await get("messages?id=ses_long")).text();
    assert.deepEqual(JSON.parse(full),long);
    assert(Buffer.byteLength(full)>7*1024*1024);
    assert(Buffer.byteLength(a)<Buffer.byteLength(full)*0.06);
    const boundary=await (await get("messages?id=ses_exact&tail=1")).json();
    assert.deepEqual(boundary,{messages:exact,complete:true});
    const oversize=await (await get("messages?id=ses_giant&tail=1")).json();
    assert.deepEqual(oversize,{messages:giant.slice(-1),complete:false});
    console.log("Synthetic wire payload: "+Buffer.byteLength(full)+" -> "+Buffer.byteLength(a)+" bytes");
  }finally{release();await app.close();}
});
