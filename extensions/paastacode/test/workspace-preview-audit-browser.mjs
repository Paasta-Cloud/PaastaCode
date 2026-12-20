import assert from "node:assert/strict";
import {createServer} from "node:http";
import {EventEmitter} from "node:events";
import {chromium} from "playwright";
import inspect from "../desktop/workspace-browser-inspect.cjs";
import shape from "../src/preview-audit-shape.cjs";
import {normalizePreviewCheckResult} from "../src/preview-check-result.mjs";
const html='<!doctype html><meta charset="utf-8"><title>PRIVATE-TITLE</title><style>'+
'html,body{margin:0} .corner{position:fixed;width:22px;height:20px} .left{left:-9px;top:10px} .right{right:-9px;top:40px}'+
'.top{top:-9px;left:40px} .bottom{bottom:-9px;left:90px} .box{width:80px;height:32px;display:inline-block}'+
'.inner{width:160px;height:55px} img{width:20px;height:20px} #empty{width:40px;height:20px} h1,h3{margin:0}</style>'+
'<main><nav><a href="#x">PRIVATE-LINK</a><a href="#y" style="display:inline-block;width:10px;height:10px"></a></nav>'+
'<h1>PRIVATE-HEADING</h1><h3 id="empty"></h3><section>'+
'<i class="corner left"></i><i class="corner right"></i><i class="corner top"></i><i class="corner bottom"></i>'+
'<div class="box" style="overflow:auto"><div class="inner"></div></div>'+
'<div class="box" style="overflow:hidden"><div class="inner"></div></div></section>'+
'<form><button>PRIVATE-BUTTON</button><button type="button" style="height:16px;width:16px"></button>'+
'<input value="PRIVATE-RAW"><label>PRIVATE-LABEL<input value="PRIVATE-RAW"></label><select aria-label="PRIVATE-SELECT"><option>1</option></select>'+
'<textarea aria-label="PRIVATE-TEXTAREA"></textarea></form>'+
'<img src="/broken"><img src="/pending"><img alt="" src="/broken">'+
'<div hidden><button>hidden ignored</button></div><div style="height:180vh;width:550px"></div>'+
'<div hidden>'+("<p></p>".repeat(610))+'</div></main>';
let pending;
const server=createServer((req,res)=>{
 if(req.url==="/pending"){pending=res;return;}
 if(req.url==="/broken"){res.writeHead(404).end();return;}
 res.writeHead(200,{"content-type":"text/html"}).end(html);
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
 const page=await browser.newPage({viewport:{width:390,height:540}});
 await page.goto("http://127.0.0.1:"+server.address().port+"/",{waitUntil:"domcontentloaded"});
 await page.waitForFunction(()=>[...document.images].filter(el=>el.getAttribute("src")==="/broken").every(el=>el.complete));
 const contents=new EventEmitter();
 let captures=0;
 contents.executeJavaScriptInIsolatedWorld=(world,[{code}])=>{assert.equal(world,1002);return page.evaluate(code);};
 contents.capturePage=()=>{captures++;throw Error("unexpected capture");};
 const result=await inspect.inspectWorkspacePage(contents,"preview-check",()=>true);
 assert.equal(result.code,"preview-check-ok");
 assert.equal(captures,0);
 assert.deepEqual(result.viewport,{width:390,height:540});
 assert(result.horizontalOverflowPx>0);
 assert.equal(result.titled,true);
 assert.deepEqual(Object.keys(result.audit),shape.countKeys);
 const exact={leftClippedElements:1,topClippedElements:1,fixedOrStickyElements:4,
  horizontalScrollContainers:1,verticalScrollContainers:1,horizontalClipContainers:1,verticalClipContainers:1,
  visibleLinks:2,visibleButtons:2,visibleInputs:2,visibleSelects:1,visibleTextareas:1,
  untitledLinks:1,untitledButtons:1,unlabelledFields:1,untitledImages:2,visibleHeadings:2,visibleMainLandmarks:1,
  visibleNavigationLandmarks:1,visibleForms:1,emptyHeadings:1,headingLevelSkips:1,brokenImages:2,
  pendingImages:1,missingDocumentLanguage:1,sampleLimitReached:1};
 const ranges={verticalOverflowPx:1,rightClippedElements:1,bottomClippedElements:1,smallTargets:1};
 for(const [key,value] of Object.entries(exact))assert.equal(result.audit[key],value,key);
 for(const [key,min] of Object.entries(ranges))assert(result.audit[key]>=min,key);
 assert.equal(Object.keys(exact).length+Object.keys(ranges).length,30);
 assert.deepEqual(normalizePreviewCheckResult(result).audit,result.audit);
 assert.equal(normalizePreviewCheckResult({...result,audit:{...result.audit,unknown:"PRIVATE"}}).audit,undefined);
 assert.equal(normalizePreviewCheckResult({...result,audit:{...result.audit,smallTargets:-1}}).audit,undefined);
 assert.doesNotMatch(JSON.stringify(normalizePreviewCheckResult(result)),/PRIVATE|http|<main|PRIVATE-RAW/);
 await page.evaluate(()=>{const input=document.createElement("input");input.type="password";input.hidden=true;document.body.append(input);});
 assert.deepEqual(await inspect.inspectWorkspacePage(contents,"preview-check",()=>true),{code:"preview-check-denied"});
 assert.deepEqual(await inspect.inspectWorkspacePage(contents,"preview-check",()=>false),{code:"preview-check-cancelled"});
 console.log("Chromium structural preview: 30 concrete deterministic metric assertions, strict privacy and scope, no screenshots.");
}finally{await browser.close();pending?.end();server.closeAllConnections();await new Promise(r=>server.close(r));}