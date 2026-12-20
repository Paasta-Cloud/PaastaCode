import test from "node:test";
import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {runInNewContext} from "node:vm";
import {checkOpenPreview} from "../desktop/agent-control.cjs";
import {inspectWorkspacePage} from "../desktop/workspace-browser-inspect.cjs";

test("the isolated structural check shares only bounded metrics and never takes a screenshot",async()=>{
 const contents=new EventEmitter();
 const metrics={code:"preview-check-ok",viewport:{width:420,height:680},horizontalOverflowPx:80,visibleElements:2,visibleControls:1,titled:true};
 const visible={width:10,height:10,left:1,top:2,right:11,bottom:12};
 const node=(type,box=visible)=>({tabIndex:type==="button"?0:-1,getBoundingClientRect:()=>box,
   localName:type==="button"?"button":"div",getAttribute:()=>null,querySelector:()=>null,
   matches:(selector)=>type==="button"&&selector.includes("button"),closest:()=>false});
 const nodes=[node("heading"),node("button"),node("hidden",{...visible,width:0})];
 let checked=0;contents.capturePage=()=>assert.fail("no screenshot");
 contents.executeJavaScriptInIsolatedWorld=(world,[{code}])=>{
   assert.equal(world,1002);let i=0;
   return runInNewContext(code,{document:{
      title:"PRIVATE FIXTURE TEXT",body:{scrollHeight:680},documentElement:{lang:"en",scrollHeight:680,clientHeight:680,scrollWidth:500,clientWidth:420},
      querySelector:selector=>selector==="head > title"?{hasChildNodes:()=>true}:null,
      createTreeWalker:()=>({nextNode:()=>nodes[i++]})},NodeFilter:{SHOW_ELEMENT:1},innerWidth:420,innerHeight:680,
      getComputedStyle:()=>({visibility:"visible",opacity:"1"})});
 };
 const snapshot={tab:"fixture",url:"http://127.0.0.1:8082/fixture",origin:"http://127.0.0.1:8082",revision:1};
 const result=await checkOpenPreview({stopped:()=>false,authorize:()=>{checked++;},
   workspaceBrowser:{action:()=>({}),reviewSnapshot:()=>snapshot,reviewCurrent:()=>true,
     previewCheck:async()=>({...await inspectWorkspacePage(contents,"preview-check",()=>true),private:"DO NOT RETURN"})}});
 assert.equal(checked,2);const {audit,...base}=result;assert.deepEqual(base,metrics);
 assert.equal(Object.keys(audit).length,30);assert.equal(audit.smallTargets,1);assert.equal(audit.untitledButtons,1);
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE|DO NOT RETURN/);
 assert.equal(contents.listenerCount("did-start-navigation"),0);
});
test("scope loss, denial and external tabs never return page data",async()=>{
 const base={tab:"fixture",url:"http://127.0.0.1:8082/fixture",origin:"http://127.0.0.1:8082"};
 function fixture(snapshot=base){
   let current=true,checks=0,reads=0;
   return {inspect:checkOpenPreview,stats:()=>[checks,reads],opts:{stopped:()=>false,authorize:()=>{checks++;},
    workspaceBrowser:{action:()=>({}),reviewSnapshot:()=>snapshot,reviewCurrent:()=>current,
      previewCheck:()=>{reads++;current=false;return {code:"preview-check-ok",secret:"NEVER RETURN"};}}}};
 }
 const stale=fixture();
 assert.deepEqual(await stale.inspect(stale.opts),{code:"preview-check-cancelled"});assert.deepEqual(stale.stats(),[1,1]);
 const denied=fixture();
 assert.deepEqual(await denied.inspect({...denied.opts,authorize:()=>Promise.reject(Error("denied"))}),{code:"preview-check-denied"});
 assert.deepEqual(denied.stats(),[0,0]);
 const external=fixture({tab:"foreign",url:"https://example.test:7443",origin:"https://example.test:7443"});
 assert.deepEqual(await external.inspect(external.opts),{code:"preview-check-no-preview"});assert.deepEqual(external.stats(),[0,0]);
});
