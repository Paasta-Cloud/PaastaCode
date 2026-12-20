import {resolve} from "node:path";
import {mkdir,readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/modal-entry-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const workspace=resolve(".artifacts/modal-entry-"+process.pid);
await mkdir(workspace,{recursive:true});
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},models:[{id:"fixture",name:"Fixture",input_modalities:["text"],supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200}],features:{}}},async request(){throw Error("unexpected external call");}};
const sessions=[{id:"ses_one",title:"One fixture chat",directory:workspace},{id:"ses_two",title:"Two fixture chat",directory:workspace}];
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(route){if(route==="/session")return sessions;if(sessions.some(s=>"/session/"+s.id===route))return sessions.find(s=>"/session/"+s.id===route);return [];}};
let app=await startServer({workspace,auraCanary:false,account,runtime});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
 for(const width of [390,1440]){
   const page=await browser.newPage({viewport:{width,height:820}}),errors=[],writes=[];
   page.setDefaultTimeout(7500);page.on("pageerror",error=>errors.push(String(error)));
   page.on("request",r=>{if(r.method()==="POST"&&new URL(r.url()).pathname.startsWith("/api/"))writes.push(new URL(r.url()).pathname);});
   await page.goto(app.launchUrl);
   await page.locator("#new:not(:disabled)").waitFor({state:"attached"});
   const sections=[];
   function identify(selector){return page.locator(selector);}
   async function ensureRail(){if(width===390&&!await identify("#rail").isVisible())await identify("#menu").click();}
   async function opened(name,selector){
     const root=identify(selector);
     await root.waitFor();
     const open=await root.evaluate(e=>({native:e.matches(":modal"),focus:e.contains(document.activeElement),animation:getComputedStyle(e).animationName,box:e.getBoundingClientRect().width,viewport:innerWidth}));
     assert.equal(open.focus,true,name+" failed to focus inside");
     assert.equal(open.animation,open.native?"pa-modal-enter":"pa-sidebar-page-enter",name+" missing shared entrance");
     assert.ok(open.box<=open.viewport+1,name+" overflowed viewport");
     return {root,open};
   }
   async function escape(name,{root,open},opener){
     await page.keyboard.press("Escape");await root.waitFor({state:"hidden"});
     await page.waitForFunction(()=>{const e=document.activeElement;return !!(e&&e!==document.body&&e.getClientRects().length&&!e.closest("dialog:not([open])"));});
     const focus=await page.evaluate(prior=>({same:document.activeElement?.id===prior,id:document.activeElement?.id,tag:document.activeElement?.tagName}),opener);
     sections.push({name,native:open.native,returnFocus:focus.same||focus.tag!=="BODY",focusTarget:focus.id||focus.tag});
   }

   const fixed=await page.evaluate(async()=>{
     const {mountProviderDiagnostics}=await import('/provider-diagnostics.js');
     const buttonIcon=()=>document.createElementNS('http://www.w3.org/2000/svg','svg');
     const shape={parsed:true,bytes:1000,tool:5,toolCalls:5};
     const rows=Array.from({length:14},(_,index)=>({at:new Date().toISOString(),model:'fixture',transport:'chat',phase:'build',httpStatus:index?200:400,outcome:'http',shape}));
     mountProviderDiagnostics({api:async()=>({rows,retentionHours:24}),icon:buttonIcon,selection:()=>({scope:'fixture'})}).open();
     const dialog=document.querySelector('.pc-provider-report'),header=dialog.querySelector('header'),body=dialog.querySelector('.pa-context-body');
     for(let i=0;i<30&&body.scrollHeight<=body.clientHeight;i++)await new Promise(r=>setTimeout(r,25));
     body.scrollTop=body.scrollHeight;
     await new Promise(r=>setTimeout(r,250));
     const h=header.getBoundingClientRect(),d=dialog.getBoundingClientRect();
     const out={moved:body.scrollTop>10,headerOffset:h.top-d.top,outer:dialog.scrollTop,bodyBelow:body.getBoundingClientRect().top>=h.bottom-.01,
       headingHit:document.elementFromPoint(h.left+h.width/2,h.top+h.height/2)?.closest('.pa-context-head')===header};
     dialog.close();dialog.remove();return out;
   });
   assert.equal(fixed.moved,true);assert.equal(fixed.outer,0);
   assert.ok(fixed.headerOffset>=0&&fixed.headerOffset<=2,JSON.stringify(fixed));
   assert.ok(fixed.bodyBelow&&fixed.headingHit,JSON.stringify(fixed));
   await page.evaluate(async()=>{
     const {mountProviderDiagnostics}=await import('/provider-diagnostics.js');
     const buttonIcon=()=>document.createElementNS('http://www.w3.org/2000/svg','svg');
     const api=async route=>route.includes('format=support')?
       {schema:"paastacode.provider-support.v1",focus:{httpStatus:400,shape:{tool:1}},previousSuccessful:{httpStatus:200}}:
       {retentionHours:24,rows:[{at:Date.now(),model:'fixture',transport:'chat',phase:'build',httpStatus:400,outcome:'response',requestId:'2e13ec4e-ee22-424c-a68b-867fbfa42e02',shape:{parsed:true}}]};
     mountProviderDiagnostics({api,icon:buttonIcon,selection:()=>({scope:'download-fixture',id:'ses_one'})}).open();
   });
   const exported=page.locator('.pc-provider-report:last-of-type .pc-diag-support');
   const [download]=await Promise.all([page.waitForEvent('download'),exported.click()]);
   assert.match(download.suggestedFilename(),/^PaastaCode-support-\d{4}-\d{2}-\d{2}\.json$/);
   const report=JSON.parse(await readFile(await download.path(),"utf8"));
   assert.equal(report.schema,"paastacode.provider-support.v1");
   assert.equal(report.focus.httpStatus,400);
   await page.evaluate(()=>{const d=document.querySelector('.pc-provider-report[open]');d.close();d.remove();});

   await identify("#prompt").focus();await page.keyboard.press("Control+k");
   await escape("commands",await opened("commands","#commands"),"prompt");
   await page.keyboard.press("Control+k");
   const dismiss=identify("#commands .pa-modal-dismiss button");
   await dismiss.waitFor();
   await identify("#commands-close").waitFor({state:"hidden"});
   await dismiss.focus();await dismiss.press("Enter");
   await identify("#commands").waitFor({state:"hidden"});
   await ensureRail();await identify("#sidebar-settings-open").click();
   await escape("settings",await opened("settings","#sidebar-settings"),"sidebar-settings-open");
   await identify("#prompt").focus();await identify("#model").first().click();
   await escape("model picker",await opened("model picker",".pa-model-shell"),"model");
   await ensureRail();await identify("#media-studio-open").click();
   await escape("studio",await opened("studio","#media-studio-page"),"media-studio-open");
   await ensureRail();await identify("#manage-sessions").click();
   await identify('#sessions button[data-session="ses_one"]').click();
   await identify("#session-delete").click();
   await escape("delete confirmation",await opened("delete confirmation","#session-manage-dialog"),"session-delete");
   assert.notEqual(await identify("#session-manage-dialog").evaluate(e=>e.returnValue),"apply");
   assert.equal(await page.evaluate(()=>document.activeElement?.id),"session-delete");
   assert.equal(await identify('#sessions button[data-session="ses_one"]').count(),1);
   assert.deepEqual(errors,[]);
   assert.equal(writes.some(p=>/prompt|billing|publish|deployment|manage|purchase|studio\/jobs/.test(p)),false);
   console.log(width,JSON.stringify(sections),JSON.stringify(writes));
   await page.close();
 }
}finally{await browser.close();await app.close();}

