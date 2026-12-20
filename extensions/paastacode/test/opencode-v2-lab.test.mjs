import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {resolve} from "node:path";
import {createOpenCodeV2LabTransport,readOpenCodeV2LabEvents,withOpenCodeV2Lab} from "../src/opencode-v2-lab.mjs";
import { normalizeOpenCodeV2Event } from "../src/opencode-v2-events-adapter.mjs";


test("isolated v2 transport validates API scope, authorization, shapes and in-band limits",async()=>{
 const requests=[];
 const workspace=resolve(".artifacts/test-isolated-v2");
 const server=createServer((req,res)=>{
   requests.push({url:req.url,authorization:req.headers.authorization});
   if(req.url==="/api/info")return res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify({data:{version:"2.6.4"}}));
   if(req.url==="/api/model")return res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify({data:"A".repeat(2200000)}));
   if(req.url==="/api/agent")return res.writeHead(200,{"Content-Type":"text/html"}).end("<html>wrong protocol</html>");
   if(req.url==="/api/session/fixture")return res.writeHead(204).end();
   if(req.url==="/api/event")return res.writeHead(200,{"Content-Type":"text/event-stream"}).end("data: "+JSON.stringify({type:"server.connected"})+"\n\n");
   res.writeHead(401,{"Content-Type":"application/json"}).end(JSON.stringify({error:"unauthorized"}));
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 try{
   const origin="http://127.0.0.1:"+server.address().port;
   assert.throws(()=>createOpenCodeV2LabTransport({origin:"https://example.com",password:"x",workspace}),/loopback/);
   const transport=createOpenCodeV2LabTransport({origin,password:"synthetic",workspace});
   await assert.rejects(transport.request("https://example.com/api/info"),/Invalid/);
   await assert.rejects(transport.request("/api/unknown"),/unsupported/);
   await assert.rejects(transport.request("/api/session?directory="+encodeURIComponent(resolve("unrelated"))),/another workspace/);
   await assert.rejects(transport.request("/api/session/%2fabout"),/unsupported/);
   await assert.rejects(transport.request("/api/model?"+new URLSearchParams({"location[directory]":resolve("unrelated")})),/another workspace/);
   assert.equal(requests.length,0);
   assert.deepEqual(await transport.request("/api/info"),{status:200,data:{data:{version:"2.6.4"}}});
   assert.equal(requests.at(-1).authorization,"Basic "+Buffer.from("opencode:synthetic").toString("base64"));
   assert.deepEqual(await transport.request("/api/session/fixture",{method:"PATCH",body:{title:"fixture"}}),{status:204,data:null});
   await assert.rejects(transport.request("/api/agent"),/not return JSON/);
   await assert.rejects(transport.request("/api/model"),/exceeded/);
   assert.match(await (await transport.openEventStream()).text(),/server.connected/);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

const candidate=process.env.PAASTACODE_V2_LAB_BINARY;
test("official 2.6.4 native Windows candidate supports isolated synthetic session lifecycle",{skip:!candidate,timeout:45000},async()=>{
 await withOpenCodeV2Lab(candidate,async({request,openEventStream,version})=>{
   assert.equal(version,"2.6.4");
   const connected=await openEventStream({timeout:12_000});
   const events=readOpenCodeV2LabEvents(connected.body);
   async function lifecycle(type,sessionId){
     for(let i=0;i<32;i++){
       const {done,value}=await events.next();if(done)break;
       const item=normalizeOpenCodeV2Event(value,{sessionId});
       if(item?.type===type)return item;
     }
     throw Error("Candidate did not emit "+type);
   }
   try{
     assert.equal((await events.next()).value?.type,"server.connected");
     const title="Isolated migration lab fixture";
     const create=await request("/api/session",{method:"POST",body:{title}});
     assert.equal(create.status,200);
     const sid=create.data.data.id;
     assert.match(sid,/^ses_/);
     const path="/api/session/"+encodeURIComponent(sid);
     const created=await lifecycle("session.created",sid);
     assert.equal(created.properties.title,title);
     const opened=await request(path);
     assert.equal(opened.data.data.title,title);
     const list=await request("/api/session");
     assert(list.data.data.some(entry=>entry.id===sid));
     const renamed="Isolated renamed fixture";
     assert.equal((await request(path,{method:"PATCH",body:{title:renamed}})).status,204);
     const rename=await lifecycle("session.renamed",sid);
     assert.equal(rename.properties.title,renamed);
     assert.equal((await request(path,{method:"DELETE"})).status,204);
     const deleted=await lifecycle("session.deleted",sid);
     assert(created.sequence<rename.sequence&&rename.sequence<deleted.sequence);
   }finally{await events.return();}
 });
});
