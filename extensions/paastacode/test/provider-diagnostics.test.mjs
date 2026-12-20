import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,readFile,readdir,realpath,rm,writeFile,mkdir} from "node:fs/promises";
import {basename,dirname,join} from "node:path";
import {tmpdir} from "node:os";
import {startTaskBudgetRelay} from "../src/task-budget-relay.mjs";
import {ProviderDiagnostics,providerRequestShape,providerFailureShape,providerResponseMetadata,serializeProviderStructure} from "../src/provider-diagnostics.mjs";
const sid="ses_Tested",model="z-ai/glm-5.3-flash";
const listen=async server=>{await new Promise(r=>server.listen(0,"127.0.0.1",r));return "http://127.0.0.1:"+server.address().port;};
const close=async server=>{server.closeAllConnections();await new Promise(r=>server.close(r));};
const cleanup=async root=>{const safe=await realpath(root),temp=await realpath(tmpdir());assert.equal(dirname(safe),temp);assert.match(basename(safe),/^paasta-diag-/);
  await rm(safe,{recursive:true,force:true,maxRetries:5,retryDelay:200});};
const acl=new Set([model]);

test("Chat and Responses diagnostics keep exact request/response bytes; scope and private redaction",{timeout:30000},async()=>{
 const root=await mkdtemp(join(tmpdir(),"paasta-diag-wire-"));
 const store=new ProviderDiagnostics({directory:root,project:"private-project-one"});
 const input={
   model,stream:true,thinking:{type:"private-thinking"},reasoning_effort:"private-level",
   messages:[{role:"user",content:[{type:"text",text:"PRIVATE-PROMPT"},{type:"image_url",image_url:{url:"PRIVATE-IMAGE"}},{type:"file",file:{file_data:"PRIVATE-DATA"}}]},{role:"assistant",reasoning_content:"PRIVATE-THOUGHT",tool_calls:[{function:{arguments:"PRIVATE-ARGS"}}]},
     {role:"tool",tool_call_id:"PRIVATE-ID",content:"PRIVATE-OUTPUT"}],
   tools:[{type:"function"}]
 };
 const reply=JSON.stringify({error:{code:"provider_rejected",type:"invalid_request_error",param:"messages[25].reasoning_content",message:"PRIVATE-PROVIDER-DETAIL"}});
 const observed=[];
 const provider=createServer(async(req,res)=>{
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   observed.push(Buffer.concat(chunks).toString("utf8"));
   if(req.url.endsWith("/responses"))res.writeHead(200,{"content-type":"text/event-stream"}).end("data: first\n\ndata: [DONE]\n\n");
   else res.writeHead(400,{"content-type":"application/json","x-paasta-request-id":"PRIVATE-RECEIPT","x-paasta-diagnostic-id":"01234567-89ab-4cde-8f01-23456789abcd","retry-after":"19","date":"Fri, 18 Dec 2026 17:37:45 GMT"}).end(reply);
 });
 const origin=await listen(provider),owner="account-a";
 const relay=await startTaskBudgetRelay({upstream:origin,apiKey:"PRIVATE-KEY",responses:true,
   diagnosticsObserver:({sessionId,path})=>store.begin({owner,sessionId,path,allowedModels:acl,phase:"build"})});
 try{
   assert.equal((await fetch(relay.baseURL+"/chat/completions",{method:"POST",body:"ignored"})).status,403);
   const request=(path,body)=>fetch(relay.baseURL+path,{method:"POST",headers:{Authorization:"Bearer "+relay.apiKey,"x-opencode-session-id":sid},body});
   const expected=JSON.stringify(input),rejected=await request("/chat/completions",expected);
   assert.equal(rejected.status,400);assert.equal(await rejected.text(),reply);
   const large=JSON.stringify({model,input:[{type:"message",role:"user",content:"X".repeat(1024*1024+777)}]});
   const streamed=await request("/responses",large);
   assert.equal(streamed.status,200);assert.equal(await streamed.text(),"data: first\n\ndata: [DONE]\n\n");
   assert.deepEqual(observed,[expected,large]);
   const report=await store.list({owner,sessionId:sid}),[responses,chat]=report.rows;
   assert.equal(report.retentionHours,24);
   assert.equal(responses.attempt,2);assert.equal(responses.transport,"responses");
   assert.equal(responses.shape.parsed,false);assert.equal(responses.shape.bytes,large.length);
   assert.equal(chat.attempt,1);assert.equal(chat.model,model);assert.equal(chat.phase,"build");assert.equal(chat.httpStatus,400);
   assert.equal(chat.failureCode,"provider_rejected");assert.equal(chat.failureType,"invalid_request_error");assert.equal(chat.failureParam,"reasoning_content");
   assert.equal(chat.shape.historyGuard,"off");
   assert.equal(chat.shape.imageInputParts,1);assert.equal(chat.shape.fileInputParts,1);
   assert.equal(chat.receipt,true);assert.equal(chat.requestId,null);assert.equal(chat.outcome,"response");
   assert.equal(chat.serverAt,Date.parse("2026-12-18T17:37:45Z"));
   assert.equal(chat.diagnosticId,"01234567-89ab-4cde-8f01-23456789abcd");assert.equal(chat.retryAfterSeconds,19);
   const support=await store.list({owner,sessionId:sid,support:true});
   assert.equal(support.focus.shape.requestStructure.protocol,"chat");
   assert.equal(chat.shape.requestStructure,undefined);
   assert.doesNotMatch(JSON.stringify(support.focus.shape.requestStructure),/PRIVATE|actual_tool/);
   assert.equal(support.focus.diagnosticId,chat.diagnosticId);assert.equal(support.focus.retryAfterSeconds,19);assert.equal(support.focus.requestId,null);
   assert.equal(chat.errorBodyBytes,Buffer.byteLength(reply));assert.ok(chat.headersMs>=0);
   assert.deepEqual([chat.shape.messages,chat.shape.assistantReasoningContent,chat.shape.toolCalls,chat.shape.toolResultBytes,chat.shape.reasoningEffort],[3,1,1,14,true]);
   assert.doesNotMatch(JSON.stringify(report),/PRIVATE|account-a|private-project-one|ses_Tested|[a-f0-9]{64}/);
   assert.equal((await store.list({owner:"account-b",sessionId:sid})).rows.length,0);
   assert.equal((await store.list({owner,sessionId:"ses_Other"})).rows.length,0);
   const reopened=new ProviderDiagnostics({directory:root,project:"private-project-one"});
   assert.equal((await reopened.list({owner,sessionId:sid})).rows.length,2);
   assert.equal((await new ProviderDiagnostics({directory:root,project:"private-project-two"}).list({owner})).rows.length,0);
   for(const name of await readdir(root))assert.doesNotMatch((await readFile(join(root,name))).toString("utf8"),/PRIVATE/);
 }finally{await relay.close();await close(provider);await cleanup(root);}
});
test("unknown provider details are not copied as diagnostic codes or parameters",()=>{
 assert.deepEqual(providerFailureShape('{"error":{"code":"SECRET","type":"https://domain.test","param":"token.value","message":"irrelevant"}}'),
  {failureCode:null,failureType:null,failureParam:null});
});


test("tool shape reports only structural counters with wrong and repeated IDs, dangling batches and empty thinking",()=>{
 const c=(id,arguments_)=>({id,type:"function",function:{name:"PRIVATE-TOOL",arguments:arguments_}});
 const a=(tool_calls,thought)=>({role:"assistant",tool_calls,...(thought===undefined?{}:{reasoning_content:thought})});
 const t=tool_call_id=>({role:"tool",tool_call_id,content:"PRIVATE-RESULT"});
 const body=JSON.stringify({model,messages:[
   a([c("PRIVATE-A","{}"),c("PRIVATE-B","{invalid")],"PRIVATE-REASON"),t("PRIVATE-A"),
   a([c("PRIVATE-B","{}"),c(undefined,"{}")],""),t("PRIVATE-B"),t("PRIVATE-X"),t("PRIVATE-X"),t(undefined),
   a([c("PRIVATE-Y","{}")]),
 ]});
 const {shape}=providerRequestShape(Buffer.byteLength(body),body);
 assert.equal(shape.toolBatches,3);
 assert.equal(shape.maxToolBatch,2);
 assert.equal(shape.latestToolBatch,1);
 assert.equal(shape.duplicateToolCallIds,1);
 assert.equal(shape.duplicateToolResultIds,1);
 assert.equal(shape.orphanToolResults,2);
 assert.equal(shape.missingToolCallIds,1);
 assert.equal(shape.missingToolResultIds,1);
 assert.equal(shape.unmatchedToolCalls,2);
 assert.equal(shape.interruptedToolBatches,1);
 assert.equal(shape.unparseableToolArguments,1);
 assert.equal(shape.toolAssistantMissingReasoning,1);
 assert.equal(shape.toolAssistantEmptyReasoning,1);
 assert.equal(shape.maxToolResultBytes,14);
 assert.doesNotMatch(JSON.stringify(shape),/PRIVATE|\{invalid/);
});

test("diagnostics distinguish tool schemas, argument shape and absent/null/empty assistant content",()=>{
 const tool=(name,strict,parameters={type:"object"})=>({type:"function",function:{name,strict,parameters}});
 const base={model,max_tokens:8192,tool_choice:"auto",stream:true,stream_options:{include_usage:true},
   tools:[tool("todowrite",true),tool("secret_custom_tool",false),tool("secret_custom_tool",false),tool("invalid name",false,[])],
   messages:[{role:"assistant",tool_calls:[{id:"secret-call",function:{name:"todowrite",arguments:"[]"}},
      {id:"secret-call-b",function:{name:"secret_tool_not_declared",arguments:"{}"}}],content:"",reasoning_content:"nonempty"},
      {role:"tool",tool_call_id:"secret-call",content:"sensitive secret-tool-output"},
      {role:"tool",tool_call_id:"secret-call-b",content:null}]};
 const shape=o=>{const b=JSON.stringify(o);return providerRequestShape(Buffer.byteLength(b),b).shape;};
 let a=shape(base);
 assert.equal(a.maxTokensValue,8192);assert.equal(a.toolChoiceValue,"auto");assert.equal(a.streamIncludesUsage,true);
 assert.equal(a.lastToolAssistantContent,"empty");assert.equal(a.lastToolResultContent,"null");assert.equal(a.latestReasoningBytes,8);
 assert.deepEqual(a.latestBuiltinTools,["todowrite"]);assert.equal(a.duplicateToolDefinitions,1);
 assert.equal(a.invalidToolDefinitionNames,1);assert.equal(a.invalidToolParameterSchemas,1);
 assert.equal(a.strictTrueTools,1);assert.equal(a.strictFalseTools,3);
 assert.equal(a.nonObjectToolArguments,1);assert.equal(a.undeclaredToolCalls,1);
 assert.equal(a.unmatchedToolCalls,0);assert.doesNotMatch(JSON.stringify(a),/secret|nonempty/);
 base.messages[0].content=null;assert.equal(shape(base).lastToolAssistantContent,"null");
 delete base.messages[0].content;assert.equal(shape(base).lastToolAssistantContent,"missing");
});

test("support export compares only the same conversation and emits no request content or account identifiers",{timeout:30000},async()=>{
 const root=await mkdtemp(join(tmpdir(),"paasta-diag-support-"));const owner="PRIVATE-ACCOUNT";
 const store=new ProviderDiagnostics({directory:root,project:"PRIVATE-PROJECT"});
 const safeID="2e13ec4e-ee22-424c-a68b-867fbfa42e02";
 async function row(sessionId,httpStatus,bytes,requestId){
   const log=store.begin({owner,sessionId,path:"/chat/completions",phase:"build",allowedModels:acl});
   log.request({model,shape:{parsed:true,bytes,tool: httpStatus===400?1:0,tag:"PRIVATE-PROMPT",latestBuiltinTools:["todowrite","PRIVATE-CUSTOM"]}});
   await log.finish({httpStatus,requestId,serverAt:Date.parse("2026-12-18T17:37:45Z"),outcome:"response",failureCode:httpStatus===400?"provider_rejected":null,body:"PRIVATE-TEXT",failureParam:"PRIVATE-PARAM"});
 }
 try{
   await row("ses_Matching",200,90883,safeID);
   await row("ses_CrossChat",200,10000,"PRIVATE-ID");
   await row("ses_Matching",400,93062,"PRIVATE-ID");
   const q=await store.list({owner,support:true,appVersion:"0.2.0-beta.26",enginePin:"1.19.0"});
   assert.equal(q.schema,"paastacode.provider-support.v1");
   assert.equal(q.appVersion,"0.2.0-beta.26");assert.equal(q.enginePin,"1.19.0");assert.equal(q.scope,"project");
   assert.equal(q.focus.httpStatus,400);assert.equal(q.focus.requestId,null);
   assert.equal(q.previousSuccessful.requestId,safeID);
   assert.equal(q.previousSuccessful.shape.bytes,90883);
   assert.equal(q.focus.providerResponseUtc,"2026-12-18T17:37:45.000Z");
   assert.deepEqual(q.delta.bytes,{before:90883,after:93062});
   assert.deepEqual(q.focus.shape.latestBuiltinTools,["todowrite"]);
   assert.doesNotMatch(JSON.stringify(q),/PRIVATE|ses_Matching|ses_CrossChat|[a-f0-9]{64}/);
   assert.equal((await store.list({owner:"foreign",support:true})).focus,null);
   assert.equal((await store.list({owner,sessionId:"ses_CrossChat",support:true})).previousSuccessful,null);
   assert.deepEqual(providerResponseMetadata(new Headers({"x-paasta-request-id":"PRIVATE-TOKEN","x-paasta-diagnostic-id":"PRIVATE-DIAGNOSTIC","retry-after":"PRIVATE-RETRY",date:"Fri, 18 Dec 2026 17:37:45 GMT"})),
     {requestId:null,serverAt:Date.parse("2026-12-18T17:37:45Z")});
 }finally{await cleanup(root);}
});

test("documented duplicate response is non-retryable to the engine but preserves upstream evidence",async()=>{
 const events=[],upstream=[];
 const provider=createServer(async(req,res)=>{
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const payload=Buffer.concat(chunks).toString();upstream.push(payload);
   res.writeHead(409,{"Content-Type":"application/json"}).end(JSON.stringify({error:{code:payload==="{}"?"idempotency_conflict":"unrelated_conflict"}}));
 });
 const origin=await listen(provider);
 const relay=await startTaskBudgetRelay({upstream:origin,apiKey:"fixture",
   diagnosticsObserver:()=>({finish:data=>events.push(data)})});
 try{
   const call=body=>fetch(relay.baseURL+"/chat/completions",{method:"POST",headers:{Authorization:"Bearer "+relay.apiKey,"x-opencode-session-id":sid},body});
   const duplicate=await call("{}"),ordinary=await call('{"model":"fixture"}');
   assert.equal(duplicate.status,400);assert.equal((await duplicate.json()).error.code,"idempotency_conflict");
   assert.equal(ordinary.status,409);assert.equal((await ordinary.json()).error.code,"unrelated_conflict");
   assert.deepEqual(upstream,["{}",'{"model":"fixture"}']);
   assert(events.some(row=>row.httpStatus===409&&row.failureCode==="idempotency_conflict"));
 }finally{await relay.close();await close(provider);}
});


test("shape-only Chat export distinguishes absence, null, empty string and bounded typed parts without carrying example payload",()=>{
 const doc={model:"PRIVATE_MODEL",temperature:0.81198,stream:false,PRIVATE_CUSTOM_FIELD:"PRIVATE_CUSTOM_VALUE",
  previous_response_id:"PRIVATE_RECEIPT",messages:[
   {role:"assistant"},
   {role:"assistant",content:null,reasoning_content:""},
   {role:"assistant",content:"",reasoning_content:null},
   {role:"user",content:"PRIVATE_PROMPT"},
   {role:"user",content:[{type:"text",text:"PRIVATE_TEXT"},{type:"image_url",image_url:{url:"PRIVATE_PATH"}},{type:"PRIVATE_PART"}]},
   {role:"tool",tool_call_id:"PRIVATE_CALL_ID",content:[]},
   {role:"assistant",tool_calls:[{type:"function",function:{name:"PRIVATE_TOOL",arguments:"PRIVATE_ARGS"}},{type:"PRIVATE_KIND"}]}
 ],tools:[{type:"function",function:{name:"PRIVATE_FUNCTION",parameters:{properties:{PRIVATE_FIELD:{type:"string"}}}}},{type:"PRIVATE_TOOL_TYPE"}]};
 const raw=JSON.stringify(doc),structure=providerRequestShape(Buffer.byteLength(raw),raw).shape.requestStructure;
 assert.deepEqual(structure.rootFields,["model","messages","tools","stream","temperature","previous_response_id"]);
 assert.deepEqual(structure.sequence.rows.map(row=>row.content.kind),["missing","null","empty","text","parts","parts","missing"]);
 assert.deepEqual(structure.sequence.rows[4].content,{kind:"parts",total:3,partTypes:["text","image_url","other"]});
 assert.deepEqual(structure.sequence.rows[5].content,{kind:"parts",total:0,partTypes:[]});
 assert.deepEqual(structure.sequence.rows[6].toolCalls,{kind:"parts",total:2,types:["function","other"]});
 assert.deepEqual(structure.tools.types,["function","other"]);
 for(const format of ["json","txt"]){
   const serialized=serializeProviderStructure(structure,{format});
   assert.doesNotMatch(serialized,/PRIVATE|0\.81198/);
   assert.match(serialized,/reasoning_content|reasoningContentKind/);
 }
 assert.equal(serializeProviderStructure(structure,{format:"html"}),null);
 assert.equal(serializeProviderStructure({schema:"attacker"}),null);
});

test("shape-only Responses export bounds head/tail and omits all unknown fields, tags and nested values",()=>{
 const input=Array.from({length:132},()=>({type:"message",role:"user",content:"PRIVATE"}));
 input[130]={type:"function_call",name:"PRIVATE_TOOL",arguments:"PRIVATE_ARGUMENTS",call_id:"PRIVATE_ID"};
 input[131]={type:"function_call_output",call_id:"PRIVATE_ID",output:Array.from({length:30},()=>({type:"input_text",text:"PRIVATE_RESULT"}))};
 const doc={model:"fixture",input,tools:Array.from({length:40},()=>({type:"mcp",server_url:"PRIVATE_URL",headers:{Authorization:"PRIVATE_TOKEN"}}))};
 const raw=JSON.stringify(doc),structure=providerRequestShape(Buffer.byteLength(raw),raw).shape.requestStructure;
 assert.equal(structure.protocol,"responses");assert.equal(structure.sequence.total,132);
 assert.equal(structure.sequence.rows.length,64);assert.equal(structure.sequence.rows[7].index,7);
 assert.equal(structure.sequence.rows[8].index,76);assert.equal(structure.sequence.rows.at(-1).index,131);
 assert.equal(structure.sequence.rows.at(-2).itemType,"function_call");
 assert.equal(structure.sequence.rows.at(-1).itemType,"function_call_output");
 assert.equal(structure.sequence.rows.at(-1).content.partTypes.length,16);
 assert.equal(structure.sequence.rows.at(-1).content.total,30);
 assert.equal(structure.tools.total,40);assert.equal(structure.tools.types.length,32);
 const hostile=structuredClone(structure);
 hostile.rootFields.push("PRIVATE_KEY");hostile.sequence.rows[0].role="PRIVATE_ROLE";
 hostile.tools.types[0]="PRIVATE_TYPE";hostile.sequence.rows[0].content.extra="PRIVATE_EXTRA";
 assert.doesNotMatch(serializeProviderStructure(hostile),/PRIVATE|Authorization|server_url/i);
 const stringInput='{"input":"PRIVATE-STRING","instructions":"PRIVATE-INSTRUCTIONS"}';
 const parsed=providerRequestShape(Buffer.byteLength(stringInput),stringInput).shape.requestStructure;
 assert.equal(parsed.sequence.kind,"text");assert.deepEqual(parsed.sequence.rows,[]);
 assert.doesNotMatch(serializeProviderStructure(parsed),/PRIVATE/);
});
