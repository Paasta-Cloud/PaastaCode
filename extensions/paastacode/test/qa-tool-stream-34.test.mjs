
import test from "node:test";
import assert from "node:assert/strict";
import {Readable} from "node:stream";
import {observeProviderStream,normalizePaastaChatStreamErrors} from "../src/provider-stream-shape.mjs";
import {preservesCompleteScopedReadReceipt as keep} from "../src/opencode-v2-runtime.mjs";

const frame=(value,eol="\n")=>"data: "+JSON.stringify(value)+eol+eol;
const done="data: [DONE]\n\n";
const chat=(delta,finish_reason=null,index=0)=>frame({choices:[{index,delta,finish_reason}]});
const tool=(args,finish=null,index=0)=>chat({tool_calls:[{index,function:{arguments:args}}]},finish);
function observe(input,{path="/chat/completions",step=9,failed=false}={}){
 const s=observeProviderStream(path),buf=Buffer.from(input);for(let n=0;n<buf.length;n+=step)s.note(buf.subarray(n,n+step));return s.finish(failed);
}
const beforeStop=bad=>observe(bad+chat({content:"useful answer"},"stop")+done).flags;
const validity=[
 ["null choice does not discard later useful text",frame({choices:[null]})],
 ["null tool entry does not discard later frame",chat({tool_calls:[null]})],
 ["null data document is diagnosed",frame(null)],
 ["array data document is diagnosed",frame([])],
 ["unrepresentable Chat tool index is diagnosed",chat({tool_calls:[{index:12,function:{arguments:"{}"}}]})],
 ["non-text Chat arguments are diagnosed",chat({tool_calls:[{index:0,function:{arguments:7}}]})],
 ["string choice index is not coerced",chat({content:"wrong choice"},null,"0")],
];
let count=0;
const scenario=(name,fn)=>{count++;test("tool-stream-"+String(count).padStart(2,"0")+" "+name,fn);};
for(const [name,input] of validity)scenario(name,()=>{
 const f=beforeStop(input);assert.equal(f.streamMalformedFrames,1);assert.equal(f.streamVisibleTextSeen,true);assert.equal(f.streamFinish,"stop");
});
scenario("name-only tool without subsequent JSON is invalid at terminal",()=>{
 const f=observe(chat({tool_calls:[{index:0,function:{name:"fixture"}}]},"tool_calls")+done).flags;
 assert.equal(f.streamToolArgumentCount,1);assert.equal(f.streamMalformedToolArguments,1);assert.equal(f.streamEnd,"invalid-tool-input");
});
scenario("Responses function arguments missing an index are diagnostic failures",()=>{
 const f=observe(frame({type:"response.function_call_arguments.delta",delta:"{}"})+frame({type:"response.completed"}),{path:"/responses"}).flags;
 assert.equal(f.streamMalformedFrames,1);assert.equal(f.streamToolArgumentCount,0);
});
scenario("Responses non-string arguments are diagnostic failures",()=>{
 const f=observe(frame({type:"response.function_call_arguments.done",output_index:0,arguments:null})+frame({type:"response.completed"}),{path:"/responses"}).flags;
 assert.equal(f.streamMalformedFrames,1);assert.equal(f.streamToolArgumentCount,0);
});

scenario("CR-only SSE terminal and payload",()=>{
 const f=observe(frame({choices:[{delta:{content:"متن"},finish_reason:"stop"}]},"\r")+"data: [DONE]\r\r",{step:2}).flags;
 assert.equal(f.streamEnd,"complete");assert.equal(f.streamUnfinishedFrame,false);assert.equal(f.streamVisibleTextBytes,6);
});
scenario("bytewise CRLF across chunk boundaries is one delimiter",()=>{
 const f=observe(frame({choices:[{delta:{content:"Hi"},finish_reason:"stop"}]},"\r\n")+"data: [DONE]\r\n\r\n",{step:1}).flags;
 assert.equal(f.streamEvents,2);assert.equal(f.streamEnd,"complete");
});
scenario("mixed CR, LF and CRLF preserve each event exactly",()=>{
 const a=frame({choices:[{delta:{content:"A"}}]},"\r"),b=frame({choices:[{delta:{content:"B"}}]}),c=frame({choices:[{finish_reason:"stop"}]},"\r\n");
 const f=observe(a+b+c+done,{step:3}).flags;assert.equal(f.streamEvents,4);assert.equal(f.streamVisibleTextBytes,2);assert.equal(f.streamEnd,"complete");
});
scenario("heartbeat/event fields do not add visible text",()=>{
 const f=observe(": heartbeat\r\r"+chat({content:"result"},"stop")+done).flags;
 assert.equal(f.streamEvents,2);assert.equal(f.streamVisibleTextBytes,6);
});
scenario("multi-line SSE data is parsed as one JSON document",()=>{
 const f=observe('data: {"choices":[\ndata: {"delta":{"content":"paired"},"finish_reason":"stop"}]}\n\n'+done).flags;
 assert.equal(f.streamVisibleTextBytes,6);assert.equal(f.streamEvents,2);assert.equal(f.streamEnd,"complete");
});
scenario("unterminated frames remain visible as incomplete even with dropped socket",()=>{
 const f=observe(chat({content:"finished"},"stop")+'data: {"x":',{failed:true}).flags;
 assert.equal(f.streamEnd,"socket-closed");assert.equal(f.streamUnfinishedFrame,true);assert.equal(f.streamFinish,"stop");
});
scenario("mixed script whitespace does not count as a visible reply",()=>{
 const f=observe(chat({content:" \t\n\u2003"},"stop")+done).flags;assert.equal(f.streamVisibleTextSeen,false);assert.equal(f.streamVisibleTextBytes,6);
});
scenario("UTF-8 split around emoji preserves exactly its byte count",()=>{
 const f=observe(chat({content:"🟢آ"},"stop")+done,{step:1}).flags;
 assert.equal(f.streamVisibleTextBytes,6);assert.equal(f.streamVisibleTextSeen,true);
});
scenario("two interlaced calls each assemble a complete scoped object",()=>{
 const f=observe(tool('{"a":',null,0)+tool('{"b":',null,1)+tool("1}",null,0)+tool("2}","tool_calls",1)+done).flags;
 assert.equal(f.streamToolArgumentCount,2);assert.equal(f.streamMalformedToolArguments,0);assert.equal(f.streamUnclosedToolArguments,0);
});
scenario("name-only chunk followed by real empty object completes normally",()=>{
 const f=observe(chat({tool_calls:[{index:0,function:{name:"fixture"}}]})+tool("{}","tool_calls")+done).flags;assert.equal(f.streamEnd,"complete");assert.equal(f.streamToolArgumentCount,1);assert.equal(f.streamMalformedToolArguments,0);
});
scenario("Responses finalized argument object replaces truncated incremental text",()=>{
 const f=observe(frame({type:"response.function_call_arguments.delta",output_index:1,delta:'{"inco'})+frame({type:"response.output_item.done",output_index:1,item:{type:"function_call",arguments:'{"name":"toy"}'}})+frame({type:"response.completed"}),{path:"/responses"}).flags;
 assert.equal(f.streamEnd,"complete");assert.equal(f.streamUnclosedToolArguments,0);assert.equal(f.streamToolArgumentCount,1);
});
scenario("Responses reasoning summary alone stays invisible with terminal evidence",()=>{
 const f=observe("event: response.reasoning_summary_text.delta\rdata: {\"delta\":\"private reasoning\"}\r\revent: response.completed\rdata: {}\r\r",{path:"/responses",step:3}).flags;
 assert.equal(f.streamEnd,"complete");assert.equal(f.streamVisibleTextSeen,false);assert.equal(f.streamReasoningBytes,17);
});

const completeTool=tool("{}","tool_calls")+done;
const tryKeep=(grant,input,extra={})=>keep(grant,{httpStatus:200,transportFailed:true,stream:observe(input,{step:4,failed:true}).flags,...extra});
scenario("read receipt retained with CR-only full tool terminal and clean tail",()=>{
 assert.equal(tryKeep({extra:"inspect"},completeTool.replaceAll("\n","\r")),true);
});
scenario("complete terminal followed by incomplete data does not retain lease",()=>{
 assert.equal(tryKeep({extra:"inspect"},completeTool+'data: {"choices"'),false);
});
scenario("valid tool followed by null choice does not retain lease",()=>{
 assert.equal(tryKeep({inventory:true},tool("{}",null)+frame({choices:[null]})+chat({},"tool_calls")+done),false);
});
scenario("valid JSON arguments followed by wrong tool index stay conservatively closed",()=>{
 assert.equal(tryKeep({inventory:true},tool("{}")+chat({tool_calls:[{index:12,function:{arguments:"{}"}}]},"tool_calls")+done),false);
});
scenario("tool lease does not survive oversized unchecked arguments",()=>{
 const s=tool('{"x":"'+"a".repeat(64400))+tool("b".repeat(2000)+'"}',"tool_calls")+done;
 assert.equal(observe(s,{failed:true}).flags.streamUncheckedToolArguments,1);assert.equal(tryKeep({extra:"inspect"},s),false);
});
scenario("two complete calls never qualify for one-shot receipt",()=>{
 assert.equal(tryKeep({approved:{}},tool("{}",null,0)+tool("{}","tool_calls",1)+done),false);
});
scenario("partial frames may not preserve scopes marked QA even with a clean terminal",()=>{
 assert.equal(tryKeep({inventory:true,qa:true},completeTool),false);
});
scenario("HTTP 206 cannot preserve a receipt even with complete frames",()=>{
 assert.equal(tryKeep({extra:"inspect"},completeTool,{httpStatus:206}),false);
});

async function normalize(input,step=5){
 const b=Buffer.from(input),chunks=[];for(let i=0;i<b.length;i+=step)chunks.push(b.subarray(i,i+step));
 const out=[];for await(const chunk of Readable.from(chunks).pipe(normalizePaastaChatStreamErrors()))out.push(chunk);return Buffer.concat(out).toString();
}
scenario("quoted string containing typed error words is never rewritten",async()=>{
 const raw=chat({content:'Toy text says {"code":"stream_error"} and emoji 🔍'},"stop")+done;assert.equal(await normalize(raw,1),raw);
});
scenario("flat event cleanup preserves CRLF and event label",async()=>{
 const raw="event: message\r\n"+frame({message:"Synthetic words",code:"stream_error"},"\r\n");
 const got=await normalize(raw,3);assert.match(got,/^event: message\r\ndata: /);assert.ok(got.endsWith("\r\n\r\n"));assert.doesNotMatch(got,/Synthetic words/);
});
scenario("unfinished flat error envelope is left byte-for-byte, not fabricated",async()=>{
 const raw='data: {"type":"stream_error","message":"partial';assert.equal(await normalize(raw,2),raw);
});
scenario("flat payload with an extra field is not reinterpreted",async()=>{
 const raw=frame({type:"stream_error",message:"fixture literal",extra:true});assert.equal(await normalize(raw,6),raw);
});
assert.equal(count,34);
