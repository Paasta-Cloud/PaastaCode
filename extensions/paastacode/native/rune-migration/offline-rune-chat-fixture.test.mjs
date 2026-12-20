import test from "node:test";
import assert from "node:assert/strict";
import {fixturePrompt,fixtureSession,fixtureTool,openRuneChatFixture} from "./offline-rune-chat-fixture.mjs";
const endpoint="/api/session/"+fixtureSession;
const messageID="msg_fixtureClient";
const prompt=(app,text=fixturePrompt,id=messageID)=>fetch(app.url+endpoint+"/prompt",{method:"POST",
 headers:{"Content-Type":"application/json"},body:JSON.stringify({id,text})});
async function events(app){
 const controller=new AbortController();
 const res=await fetch(app.url+"/api/event",{signal:controller.signal});
 assert.equal(res.headers.get("content-type"),"text/event-stream");
 const reader=res.body.getReader(),decoder=new TextDecoder();
 let buffer="";
 return {close:()=>controller.abort(),next:async()=>{
  while(!buffer.includes("\n\n")){
   const x=await reader.read();
   assert.equal(x.done,false);buffer+=decoder.decode(x.value,{stream:true});
  }
  const i=buffer.indexOf("\n\n"),line=buffer.slice(0,i);buffer=buffer.slice(i+2);
  assert.match(line,/^data: /);return JSON.parse(line.slice(6));
 }};
}
test("native-shaped matching ACK and app event stream carry one read receipt and answer",{timeout:3000},async t=>{
 const app=await openRuneChatFixture();t.after(()=>app.close());
 const s=await events(app);t.after(()=>s.close());assert.equal((await s.next()).type,"server.connected");
 const ack=await prompt(app);assert.equal(ack.status,200);assert.equal((await ack.json()).data.id,messageID);
 const records=[];
 do records.push(await s.next());while(records.at(-1).type!=="session.execution.succeeded");
 assert.equal(records.length,10);
 assert.equal(records[0].type,"session.prompted");assert.equal(records[0].data.messageID,messageID);
 assert.ok(records.every(record=>record.data.sessionID===fixtureSession));
 const called=records.find(e=>e.type==="session.tool.called");
 const completed=records.find(e=>e.type==="session.tool.success");
 assert.equal(called.data.name,fixtureTool);assert.equal(completed.data.id,called.data.id);
 assert.deepEqual(completed.data.metadata.workspaceRead,{start:1,end:7,lineCount:7,truncated:false});
 assert.equal(records.find(e=>e.type==="session.text.delta").data.delta,"7");
 assert.deepEqual(app.counts(),{dispatched:1,toolRuns:1});
});
test("lost ACK reconciles by message ID; duplicates and reconnect do not run again",{timeout:3000},async t=>{
 const app=await openRuneChatFixture({dropFirstAck:true});t.after(()=>app.close());
 await assert.rejects(prompt(app));
 const history=await fetch(app.url+endpoint+"/message").then(r=>r.json());
 assert.equal(history.data.length,1);assert.equal(history.data[0].id,messageID);
 const acks=await Promise.all([prompt(app),prompt(app)]);
 for(const ack of acks)assert.equal((await ack.json()).data.id,messageID);
 const s=await events(app);t.after(()=>s.close());assert.equal((await s.next()).type,"server.connected");
 assert.equal((await prompt(app,"different prompt")).status,409);
 assert.deepEqual(app.counts(),{dispatched:1,toolRuns:1});
});
test("incomplete tool emits native execution failure and does not execute/fallback",{timeout:3000},async t=>{
 const app=await openRuneChatFixture({partialTool:true});t.after(()=>app.close());
 const s=await events(app);t.after(()=>s.close());await s.next();await prompt(app);
 const kinds=[];
 do kinds.push((await s.next()).type);while(kinds.at(-1)!=="session.execution.failed");
 assert.deepEqual(kinds,["session.prompted","session.step.started","session.tool.input.started","session.step.failed","session.execution.failed"]);
 assert.equal((await fetch(app.url+"/v1/chat/completions",{method:"POST"})).status,404);
 assert.deepEqual(app.counts(),{dispatched:1,toolRuns:0});
});

