import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/farsify-tool-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const workspace=resolve(".artifacts/farsify-tool-workspace-"+process.pid);
await mkdir(workspace,{recursive:true});
const id="ses_tools",session={id,title:"Tool cards fixture",directory:workspace};
const longValue="fixture-line-value";
const lines=Array.from({length:190},(_,i)=>"const sample"+i+" = '"+longValue.repeat(6)+"';");
const source=lines.join("\n");
const tool=(id,name,state)=>({id,type:"tool",tool:name,state});
const cards={info:{id:"msg_tool_types",role:"assistant"},parts:[
 tool("f-c","read",{status:"completed",output:"fixture",metadata:{display:{type:"file",path:"src/fixture.ts",text:source,lineStart:1,lineEnd:190,totalLines:190}}}),
 tool("search","websearch",{status:"completed",input:{query:"جستجوی نمونه"},output:"نتیجهٔ تست <img src=x onerror=alert(1)>"}),
 tool("cmd","bash",{status:"error",input:{command:"npm run fixture"},error:"fixture error"}),
 tool("browser","browser_browser_snapshot",{status:"completed",output:"snapshot fixture"}),
 tool("question","question",{status:"completed",output:"question fixture"}),
 tool("skill","skill",{status:"completed",output:"skill fixture"}),
 tool("other","random_fixture",{status:"pending",input:{description:"عملیات نمونه",secret:"RAW_TEST_ARG"}}),
 {id:"note",type:"reasoning",text:"یادداشت بررسی نمونه"}
]};
const group={info:{id:"msg_tool_group",role:"assistant"},parts:[
 tool("gp-a","read",{status:"completed",output:"گام ۱"}),
 tool("gp-b","glob",{status:"completed",output:"گام ۲"}),
 tool("gp-c","write",{status:"completed",output:"گام ۳"})
]};
const directoryEntries=["src/","index.ts","سلام.md","long-"+"x".repeat(220)+".txt",...Array.from({length:177},(_,i)=>"fixture-"+i+".json")];
const directory={info:{id:"msg_fixture_directory",role:"assistant"},parts:[tool("dir","read",{status:"completed",output:"fixture snapshot",input:{filePath:"C:/workspace/demo"},metadata:{display:{type:"directory",path:"C:/workspace/demo",entries:directoryEntries,totalEntries:350,truncated:true}}})]};
const message={info:{id:"msg_fixture_user",role:"user"},parts:[{id:"prt_user",type:"text",text:"Fixture message"}]};
const code={info:{id:"msg_fixture_code",role:"assistant"},parts:[{id:"prt_example",type:"text",text:"Here is the example:\n\n```js\nconst answer = 42;\n```"}]};
const narrative={info:{id:"msg_timeline",role:"assistant"},parts:[
 {id:"tl-p1",type:"text",text:"First narrative paragraph."},
 tool("tl-command","bash",{status:"completed",output:"fixture command",input:{command:"node --version"}}),
 tool("tl-web","websearch",{status:"completed",output:"fixture search",input:{query:"fixture query"}}),
 {id:"tl-p2",type:"text",text:"Second narrative paragraph."},
 tool("tl-read","read",{status:"completed",output:"fixture"}),
 tool("tl-skill","skill",{status:"completed",output:"fixture"}),
 {id:"tl-p3",type:"text",text:"Final narrative paragraph."}
]};
const rawDiff="--- a/src/file.ts\n+++ b/src/file.ts\n@@ -13,2 +13,2 @@\n const stay = 1;\n-const before = 2;\n+const after = 3;\n";
const diffs={info:{id:"msg_fixture_diff",role:"assistant"},parts:[
 tool("valid-diff","edit",{status:"completed",input:{filePath:"src/file.ts"},metadata:{diff:rawDiff}}),
 tool("incomplete-diff","edit",{status:"completed",input:{filePath:"src/file.ts"},metadata:{diff:rawDiff.replace("-13,2","-13,5")}}),
]};
const live={info:{id:"msg_fixture_running",role:"assistant"},parts:[tool("cmd-live","bash",{status:"running",input:{command:"node --version"},metadata:{output:"starting"},time:{start:Date.now()}})]};
const qa={info:{id:"msg_fixture_qa",role:"assistant"},parts:[
 {id:"qa-raw",type:"reasoning",text:"QA_RAW_REASONING_HIDE"},
 {...tool("qa-result","paasta_scope_qa_visual_review",{status:"completed",output:"QA_PRIVATE_RAW",metadata:{qaVision:{code:"qa-vision-ok",observations:[{kind:"clipping",region:"top_left",severity:"minor"}]}}}),projectionOnly:true},
 {...tool("qa-unavailable","paasta_scope_qa_visual_review",{status:"unverified",output:"QA_PRIVATE_RAW",metadata:{qaVision:{code:"qa-vision-no-model"}}}),projectionOnly:true},
]};
const messages=[message,cards,group,directory,code,narrative,diffs,live,qa];
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
 async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},
 models:[{id:"fixture",name:"Fixture",supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,
 input_toman_per_million:100,output_toman_per_million:200}],features:{}};},async request(){throw Error("unexpected external call");}};
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,opts={}){
 if(path==="/session")return opts.method==="POST"?session:[session];
 if(path==="/session/"+id)return session;
 if(path==="/session/"+id+"/message")return messages;
 if(path==="/session/status")return {};
 return [];
}};
const app=await startServer({account,runtime,workspace,auraCanary:false});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
const page=await browser.newPage({viewport:{width:1440,height:840}});
await page.addInitScript(()=>{navigator.clipboard.writeText=async text=>{window.lastCopiedTool=text;};});
if(process.env.PAASTACODE_TEST_GLASS==="1")await page.addInitScript(()=>localStorage.setItem("paastacode-appearance",JSON.stringify({glass:"liquid"})));
let errors=[];page.on("pageerror",error=>errors.push(String(error)));
try{
 await page.goto(app.launchUrl);
 await page.locator("#sessions button").first().click();
 await page.locator('[data-message=msg_tool_types] .pc-farsify-tool').first().waitFor({state:"attached"});
 const types=page.locator('[data-message=msg_tool_types] .pc-farsify-tool');
 if(process.env.PAASTACODE_TEST_GLASS==="1"){
   assert(await types.evaluateAll(nodes=>nodes.every(el=>getComputedStyle(el).backgroundColor==="rgba(0, 0, 0, 0)")));
   const user=page.locator("#messages>.message.user").first();await user.waitFor();
   assert.match(await user.evaluate(node=>getComputedStyle(node).backgroundColor),/\/ 0\.[1-9]/);
   const idle=types.first();
   await page.emulateMedia({forcedColors:"active"});
   assert.equal(await idle.evaluate(node=>getComputedStyle(node.querySelector(":scope>.pc-vaso-host>[data-vaso]")??node).backdropFilter),"none");
   await page.emulateMedia({forcedColors:"none"});
 }

 assert.deepEqual(await types.evaluateAll(nodes=>nodes.map(el=>el.dataset.kind)),["file","search","command","browser","question","skill","action","note"]);
 const file=page.locator('[data-tool=f-c]'),search=page.locator('[data-tool=search]'),error=page.locator('[data-tool=cmd]'),groupControl=page.locator('[data-message=msg_tool_group] .pc-tool-run');
 const actions=page.locator('[data-message=msg_tool_types] .pc-inline-tools');
 for(const b of await actions.all())await b.click();
 const transcript=page.locator('[data-message=msg_timeline]');
 const groups=transcript.locator(".pc-inline-tools");
 assert.equal(await groups.count(),2);
 assert.equal(await transcript.locator('[data-tool=tl-command]').isVisible(),false);
 assert.match(await groups.first().textContent(),/1.*دستور.*1.*جست‌وجوی وب/);
 const groupMark=groups.first().locator(".pc-run-status[data-state=done]");
 assert(await groups.first().getAttribute("aria-label"));
 assert(await groupMark.isVisible(),"group completion visible before disclosure");
 assert.equal((await groupMark.boundingBox()).width,14);
 await groups.first().click();
 assert(await groupMark.isVisible(),"group completion remains visible");
 for(const [id,state] of [["tl-command","done"],["cmd","failed"],["cmd-live","running"]]){
   const card=page.locator('[data-tool="'+id+'"]'),mark=card.locator('summary .pc-tool-mark[data-mark="'+state+'"]');
   assert.equal(await card.evaluate(node=>node.open),false);
   assert(await mark.isVisible(),state+" visible with result collapsed");
   assert((await card.locator(".tool-status-text").textContent()).trim(),state+" has an accessible status label");
   assert.equal((await mark.boundingBox()).width,14);
   await card.locator("summary").click();
   assert(await mark.isVisible(),state+" visible with result open");
   assert.equal((await mark.boundingBox()).width,14);
   await card.locator("summary").click();
   assert(await mark.isVisible(),state+" visible after closing result");
 }
 assert.equal(await transcript.locator('[data-tool=tl-command]').isVisible(),true);
 assert.equal(await transcript.locator('[data-tool=tl-read]').isVisible(),false);
 assert.deepEqual(await transcript.evaluate(el=>[...el.children].filter(e=>e.matches('p,.pc-inline-tools')).map(e=>e.matches('p')?e.textContent:e.classList.contains('pc-inline-tools')?"tools":"")),["First narrative paragraph.","tools","Second narrative paragraph.","tools","Final narrative paragraph."]);
 const diffGroup=page.locator('[data-message=msg_fixture_diff] .pc-tool-run');
 if(await diffGroup.count())await diffGroup.first().click();
 const patch=page.locator("[data-tool=valid-diff]"), incomplete=page.locator("[data-tool=incomplete-diff]");
 assert.equal(await patch.evaluate(el=>el.open),false,"result begins collapsed");
 const qaResult=page.locator("[data-tool=qa-result]"),qaUnavailable=page.locator("[data-tool=qa-unavailable]");
 assert.equal(await qaResult.getAttribute("data-status"),"completed");
 assert.equal(await qaUnavailable.getAttribute("data-status"),"unverified");
 await qaResult.locator("summary").click();
 assert.match(await qaResult.locator(".pc-browser-facts").textContent(),/بریده‌شدن.*بالا چپ.*جزئی/u);
 await qaUnavailable.locator("summary").click();
 assert.match(await qaUnavailable.locator(".pc-browser-message").textContent(),/مدل مناسب برای بازبینی تصویر ندارد/u);
 assert.doesNotMatch(await page.locator("[data-message=msg_fixture_qa]").textContent(),/QA_RAW_REASONING_HIDE|QA_PRIVATE_RAW|paasta_scope_qa_visual_review/);
 await patch.locator("summary").click();
 const patchCode=patch.locator(".pc-file-diff");
 assert.equal(await patchCode.getAttribute("dir"),"ltr");
 assert.equal(await patch.locator(".pc-tool-output-heading").evaluate(el=>getComputedStyle(el).direction),"rtl");
 assert.deepEqual(await patchCode.locator(".diff-line:not(.pc-diff-meta)").evaluateAll(rows=>rows.map(row=>[...row.querySelectorAll(".diff-number")].map(el=>el.textContent))),[["13","13"],["14",""],["","14"]]);
 assert.equal(await patchCode.locator(".diff-added .syntax-keyword").textContent(),"const");
 await patch.getByRole("button",{name:"کپی تغییرات فایل"}).click();
 assert.equal(await page.evaluate(()=>window.lastCopiedTool),rawDiff);
 await incomplete.locator("summary").click();
 assert.equal(await incomplete.locator(".pc-file-diff").getAttribute("data-numbered"),"false");
 assert.equal(await incomplete.locator(".diff-number").evaluateAll(els=>els.some(el=>el.textContent)),false);
 await file.scrollIntoViewIfNeeded();
 await file.locator("summary").focus();await page.keyboard.press("Enter");
 assert(await file.evaluate(e=>e.open));
 await file.locator(".pc-tool-react-mark .status-mark").waitFor();
 assert.equal(await file.locator(".tool-read-line").count(),160);
 await file.getByRole("button",{name:"نمایش خطوط بیشتر"}).click();
 assert.equal(await file.locator(".tool-read-line").count(),190);
 await file.getByRole("button",{name:"کپی محتوای فایل"}).click();
 assert.equal(await page.evaluate(()=>window.lastCopiedTool),source);
 const viewport=file.locator(".tool-output");
 await viewport.evaluate(el=>{el.focus();el.scrollTop=121;});
 cards.parts[0].state.metadata.display.text+="\n"+longValue;
 cards.parts[0].state.metadata.display.lineEnd=191;cards.parts[0].state.metadata.display.totalLines=191;
 await file.getByText('محتوای فایل · 190 خط از 191',{exact:true}).waitFor();
 assert(await viewport.evaluate(el=>document.activeElement===el&&el.scrollTop>=119));
 await file.locator("summary").click();
 await search.locator("summary").click();
 assert.equal(await search.locator(".tool-output img").count(),0);
 await search.locator("pc-farsify-copy[data-farsify=save-button]").waitFor();
 await search.getByRole("button",{name:"کپی نتیجهٔ جست‌وجو"}).click();
 assert.equal(await page.evaluate(()=>window.lastCopiedTool),"نتیجهٔ تست <img src=x onerror=alert(1)>");
 await search.locator("summary").click();
 await error.scrollIntoViewIfNeeded();
 await error.locator(".pc-tool-react-mark .status-mark").waitFor();
 assert(await error.locator(".tool-status-text").isVisible());
 await groupControl.waitFor();assert.equal(await groupControl.getAttribute("aria-expanded"),"false");
 await groupControl.focus();await page.keyboard.press("Space");assert.equal(await groupControl.getAttribute("aria-expanded"),"true");
 assert(await page.locator('[data-tool=gp-a]').isVisible());
 const dir=page.locator('[data-tool=dir]'),tree=dir.locator(".pc-directory-file-tree"),dirRegion=dir.locator('[data-read-type=directory]');
 await dir.locator("summary").focus();await page.keyboard.press("Enter");
 await tree.waitFor();assert.equal(await tree.locator("button:disabled").count(),160);
 assert.equal(await tree.locator("[data-value]").first().getAttribute("title"),"src/");
 assert.equal(await dirRegion.evaluate(el=>getComputedStyle(el).direction),"ltr");
 assert.equal(await dir.locator(".tool-read-caption").evaluate(el=>getComputedStyle(el).direction),"rtl");
 assert.ok(await dirRegion.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 assert.equal(await dir.locator(".tool-read-list").getAttribute("aria-hidden"),null);
 assert.equal(await dir.locator(".tool-read-more").isVisible(),true);
 assert.match(await dir.locator(".tool-read-caption").innerText(),/160.*350/);
 await dir.locator("pc-farsify-copy[data-farsify=save-button]").waitFor();
 await dir.getByRole("button",{name:"کپی فهرست پوشه"}).click();
 assert.equal(await page.evaluate(()=>window.lastCopiedTool),directoryEntries.join("\n"));
 await dir.locator(".tool-read-more").click();
 assert.equal(await tree.locator("button:disabled").count(),181);
 assert.ok(await dirRegion.evaluate(el=>document.activeElement===el&&el.scrollTop>0));
 await dir.locator("summary").click();await tree.waitFor({state:"detached"});
 await dir.locator("summary").click();await tree.waitFor();
 assert.equal(await tree.locator("button:disabled").count(),181);
 for(const [width,theme] of [[1440,"dark"],[390,"light"],[320,"dark"]]){
  await page.setViewportSize({width,height:840});await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
  await error.scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('[data-tool=cmd]')).borderTopWidth==="0px");
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.ok(await dirRegion.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert(await types.evaluateAll(nodes=>nodes.every(el=>el.scrollWidth<=el.clientWidth+1)));
  assert(await types.evaluateAll(nodes=>nodes.every(el=>el.getBoundingClientRect().width<=el.closest("#messages").getBoundingClientRect().width+1)));
  const note=page.locator('[data-kind=note]');
  assert.equal(await note.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
  assert.ok(await note.locator("summary").evaluate(el=>el.getBoundingClientRect().height<=45));
  assert.ok(await page.locator('[data-tool=cmd]>summary').evaluate(el=>el.getBoundingClientRect().height<=46),"Compact command row");
  assert.ok(await page.locator('[data-tool=browser]>summary').evaluate(el=>el.getBoundingClientRect().height<=41),"Compact single-line row");

  assert(await patchCode.evaluate(el=>el.clientWidth<=el.closest("details").clientWidth));
  assert(await patchCode.locator(".syntax-keyword").first().evaluate(el=>getComputedStyle(el).color!==getComputedStyle(el.parentElement).color));
  await patch.screenshot({path:".artifacts/farsify-file-diff-"+width+".png",animations:"disabled"});
  await dir.screenshot({path:".artifacts/farsify-directory-"+(process.env.PAASTACODE_TEST_GLASS==="1"?"glass-":"")+width+".png",animations:"disabled"});
  await transcript.screenshot({path:".artifacts/farsify-tool-cards-"+(process.env.PAASTACODE_TEST_GLASS==="1"?"glass-":"")+width+".png",animations:"disabled"});
 }
 await page.emulateMedia({reducedMotion:"reduce"});
 assert.equal(await error.locator(".tool-chevron svg").evaluate(el=>getComputedStyle(el).transitionDuration),"0s");
 const pending=page.locator('[data-tool=other]');
 await pending.locator("summary").click();
 assert(!await pending.textContent().then(text=>text.includes("RAW_TEST_ARG")));
 assert.equal(await pending.locator("pc-farsify-copy").count(),0);
 await page.evaluate(async()=>{(await import("/locale.js")).setLocale("en");});
 assert.equal(await page.locator("html").getAttribute("dir"),"ltr");
 assert.equal(await file.locator(".tool-title").textContent(),"Read file");
 assert.match(await file.locator(".tool-body-label").textContent(),/File contents/);
 assert.equal(await search.locator(".tool-title").textContent(),"Search the web");
 assert.match(await search.locator(".tool-output").textContent(),/نتیجهٔ تست/,"provider output is not translated");
 assert.equal(await patch.locator(".tool-body-label").textContent(),"File changes");
 assert.equal(await patch.evaluate(el=>el.open),true,"open diff retained");
 assert.match(await page.locator("#session-search").getAttribute("placeholder"),/^Search conversations[.…]$/);
 assert.deepEqual(errors,[]);
 console.log("Farsify tool families, live Mark, expanded scroll, redact-by-text, keyboard, copy, RTL and no horizontal overflow passed (320/390/1440)");
}finally{await browser.close();await app.close();}

