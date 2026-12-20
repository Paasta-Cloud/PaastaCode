import test from 'node:test';
import assert from 'node:assert/strict';
import {recoverLocalPreview,fetchModelCatalogue,wantsProjectPreviewQa} from '../src/qa-recovery.mjs';
import {normalizePreviewCheckResult} from '../src/preview-check-result.mjs';
const no={code:"preview-check-no-preview"}, busy={code:"preview-check-busy"}, ok={code:"preview-check-ok",viewport:{width:300,height:500},horizontalOverflowPx:0,visibleElements:4,visibleControls:1,titled:true};
const pause=async()=>{};
test('natural Persian cover failure selects preview QA',()=>{
  assert.equal(wantsProjectPreviewQa('روی کاور ساز که میزنم صفحه سیاه میاد درستش کن'),true);
  assert.equal(wantsProjectPreviewQa('یک کاور جدید بکش'),false);
});
test('existing preview wins without opening a new tab',async()=>{
  const result=await recoverLocalPreview({check:async()=>ok,prepare:()=>assert.fail(),current:()=>true,pause});
  assert.deepEqual(normalizePreviewCheckResult(result),{...ok,attempts:1});
});
test('rechecks then opens the one approved static fallback and observes it',async()=>{
  const steps=[];
  const result=await recoverLocalPreview({check:async()=>{steps.push("check");return steps.includes("prepare")?ok:no;},prepare:async()=>{steps.push("prepare");},current:()=>true,pause});
  assert.equal(result.attempts,3);
  assert.deepEqual(steps,["check","check","prepare","check"]);
});
test('transient preview exhaustion stops at 5, with one fallback at most',async()=>{
  let checks=0,prepares=0;
  const result=await recoverLocalPreview({check:async()=>{checks++;return checks<3?no:busy;},prepare:async()=>{prepares++;},current:()=>true,pause});
  assert.deepEqual(result,{...busy,attempts:5});
  assert.equal(prepares,1);assert.equal(checks,5);
});
test('denial and cancellation are terminal',async()=>{
  let calls=0;
  const result=await recoverLocalPreview({check:async()=>{calls++;return {code:"preview-check-denied"};},prepare:()=>assert.fail(),current:()=>true,pause});
  assert.deepEqual(result,{code:"preview-check-denied",attempts:1});assert.equal(calls,1);
  const a=new AbortController();
  assert.deepEqual(await recoverLocalPreview({check:async()=>busy,current:()=>true,signal:a.signal,pause:async()=>a.abort()}),{code:"preview-check-cancelled"});
});
test('catalogue retries five reads maximum; no auth retry or fee-bearing request',async()=>{
  let tries=0;
  const get=(status)=>fetchModelCatalogue("https://example.test/models",{key:"synthetic",current:()=>true,pause,fetcher:async(url,params)=>{tries++;assert.match(url,/\/models$/);assert.equal(params.method,undefined);assert.equal(params.redirect,"error");return status(tries);}});
  const body=await get(n=>n<5?new Response(null,{status:503}):Response.json({data:[]}));
  assert.deepEqual(body,{data:[]});assert.equal(tries,5);
  tries=0;assert.equal(await get(()=>new Response(null,{status:429,headers:{"retry-after":"30"}})),null);assert.equal(tries,1);
  tries=0;assert.equal(await get(()=>new Response(null,{status:401})),null);assert.equal(tries,1);
});
