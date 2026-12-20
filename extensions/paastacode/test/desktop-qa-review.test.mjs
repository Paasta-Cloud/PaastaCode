import test from "node:test";
import assert from "node:assert/strict";
import {confirmWorkspaceQa,forgetWorkspaceQa} from "../desktop/qa-review.cjs";
function fixture({url="http://127.0.0.1:8083/preview?never-show-raw-query",response=1,expired=false,change="",ready=true,target=""}={}){
 const timeline=[],controller=new AbortController();
 const snapshot={tab:"fixture",url,origin:new URL(url).origin,revision:7,selectionRevision:2};
 let current=true;
 const invoke=()=>confirmWorkspaceQa({window:{isMinimized:()=>false,isVisible:()=>true,focus:()=>timeline.push("focus"),webContents:{send:event=>timeline.push(event)}},
  workspace:"D:/fixture",target,preflight:async()=>timeline.push("preflight"),
  workspaceBrowser:{action:()=>({url:target?"":url}),current:()=>target?"":url,identity:()=>target?null:"fixture",
   openQaPreview:exact=>{assert.equal(exact,target);timeline.push("navigate");return "fixture";},
   async waitForReveal(tab,opts){assert.equal(tab,"fixture");assert.equal(opts.reviewPage,url);timeline.push("reveal");return ready;},
   reviewSnapshot:()=>snapshot,reviewCurrent:asked=>asked===snapshot&&current,
   async agent(op,target,expected,id,asked){timeline.push("capture");assert.deepEqual([op,target,expected,id,asked],["screenshot","",url,"fixture",snapshot]);if(change==="during-capture")current=false;return {image:"synthetic"};}
  },quote:{model:"fixture/vision",referenceCreditsPerMillion:42},signal:controller.signal,
  confirm:async(_window,options)=>{
   timeline.push("prompt");assert.equal(options.kind,"qa-review");
   assert.match(options.detail,/127\.0\.0\.1:8083|localhost/);
   assert.match(options.detail,/fixture\/vision/);assert.match(options.detail,/42/);assert.doesNotMatch(options.detail,/never-show-raw-query/);
   if(change==="during-prompt")current=false;
   if(change==="abort")controller.abort();
   return {response,expired};
  },
  authorize:async()=>{timeline.push("authorize");if(change==="during-approval")current=false;}
 });
 return {invoke,timeline};
}
test("consent sees the revealed local preview and is followed by one scoped capture only",async()=>{
 const x=fixture();assert.deepEqual(await x.invoke(),{image:"synthetic"});
 assert.deepEqual(x.timeline,["preflight","focus","agent:browser","reveal","preflight","prompt","reveal","authorize","capture"]);
});
test("exact explicit preview navigates from a blank browser; approval still precedes capture",async()=>{
 const url="http://127.0.0.1:8083/safe";
 const x=fixture({url,target:url,response:0});
 assert.equal((await x.invoke()).code,"qa-vision-denied");
 assert.deepEqual(x.timeline,["preflight","navigate","focus","agent:browser","reveal","preflight","prompt"]);
});
test("no preview, unready preview, decline, time limit and page races cannot share image",async()=>{
 for(const [opts,code,beforePrompt] of [
  [{url:"https://example.test:8083/"}, "qa-vision-preview-required",true],
  [{ready:false},"qa-vision-no-preview",true],
  [{response:0},"qa-vision-denied",false],
  [{expired:true},"qa-vision-expired",false],
  [{change:"abort"},"qa-vision-cancelled",false],
  [{change:"during-prompt"},"qa-vision-cancelled",false],
  [{change:"during-approval"},"qa-vision-cancelled",false],
  [{change:"during-capture"},"qa-vision-cancelled",false],
 ]){
  const x=fixture(opts),result=await x.invoke();assert.equal(result.code,code);assert.equal(result.image,undefined);
  assert.equal(x.timeline.includes("prompt"),!beforePrompt);
  assert.equal(x.timeline.includes("capture"),opts.change==="during-capture");
 }
});

test("pending approval and denial never capture or change the scoped fixture page",async()=>{
 const timeline=[],page={url:"http://127.0.0.1:8083/preview",title:"Fixture",counter:0};
 const before={...page};
 const scope={tab:"fixture",url:page.url,origin:new URL(page.url).origin,revision:7,selectionRevision:2};
 let settle,notify;
 const consent=new Promise(resolve=>settle=resolve),shown=new Promise(resolve=>notify=resolve);
 const request=confirmWorkspaceQa({
   window:{isMinimized:()=>false,isVisible:()=>true,focus:()=>timeline.push("focus"),webContents:{send:event=>timeline.push(event)}},
   workspace:"D:/fixture",preflight:async()=>timeline.push("preflight"),
   workspaceBrowser:{action:()=>({url:page.url}),current:()=>page.url,identity:()=>scope.tab,waitForReveal:async()=>true,
     reviewSnapshot:()=>scope,reviewCurrent:asked=>asked===scope,
     async agent(){timeline.push("capture");return {image:"synthetic"};}
   },
   quote:{model:"fixture/vision",referenceCreditsPerMillion:42},signal:new AbortController().signal,
   confirm:()=>{timeline.push("prompt");notify();return consent;},
   authorize:async()=>timeline.push("authorize")
 });
 await Promise.race([shown,request.then(result=>{throw Error("Did not reach consent: "+result.code);})]);
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(timeline,["preflight","focus","agent:browser","preflight","prompt"]);
 assert.deepEqual(page,before);
 settle({response:0});
 const result=await request;assert.equal(result.code,"qa-vision-denied");assert.equal(result.image,undefined);
 assert.deepEqual(timeline,["preflight","focus","agent:browser","preflight","prompt"]);
 assert.deepEqual(page,before);
});

test("temporary consent only reuses exact managed page, chat, rate and scoped reviewer; menu revoke restores prompt",async()=>{
 const url="http://127.0.0.1:8083/__paasta_preview/"+"a".repeat(32)+"/";
 const window={isMinimized:()=>false,isVisible:()=>true,focus(){},webContents:{send(){}}};
 let revision=7,selectionRevision=3,checks=0,captures=0,prompts=0,answer=2,revokeOnCapture=false;
 const quote={model:"fixture/vision",referenceCreditsPerMillion:42,staticPreview:true,rememberScope:"preview_fixture_token"};
 const invoke=(override={})=>confirmWorkspaceQa({window,workspace:"D:/fixture",
   workspaceBrowser:{action:()=>({url}),current:()=>url,identity:()=>"tab1",openQaPreview:()=>"tab1",
     waitForReveal:async()=>true,reviewSnapshot:()=>({tab:"tab1",url,origin:new URL(url).origin,revision,selectionRevision}),
     reviewCurrent:old=>old.revision===revision&&old.selectionRevision===selectionRevision,
     async agent(){captures++;if(revokeOnCapture)forgetWorkspaceQa(window);return {image:"synthetic"};}
   },target:url,quote:{...quote,...override},signal:new AbortController().signal,
   confirm:async(_w,opts)=>{prompts++;assert.equal(opts.buttons.length,override.staticPreview===false?2:3);return {response:answer};},
   authorize:async()=>checks++});
 assert.deepEqual(await invoke(),{image:"synthetic"});
 assert.deepEqual(await invoke(),{image:"synthetic"});assert.deepEqual([prompts,captures,checks],[1,2,2]);
 assert.equal(forgetWorkspaceQa(window),true);
 answer=0;assert.equal((await invoke()).code,"qa-vision-denied");assert.deepEqual([prompts,captures,checks],[2,2,2]);
 answer=2;await invoke();answer=0;
 assert.equal((await invoke({referenceCreditsPerMillion:43})).code,"qa-vision-denied");
 answer=2;await invoke();answer=0;revision++;
 assert.equal((await invoke()).code,"qa-vision-denied");
 answer=2;await invoke();answer=0;selectionRevision++;
 assert.equal((await invoke()).code,"qa-vision-denied");
 answer=2;await invoke();answer=0;
 assert.equal((await invoke({rememberScope:"different_chat_token"})).code,"qa-vision-denied");
 answer=2;assert.equal((await invoke({staticPreview:false})).code,"qa-vision-denied");
 await invoke();revokeOnCapture=true;
 assert.equal((await invoke()).code,"qa-vision-cancelled");
});
