import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {startTaskBudgetRelay} from "../src/task-budget-relay.mjs";
const sid="ses_Tested",uuid="a0000000-0000-4000-8000-000000000033";
const listen=async server=>{await new Promise(r=>server.listen(0,"127.0.0.1",r));return "http://127.0.0.1:"+server.address().port;};
const close=async server=>{server.closeAllConnections();await new Promise(r=>server.close(r));};

test("observer-only relay streams the response and unbounded legitimate payload without billing rewrites",async()=>{
 const huge=JSON.stringify({model:"fixture",input:"x".repeat(8*1024*1024+64),max_output_tokens:10000});
 let posted;
 const upstream=createServer(async(req,res)=>{
  assert.equal(req.url,"/api/ai/v1/responses");
  assert.equal(req.headers.authorization,"Bearer fixture-key");
  const chunks=[];for await(const data of req)chunks.push(data);posted=Buffer.concat(chunks).toString();
  res.writeHead(200,{"content-type":"text/event-stream","x-paasta-request-id":uuid});
  res.write("data: first\n\n");res.end("data: [DONE]\n\n");
 });
 const origin=await listen(upstream),observed=[];
 const relay=await startTaskBudgetRelay({upstream:origin+"/api/ai/v1",apiKey:"fixture-key",responses:true,
   receiptObserver(meta){observed.push(meta);return {async complete(resp){observed.push({url:resp.url,id:resp.headers.get("x-paasta-request-id")});throw Error("Telemetry collector failed");}};}});
 try{
  const blocked=await fetch(relay.baseURL+"/responses",{method:"POST",body:"x"});
  assert.equal(blocked.status,403);
  const response=await fetch(relay.baseURL+"/responses",{method:"POST",headers:{Authorization:"Bearer "+relay.apiKey,"x-opencode-session-id":sid},body:huge});
  assert.equal(response.status,200);assert.equal(await response.text(),"data: first\n\ndata: [DONE]\n\n");
  assert.equal(posted,huge);
  assert.deepEqual(observed,[{sessionId:sid,path:"/responses",model:undefined},{url:origin+"/api/ai/v1/responses",id:uuid}]);
 }finally{await relay.close();await close(upstream);}
});

test("capture with a bound bridge retains its existing output limit and marks network misses",async()=>{
 let native=0,misses=0;
 const server=createServer(async(req,res)=>{
  if(req.url.startsWith("/budget?")){
   assert.equal(req.headers.authorization,"Bearer budget-cap");
   assert.equal(req.url,"/budget?id="+sid);
   res.writeHead(200,{"content-type":"application/json"}).end(JSON.stringify({maxOutputTokens:2048}));return;
  }
  assert.equal(req.url,"/api/ai/v1/chat/completions");
  let raw="";for await(const chunk of req)raw+=chunk;
  assert.equal(JSON.parse(raw).max_tokens,2048);
  if(++native===2){req.socket.destroy();return;}
  res.writeHead(200,{"content-type":"application/json","x-paasta-request-id":uuid}).end('{"ok":true}');
 });
 const origin=await listen(server),observed=[];
 const relay=await startTaskBudgetRelay({upstream:origin+"/api/ai/v1",apiKey:"fixture",bridge:{url:origin+"/budget",capability:"budget-cap"},
 receiptObserver(meta){observed.push(meta);return {complete(){throw Error("ignored");},miss(){misses++;}};}});
 try{
   const send=()=>fetch(relay.baseURL+"/chat/completions",{method:"POST",headers:{Authorization:"Bearer "+relay.apiKey,"x-opencode-session-id":sid},body:JSON.stringify({model:"fixture",max_tokens:4000})});
   const ok=await send();assert.deepEqual(await ok.json(),{ok:true});
   const missing=await send();assert.equal(missing.status,503);assert.equal(misses,1);
   assert.deepEqual(observed,[{sessionId:sid,path:"/chat/completions",model:"fixture"},{sessionId:sid,path:"/chat/completions",model:"fixture"}]);
 }finally{await relay.close();await close(server);}
});
