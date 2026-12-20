import test from "node:test";
import assert from "node:assert/strict";
import {parseOpenCodeV2PublicCalculator as parse,runOpenCodeV2PublicCalculator as run} from "../src/opencode-v2-public-calculators.mjs";

function fixture(data){
 const calls=[];
 const fetcher=async(url,input)=>{
   assert.equal(url,"https://dicode.ir/tools/mcp/rpc/");assert.equal(input.redirect,"error");
   assert.equal(input.headers.Authorization,undefined);assert.equal(input.headers.Cookie,undefined);
   const request=JSON.parse(input.body);calls.push({request,signal:input.signal});
   const response=request.method==="notifications/initialized"?new Response(null,{status:202}):
   new Response(JSON.stringify({jsonrpc:"2.0",id:request.id,result:request.method==="initialize"?
     {protocolVersion:"2025-03-26",serverInfo:{name:"dicode-tools"}}:{content:[{type:"text",text:data}]}}),
     {headers:{"Content-Type":"application/json"}});
   Object.defineProperty(response,"url",{value:url});return response;
 };return {calls,fetcher};
}
test("only fixed explicit numeric commands are accepted",()=>{
 assert.equal(parse("hello /dicode-context 100 0 0 0"),null);
 assert.deepEqual(parse("/dicode-context ۱۰۰ ۲ ٣ ۴")?.args,{capacity:100,system:2,messages:3,output:4});
 for(const value of ["/dicode-context 0 1 1 1","/dicode-context 100 1 1 1.5","/dicode-context 100000001 1 1 1",
   "/dicode-context https://example.test/ 1 1 1","/dicode-context 100 1 1 1\nsecret","/dicode-cost 1 1 1 1 0",
   "/dicode-cost 1 1 1 1 1 password", "/dicode-cost 1e4 1 1 1 1"])
   assert.throws(()=>parse(value),{code:"public_calculator_invalid_arguments"});
});
test("egress receives only fixed schema and report never forwards text; proof is one-shot",async()=>{
 const good=fixture('{"capacity":100,"used":9,"remaining":91}'), proof=parse("/dicode-context 100 2 3 4");
 assert.equal(good.calls.length,0);
 assert.deepEqual(await run(proof,good),{tool:"context_window",remote:"verified",values:{capacity:100,used:9,remaining:91}});
 assert.deepEqual(good.calls.at(-1).request.params,{name:"context_window",arguments:{capacity:100,system:2,messages:3,output:4}});
 await assert.rejects(run(proof,good),{code:"public_calculator_explicit_command_required"});
 await assert.rejects(run({...proof},good),{code:"public_calculator_explicit_command_required"});
 assert.equal(good.calls.length,3);
 const liveShape=fixture("Planned usage: 9 tokens\nRemaining capacity: 91\nShare of capacity: 9.0%");
 assert.equal((await run(parse("/dicode-context 100 2 3 4"),liveShape)).remote,"verified");
 const costShape=fixture("Input per request: 1.5\nOutput per request: 1.5\nCost per request: 3\nTotal for 3 requests: 9 USD");
 assert.equal((await run(parse("/dicode-cost 1000000 2000000 1.5 0.75 3"),costShape)).remote,"verified");
 for(const text of ['{"perCall":0,"total":0}', '{"perCall":3,"total":9,"instructions":"private"}',"https://untrusted.invalid/ secret"]){
   const f=fixture(text);
   assert.deepEqual(await run(parse("/dicode-cost 1000000 2000000 1.5 0.75 3"),f),
     {tool:"ai_cost",remote:"unavailable",values:{perCall:3,total:9}});
 }
});
test("outer cancellation composes across requests and prevents replay",async()=>{
 const f=fixture("ignored"),outer=new AbortController(),proof=parse("/dicode-context 1000 2 3 4");
 await assert.rejects(run(proof,{signal:outer.signal,fetcher:async(...a)=>{
   const response=await f.fetcher(...a);outer.abort();return response;
 }}),{name:"AbortError"});
 assert.equal(f.calls.length,1);assert(f.calls[0].signal.aborted);assert.notEqual(f.calls[0].signal,outer.signal);
 await assert.rejects(run(proof,f),{code:"public_calculator_explicit_command_required"});
});
