import test from "node:test";
import assert from "node:assert/strict";
import {collectAuraUsage} from "../src/aura-ledger.mjs";
import {projectAuraOutcome} from "../src/aura-recovery.mjs";
import {observeProviderStream,normalizePaastaChatStreamErrors} from "../src/provider-stream-shape.mjs";
import {Readable} from "node:stream";
import {modelIssue,invalidToolArguments,toolArgumentIssue} from "../web/model-issue.js";
const frame=(body)=>"data: "+JSON.stringify(body)+"\r\n\r\n";
const parse=(str,path="/chat/completions",failed=false)=>{
 const parser=observeProviderStream(path),bytes=Buffer.from(str);
 for(let i=0;i<bytes.length;i+=7)parser.note(bytes.subarray(i,i+7));
 return parser.finish(failed);
};
const tools=(data,finish_reason=null)=>frame({choices:[{index:0,finish_reason,delta:{tool_calls:[{index:0,function:{arguments:data}}]}}]});
test("bounded frame parser distinguishes Chat Completions terminal signals",()=>{
 const stop=frame({choices:[{finish_reason:"stop",index:0,delta:{content:"سلام"}}]});
 assert.equal(parse(stop+"data: [DONE]\r\n\r\n").flags.streamEnd,"complete");
 assert.equal(parse(stop).flags.streamEnd,"finish-only");
 assert.equal(parse("data: [DONE]\n\n").flags.streamEnd,"done-only");
 assert.equal(parse('data: {"choices":[{}]}\n\n').flags.streamEnd,"missing-terminal");
 assert.equal(parse('data: {"choices":[').flags.streamEnd,"framing-incomplete");
 assert.equal(parse(stop,"/chat/completions",true).flags.streamEnd,"socket-closed");
 const observed=parse(stop+frame({error:{code:"stream_error",type:"stream_error",message:"PRIVATE-payload"}}));
 assert.equal(observed.flags.streamEnd,"in-band-error");
 assert.equal(observed.error.error.code,"stream_error");
 assert.doesNotMatch(JSON.stringify(observed),/PRIVATE|سلام/);
});
test("flat Paasta SSE stream_error records typed evidence without the message",()=>{
 const payload=frame({message:"PRIVATE_RESPONSE",type:"stream_error",code:"stream_error"});
 for(const stream of [payload,payload+"data: [DONE]\n\n","event: stream_error\n"+frame({message:"PRIVATE_RESPONSE"})]){
  const observed=parse(stream);
  assert.equal(observed.flags.streamEnd,"in-band-error");
  assert.deepEqual(observed.error,{error:{code:"stream_error",type:"stream_error"}});
  assert.doesNotMatch(JSON.stringify(observed),/PRIVATE_RESPONSE/);
 }
 const content=frame({choices:[{index:0,finish_reason:"stop",delta:{content:"stream_error"}}]});
 assert.equal(parse(content+"data: [DONE]\n\n").flags.streamEnd,"complete");
});
test("normal tool arguments are not marked open; truncation exposes counts, not content",()=>{
 const complete=parse(tools('{"content":"a\\')+tools('"b"}',"tool_calls")+"data: [DONE]\n\n");
 assert.equal(complete.flags.streamUnclosedToolArguments,0);
 assert.equal(complete.flags.streamEnd,"complete");
 const partial=parse(tools('{"content":"TOP_SECRET')+tools(" partial","length")+"data: [DONE]\n\n");
 assert.equal(partial.flags.streamUnclosedToolArguments,1);
 assert.equal(partial.flags.streamFinish,"length");
 assert.equal(partial.flags.streamEnd,"incomplete");
 assert.doesNotMatch(JSON.stringify(partial),/TOP_SECRET|partial/);
});
test("tool_calls terminal does not imply valid arguments; bounds degrade to unknown",()=>{
 const ending="data: [DONE]\n\n";
 const open=parse(tools('{"file":"truncated',"tool_calls")+ending);
 assert.equal(open.flags.streamEnd,"incomplete");
 assert.equal(open.flags.streamUnclosedToolArguments,1);
 const invalid=parse(tools('{"file":"closed",}',"tool_calls")+ending);
 assert.equal(invalid.flags.streamEnd,"invalid-tool-input");
 assert.equal(invalid.flags.streamMalformedToolArguments,1);
 assert.equal(invalid.flags.streamUnclosedToolArguments,0);
 const huge=parse(tools('{"file":"'+ "a".repeat(65000))+tools("b".repeat(800)+'"}',"tool_calls")+ending);
 assert.equal(huge.flags.streamUncheckedToolArguments,1);
 assert.equal(huge.flags.streamMalformedToolArguments,0);
 const finalArgs=parse(frame({type:"response.function_call_arguments.delta",output_index:0,delta:'{"pa'})+
   frame({type:"response.function_call_arguments.done",output_index:0,arguments:'{"path":"safe"}'})+
   frame({type:"response.completed"}),"/responses");
 assert.equal(finalArgs.flags.streamUnclosedToolArguments,0);
 assert.equal(finalArgs.flags.streamMalformedToolArguments,0);
 assert.equal(finalArgs.flags.streamEnd,"complete");
});
test("Responses terminal event is recognized; usage is not an authoritative receipt",()=>{
 const complete=parse(frame({type:"response.completed",response:{usage:{input_tokens:4,output_tokens:6}}}),"/responses");
 assert.equal(complete.flags.streamEnd,"complete");
 assert.equal(complete.flags.streamUsageSeen,true);
 const partial=parse(frame({type:"response.incomplete",response:{incomplete_details:{reason:"max_output_tokens"}}}),"/responses");
 assert.equal(partial.flags.streamEnd,"incomplete");assert.equal(partial.flags.streamFinish,"length");
});
test("detects engine envelopes but not copied raw prose; recognizes parser truncation without reading payload",()=>{
 const message="stopped; no charge";
 assert.equal(modelIssue({name:"UnknownError",data:{message:JSON.stringify({message,type:"stream_error"})}}),"stream");
 assert.equal(modelIssue({data:{message:"someone wrote stream_error in a note"}}),null);
 assert.equal(invalidToolArguments("The arguments provided to the tool are invalid: Invalid input for tool write: JSON parsing failed."+"x".repeat(22000)+" Error message: JSON Parse error: Unterminated string"),"tool-args-incomplete");
 assert.equal(invalidToolArguments("Invalid input for tool write: JSON parsing failed. Error message: Unexpected token"),"tool-args-invalid");
 assert.equal(invalidToolArguments("a README talks about Invalid input for tool write: JSON parsing failed."),null);
});

test("completed reserved 'invalid' wrapper is a failed tool; ordinary output is not reinterpreted",()=>{
 const raw="The arguments provided to the tool are invalid: Invalid input for tool write: JSON parsing failed. Error message: Unterminated string";
 const row={type:"tool",tool:"invalid",callID:"fixture",state:{status:"completed",output:raw}};
 const read={...row,tool:"read",callID:"real-read"};
 assert.equal(toolArgumentIssue(row),"tool-args-incomplete");
 assert.equal(toolArgumentIssue(read),null);
 const reply={info:{role:"assistant",id:"msg_Reply",parentID:"msg_User",time:{completed:2},finish:"tool-calls"},parts:[row,read]};
 const usage=collectAuraUsage([reply]);
 assert.equal(usage.toolStates.error,1);assert.equal(usage.toolStates.completed,1);
 const outcome=projectAuraOutcome({run:{status:"completed"},history:[{info:{id:"msg_User",role:"user"},parts:[{type:"text",text:"fixture"}]},reply],
   anchor:"msg_User",busy:false});
 assert.equal(outcome.tools.failed,1);assert.equal(outcome.tools.completed,1);assert.equal(outcome.recovery.replay,false);
});

test("normalization preserves normal and oversized response bytes and rewrites only the typed flat envelope", async()=>{
 const raw=Buffer.from(frame({choices:[{delta:{content:"سلام stream_error"}}]}));
 const normal=Buffer.from(frame({error:{code:"stream_error",type:"stream_error",message:"nested envelope"}}));
 const large=Buffer.from(frame({choices:[{delta:{content:"A".repeat(145000)}}]}));
 const recoverable=Buffer.from("event: message\r\n"+frame({message:"PRIVATE_RESPONSE",code:"stream_error",type:"stream_error"}));
 const incomplete=Buffer.from('data: {"message":"unclosed');
 const input=Buffer.concat([raw,normal,large,recoverable,incomplete]);
 const slices=[];for(let i=0;i<input.length;i+=17)slices.push(input.subarray(i,i+17));
 const output=[];for await(const chunk of Readable.from(slices).pipe(normalizePaastaChatStreamErrors()))output.push(chunk);
 const result=Buffer.concat(output),expectedPrefix=Buffer.concat([raw,normal,large]);
 assert.deepEqual(result.subarray(0,expectedPrefix.length),expectedPrefix);
 assert.deepEqual(result.subarray(result.length-incomplete.length),incomplete);
 const middle=result.subarray(expectedPrefix.length,result.length-incomplete.length).toString();
 assert.match(middle,/^event: message\r\ndata: /);
 assert.equal(JSON.parse(middle.split("\r\n")[1].slice(6)).error.code,"stream_error");
 assert.doesNotMatch(middle,/PRIVATE_RESPONSE/);
});

test("output audit records visible payload versus reasoning-only without content",()=>{
 const chat=(delta,finish_reason=null)=>frame({choices:[{index:0,finish_reason,delta}]});
 const stop="data: [DONE]\n\n";
 const local=parse(chat({reasoning_content:"PRIVATE_REASON"})+chat({content:" "},"stop")+stop).flags;
 assert.equal(local.streamVisibleTextSeen,false);
 assert.equal(local.streamVisibleTextBytes,1);
 assert.equal(local.streamReasoningBytes,14);
 const complete=parse(chat({content:"PRIVATE_ANSWER",reasoning:"PRIVATE_REASON"},"stop")+stop).flags;
 assert.equal(complete.streamVisibleTextSeen,true);
 assert.equal(complete.streamVisibleTextBytes,14);
 assert.doesNotMatch(JSON.stringify(complete),/PRIVATE_/);
 const responses=parse(frame({type:"response.output_text.delta",delta:"hello"})+
   frame({type:"response.reasoning_summary_text.delta",delta:"hidden"})+
   frame({type:"response.completed"}),"/responses").flags;
 assert.equal(responses.streamVisibleTextSeen,true);
 assert.equal(responses.streamVisibleTextBytes,5);
 assert.equal(responses.streamReasoningBytes,6);
});
