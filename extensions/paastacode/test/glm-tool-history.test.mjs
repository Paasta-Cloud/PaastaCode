import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {slimGlmToolHistory,glmToolHistoryInspectLimit} from "../src/glm-tool-history.mjs";
import {startTaskBudgetRelay} from "../src/task-budget-relay.mjs";

const model="z-ai/glm-5.3-flash", path="/chat/completions", sid="ses_GlmFixture";
const say=(name,id,reasoning,visible="")=>({role:"assistant",tool_calls:[{id,type:"function",function:{name,arguments:"{}"}}],
  reasoning_content:reasoning,...(visible?{content:visible}:{})});
const result=(tool_call_id,content)=>({role:"tool",tool_call_id,content});
const sample=({name=model,bodyPadding=106000,currentOutput="todo-progress"}={})=>({
  model:name,stream:true,max_tokens:8192,tool_choice:"auto",temperature:0.3,
  tools:[{type:"function",function:{name:"todowrite",description:"Read-only fixture description"}}],messages:[
    {role:"system",content:"S".repeat(bodyPadding)},
    {role:"user",content:"Keep all user input exactly."},
    say("read","r","reasoning-one"),result("r","start read\n"+"a".repeat(37209)+"\nfinal read"),
    say("bash","b","reasoning-two"),result("b","start bash\n"+"b".repeat(33000)+"\nfinal bash"),
    say("todowrite","t","reasoning-current","Current mixed visible assistant text"),result("t",currentOutput),
  ]});
test("GLM pressure guard preserves reasoning, current tool batch, user and request metadata byte-for-byte",t=>{
  const original=sample();
  const raw=JSON.stringify(original),got=slimGlmToolHistory(raw,{model,path});
  assert(got);assert.equal(got.trimmedToolResults,2);
  assert.equal(got.originalBytes,Buffer.byteLength(raw));
  assert(Buffer.byteLength(got.body)<145000);
  t.diagnostic(`Synthetic wire bytes ${got.originalBytes} -> ${Buffer.byteLength(got.body)}`);
  const updated=JSON.parse(got.body);
  const copy=structuredClone(original);
  for(const [i,name] of [[3,"read"],[5,"bash"]]){
    const text=updated.messages[i].content;
    assert(text.startsWith("start "+name+"\n"));assert(text.endsWith("\nfinal "+name));assert(text.includes("original retained"));
    assert(text.length<copy.messages[i].content.length);
    copy.messages[i].content=text;
  }
  assert.deepEqual(updated,copy);
  assert.equal(updated.messages[6].reasoning_content,"reasoning-current");
  assert.equal(updated.messages[6].content,"Current mixed visible assistant text");
  assert.equal(updated.messages[7].content,"todo-progress");
  assert.equal(original.messages[3].content.length,37209+"start read\n\nfinal read".length);
});
test("no modification for recent/unknown tool, other models, Responses, malformed, small, or uninspectable data",()=>{
  const inherited=sample({currentOutput:"new call: "+"c".repeat(64000)});
  assert.equal(JSON.parse(slimGlmToolHistory(JSON.stringify(inherited),{model,path}).body).messages.at(-1).content,inherited.messages.at(-1).content);
  const other="qwen/qwen4-35b-a3b";
  assert.equal(slimGlmToolHistory(JSON.stringify(sample({name:other})),{model:other,path}),null);
  assert.equal(slimGlmToolHistory(JSON.stringify(sample({name:other})),{model,path}),null);
  assert.equal(slimGlmToolHistory(JSON.stringify(sample()),{model,path:"/responses"}),null);
  assert.equal(slimGlmToolHistory(JSON.stringify(sample({bodyPadding:1})),{model,path}),null);
  assert.equal(slimGlmToolHistory(JSON.stringify(sample({bodyPadding:glmToolHistoryInspectLimit})),{model,path}),null);
  assert.equal(slimGlmToolHistory("!".repeat(200000),{model,path}),null);
  const unrecognized=sample();unrecognized.messages[2].tool_calls[0].function.name="custom";unrecognized.messages[4].tool_calls[0].function.name="network";
  assert.equal(slimGlmToolHistory(JSON.stringify(unrecognized),{model,path}),null);
});
test("relay dispatches once, records the transformed size, and still forwards other/larger requests exactly",{timeout:30000},async()=>{
 const expected=JSON.stringify(sample()),legacy=JSON.stringify(sample({bodyPadding:glmToolHistoryInspectLimit+444}));
 const other=JSON.stringify(sample({name:"qwen/qwen4-35b-a3b"}));
 const small=JSON.stringify(sample({bodyPadding:1}));
 const sent=[],observed=[];
 const upstream=createServer(async(req,res)=>{
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const payload=Buffer.concat(chunks).toString();sent.push(payload);
   res.writeHead(200,{"content-type":"text/event-stream"}).end("data: first\n\ndata: [DONE]\n\n");
 });
 await new Promise(resolve=>upstream.listen(0,"127.0.0.1",resolve));
 const relay=await startTaskBudgetRelay({upstream:"http://127.0.0.1:"+upstream.address().port,apiKey:"fixture-out",
   toolHistoryPolicy({sessionId,path:route}){return sessionId===sid&&route===path?model:null;},
   diagnosticsObserver(){return {request({shape}){observed.push(shape);}};}});
 const dispatch=async(body,which=sid)=>{
   const response=await fetch(relay.baseURL+path,{method:"POST",
     headers:{Authorization:"Bearer "+relay.apiKey,"x-opencode-session-id":which},body});
   assert.equal(response.status,200);assert.equal(await response.text(),"data: first\n\ndata: [DONE]\n\n");
 };
 try{
   await dispatch(expected);await dispatch(legacy);await dispatch(other);await dispatch(small);await dispatch(small,"ses_Unscoped");
   assert.equal(sent.length,5);assert.equal(sent[1],legacy);assert.equal(sent[2],other);assert.equal(sent[3],small);assert.equal(sent[4],small);
   assert.notEqual(sent[0],expected);
   assert.equal(observed[0].originalBytes,Buffer.byteLength(expected));
   assert.equal(observed[0].bytes,Buffer.byteLength(sent[0]));
   assert.equal(observed[0].trimmedToolResults,2);
   assert.equal(observed[1].parsed,false);
   assert.equal(observed[2].originalBytes,undefined);
   assert.equal(observed[0].historyGuard,"applied");assert.equal(observed[1].historyGuard,undefined);
   assert.equal(observed[2].historyGuard,undefined);assert.equal(observed[3].historyGuard,"unchanged");
   assert.equal(observed[4].historyGuard,"scope-mismatch");
 }finally{await relay.close();upstream.closeAllConnections();await new Promise(r=>upstream.close(r));}
});

