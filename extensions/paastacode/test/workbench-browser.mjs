import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {resolve} from "node:path";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/workbench-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const id="ses_workbench",session={id,title:"بهبود تجربهٔ گفتگو",directory:process.cwd()};
const messages=Array.from({length:24},(_,i)=>({info:{id:"msg_"+i,role:i%2?"assistant":"user"},parts:[{type:"text",text:i%2?"ساختار پروژه بررسی شد. تغییرات را در همان بخش اعمال می‌کنم و سپس نتیجهٔ تست را بررسی می‌کنم.":"مسیر ورود و نمایش گفتگو را بررسی کنید."}]}));
messages.push({info:{id:"msg_tool",role:"assistant"},parts:[{id:"part_tool",callID:"call_read",type:"tool",tool:"read",state:{status:"running",title:"src/components/conversation.tsx",input:{filePath:"src/components/conversation.tsx"},output:"export function Conversation() {}"}}]});
messages.push({info:{id:"msg_empty",role:"assistant"},parts:[]});
let busy=true,permissions=[],lastReply=null;
const account={origin:"https://example.test",credentials:{token:"synthetic",aiKey:"synthetic"},async context(){return {account:{id:"synthetic",tenantId:"synthetic",name:"حساب آزمایشی",balanceToman:10000},models:[{id:"synthetic",name:"مدل آزمایشی",supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:300}]};}};
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){this.url=null;},async call(path,options={}){
  if(path==="/session")return options.method==="POST"?session:[session];
  if(path==="/session/"+id)return session;
  if(path.endsWith("/message"))return messages;
  if(path==="/session/status")return busy?{[id]:{type:"busy"}}:{};
  if(path==="/permission")return permissions;
  if(path==="/permission/fake_permission/reply"){lastReply=options.body.reply;permissions=[];return true;}
  throw new Error("Unexpected synthetic path "+path);
}};
const app=await startServer({account,runtime}),browser=await chromium.launch({headless:true,channel:process.env.PAASTACODE_BROWSER_CHANNEL||(process.platform==="win32"?"msedge":undefined)});
const page=await browser.newPage({viewport:{width:1440,height:1000},colorScheme:"dark"});
await page.addInitScript(()=>{navigator.clipboard.writeText=async text=>{window.lastCopiedCode=text;};});
const errors=[];page.on("pageerror",error=>errors.push(error.message));
try{
  await page.goto(app.launchUrl);await page.locator("#sessions button").click();
  await page.locator("#activity").waitFor({state:"visible"});
  const busyGlyph=page.locator('#activity .f-status-mark');
  assert.equal(await busyGlyph.getAttribute('data-state'),'running');
  assert.equal(await busyGlyph.locator('.f-status-ring').evaluate(e=>getComputedStyle(e).animationName),'f-mark-spin');
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await busyGlyph.locator('.f-status-ring').evaluate(e=>getComputedStyle(e).animationName),'none');
  await page.emulateMedia({reducedMotion:'no-preference'});
  assert.equal(await page.locator(".message").count(),23,"Latest 24 records do not render an empty assistant block");
  await page.getByRole("button",{name:"نمایش پیام‌های قبلی",exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll(".message").length===25);
  if(await page.locator("#follow-output").isVisible())await page.locator("#follow-output").click();
  await page.waitForFunction(()=>{const e=document.querySelector("#conversation");return e.scrollHeight-e.scrollTop-e.clientHeight<4;});
  await page.locator(".tool summary").click();
  messages.at(-2).parts[0].state.output+="\n// Streaming output";
  await page.getByText("// Streaming output",{exact:false}).waitFor();
  assert(await page.locator(".tool").evaluate(e=>e.open),"Expanded tool reports survive updates");
  messages.at(-2).parts[0].tool="bash";
  messages.at(-2).parts[0].state={status:"running",input:{command:"npm run build"},time:{start:Date.now()-65000},metadata:{output:"Building project: live stdout"}};
  await page.getByText("Building project: live stdout",{exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelector('.tool-status').textContent.includes('ثانیه'));
  messages.at(-2).parts[0].state.metadata.output="";
  await page.getByText("هنوز خروجی‌ای دریافت نشده است.",{exact:true}).waitFor();
  messages.at(-2).parts[0].state={status:"completed",input:{command:"npm run build"},output:"Build completed"};
  await page.getByText("Build completed",{exact:true}).waitFor();
  assert.equal(await page.locator('.tool-status').innerText(),"انجام شد");
  await page.evaluate(()=>document.querySelector("#conversation").scrollTo(0,0));
  await page.waitForTimeout(80);
  messages.push({info:{id:"msg_new",role:"assistant"},parts:[{type:"text",text:"این خروجی تازه است و نباید اسکرول دستی را جابه‌جا کند."}]});
  await page.getByText("این خروجی تازه است و نباید اسکرول دستی را جابه‌جا کند.",{exact:true}).waitFor();
  assert(await page.locator("#conversation").evaluate(e=>e.scrollTop<8),"Manual reading position must stay stable");
  const overlay=page.locator("#chat-float"),composer=page.locator("#composer"),followControl=page.locator("#follow-output");
  assert.equal(await overlay.evaluate(el=>getComputedStyle(el).position),"absolute");
  assert.equal(await followControl.evaluate(el=>getComputedStyle(el).position),"absolute");
  const [composerBefore,viewportBefore,buttonBefore]=await Promise.all([composer.boundingBox(),page.locator("#conversation").boundingBox(),followControl.boundingBox()]);
  assert(composerBefore.y>viewportBefore.y&&composerBefore.y<viewportBefore.y+viewportBefore.height,"composer floats over the transcript");
  assert(buttonBefore.y+buttonBefore.height<composerBefore.y,"follow button floats above the composer");
  await followControl.click();
  const next=await composer.boundingBox();
  assert(Math.abs(next.y-composerBefore.y)<1,"showing and hiding the follow button does not move the composer");
  await page.waitForFunction(()=>{const e=document.querySelector("#conversation");return e.scrollHeight-e.scrollTop-e.clientHeight<4;});
  assert(await page.locator("#activity-label").innerText());await page.getByRole("button",{name:"توقف پاسخ همین گفت‌وگو",exact:true}).waitFor({state:"visible"});
  await mkdir(".artifacts",{recursive:true});await page.screenshot({path:".artifacts/workbench-running-desktop.png"});
  for(const width of [390,320]){
    await page.setViewportSize({width,height:844});await page.waitForTimeout(100);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const prompt=await page.locator("#composer").boundingBox();assert(prompt.y+prompt.height<=844,"Composer remains on screen");
    assert(await page.locator("#conversation").evaluate(el=>parseFloat(getComputedStyle(el).paddingBottom)>=document.querySelector("#chat-float").getBoundingClientRect().height),"transcript reserves the overlay height");
    assert(await page.locator("#activity").isVisible());await page.screenshot({path:`.artifacts/workbench-running-${width}.png`});
  }
  await page.setViewportSize({width:320,height:550});
  await page.locator("#prompt").focus();
  const compactComposer=await composer.boundingBox();
  assert(compactComposer.y>=0&&compactComposer.y+compactComposer.height<=550,"composer remains visible at keyboard-sized viewport");
  await page.setViewportSize({width:320,height:844});
  const sample=Array.from({length:29},(_,i)=>'const item'+i+' = '+i+';').join('\n');
  const codeReply={info:{id:"msg_code",role:"assistant"},parts:[{type:"text",text:[
    "نمونهٔ قابل کپی:",
    "```javascript",
    sample,
    "```",
    "",
    "| روش | وضعیت |",
    "| --- | --- |",
    "| ویرایش | آماده |",
    "| <img src=x> | متن ساده |"
  ].join('\n')}]};
  messages.push(codeReply);
  const card=page.locator('[data-message=msg_code] .chat-code-box');
  await card.waitFor();
  assert.equal(await card.locator(".syntax-keyword").count(),29);
  assert.equal(await card.locator('pre code').textContent(),sample);
  assert.equal(await card.getAttribute('data-expanded'),'false');
  await card.getByRole('button',{name:'نمایش کامل',exact:true}).click();
  await card.getByRole('button',{name:'شکستن خط',exact:true}).click();
  await card.getByRole('button',{name:'کپی کد',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.lastCopiedCode),sample);
  codeReply.parts[0].text+="\n\nجملهٔ تازه در حال رسیدن";
  await page.getByText('جملهٔ تازه در حال رسیدن',{exact:true}).waitFor();
  assert.equal(await card.getAttribute('data-expanded'),'true');
  assert.equal(await card.getAttribute('data-wrap'),'true');
  const table=page.locator('[data-message=msg_code] table');
  assert.equal(await table.getByRole('columnheader').count(),2);
  assert.equal(await table.locator('tbody tr').count(),2);
  assert.equal(await table.locator('img').count(),0);
  assert.equal(await table.locator('tbody tr').last().locator('td').first().textContent(),'<img src=x>');
  await card.getByRole('button',{name:'جمع کردن',exact:true}).click();
  for(const width of [1440,320]){
    await page.setViewportSize({width,height:860});
    await card.evaluate(el=>{
      const pane=el.closest('#conversation'),r=el.getBoundingClientRect(),scroll=pane.getBoundingClientRect();
      pane.scrollTop+=r.top-scroll.top-10;
    });
    await page.waitForFunction(()=>{const top=document.querySelector('[data-message=msg_code] figcaption').getBoundingClientRect().top;return top>=document.querySelector('#conversation').getBoundingClientRect().top&&top<innerHeight;});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await card.screenshot({path:".artifacts/workbench-code-"+width+".png",animations:"disabled"});
  }
  const query="چطور اسکرول گفتگو را هنگام پاسخ حفظ کنیم؟";
  const path="src/workbench/parts/a-very-long-conversation-panel-name-that-does-not-fit-on-mobile.ts";
  const cards={info:{id:"msg_cards",role:"assistant"},parts:[
    {type:"file",filename:"گزارش بررسی پروژه.md"},
    {type:"tool",tool:"read",id:"read-card",state:{status:"completed",input:{filePath:path},output:"export const panel = {};\n".repeat(90)}},
    {type:"tool",tool:"websearch",id:"search-card",state:{status:"completed",input:{query},output:"راهنمای مرورگر\n<svg onload=alert(1)>نمایش به صورت متن</svg>"}},
    {type:"tool",tool:"grep",id:"grep-card",state:{status:"pending",input:{pattern:"scrollTop",path}}},
    {type:"tool",tool:"bash",id:"shell-card",state:{status:"completed",input:{command:"npm run check"},metadata:{exit:1},output:"A check did not pass."}},
    {type:"reasoning",id:"note-card",text:"یادداشت بررسی گفتگو."}
  ]};
  messages.push(cards);
  const stack=page.locator('[data-message=msg_cards]');
  await stack.waitFor();
  assert.equal(await stack.locator('[data-kind=search]').count(),2);
  assert.equal(await stack.locator('[data-tool=shell-card]').getAttribute('data-status'),'error');
  for(const [key,state] of [['read-card','done'],['grep-card','pending'],['shell-card','failed']]){
    assert.equal(await stack.locator('[data-tool='+key+'] .f-status-mark').getAttribute('data-state'),state);
  }
  assert.equal(await stack.locator('[data-tool=note-card] .tool-status').isVisible(),false);
  assert.equal(await stack.locator('[data-tool=grep-card] .tool-target').innerText(),'scrollTop');
  const search=stack.locator('[data-tool=search-card]'),read=stack.locator('[data-tool=read-card]');
  assert.equal(await search.locator('.tool-target').getAttribute('dir'),'auto');
  assert.equal(await search.getByText(query,{exact:true}).count(),1);
  assert.equal(await read.locator('.tool-target').getAttribute('title'),path);
  await read.locator('summary').focus();
  await page.keyboard.press('Enter');
  const output=read.locator('pre');
  await output.evaluate(e=>{e.focus();e.scrollTop=120;});
  cards.parts[1].state.output+="// Additional output";
  await page.getByText("// Additional output",{exact:false}).waitFor();
  assert(await output.evaluate(e=>e.scrollTop>=119&&document.activeElement===e));
  await read.locator('summary').click();
  await search.locator('summary').click();
  assert.equal(await search.locator('.tool-output svg').count(),0);
  assert.match(await search.locator('.tool-output').innerText(),/<svg onload/);
  assert.equal(await search.locator('.tool-output').evaluate(el=>getComputedStyle(el).direction),"rtl");
  for(const [width,theme] of [[1440,"dark"],[390,"light"],[320,"dark"]]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
    await stack.locator('[data-tool=search-card]').scrollIntoViewIfNeeded();
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert(await stack.locator('.tool-summary').evaluateAll(rows=>rows.every(r=>r.scrollWidth<=r.clientWidth+1)));
    await stack.screenshot({path:'.artifacts/chat-cards-'+width+'-'+theme+'.png',animations:'disabled'});
  }
  const readLines=Array.from({length:210},(_,i)=>i===0?"  const tag = '<img src=x>';":"  const value"+i+" = "+i+";");
  messages.push({info:{id:"msg_structured_read",role:"assistant"},parts:[
    {type:"tool",tool:"read",id:"read-pinned-directory",state:{status:"completed",input:{filePath:"src/project"},output:"<path>src/project</path>\n<type>directory</type>\n<entries>\ncomponents/\nmain.ts\n<img src=x>\n\n(3 entries)\n</entries>"}},
    {type:"tool",tool:"read",id:"read-pinned-code",state:{status:"completed",input:{filePath:"src/project/main.ts"},output:"raw fixture",metadata:{display:{type:"file",path:"src/project/main.ts",text:readLines.join("\n"),lineStart:51,lineEnd:260,totalLines:950,truncated:true}}}},
    {type:"tool",tool:"read",id:"read-saved-file",state:{status:"completed",output:"<path>src/legacy.ts</path>\n<type>file</type>\n<content>\n1: import React from 'react';\n2: \n3: let demo = 1;\n\n(End of file - total 3 lines)\n</content>\n\n<system-reminder>\nfixture extras\n</system-reminder>"}}
  ]});
  const folder=page.locator('[data-tool=read-pinned-directory]'),file=page.locator('[data-tool=read-pinned-code]'),savedFile=page.locator('[data-tool=read-saved-file]');
  const progress=page.locator('[data-message=msg_structured_read] .run-toggle');
  await progress.waitFor();
  assert.equal(await folder.isVisible(),false);
  await progress.click();
  await folder.locator('summary').waitFor();
  await folder.locator('summary').focus();
  await page.keyboard.press('Enter');
  const radius=async()=>folder.locator('summary').evaluate(e=>{
    const css=getComputedStyle(e);
    return [css.borderBottomRightRadius,css.borderTopLeftRadius,css.outlineStyle,css.boxShadow];
  });
  assert.deepEqual((await radius()).slice(0,3),['9px','9px','none']);
  assert.match((await radius())[3],/inset/);
  await folder.locator('summary').hover();
  await page.mouse.down();
  assert.deepEqual((await radius()).slice(0,2),['9px','9px']);
  await page.mouse.up();
  if(!await folder.evaluate(e=>e.open))await folder.locator('summary').click();
  assert.equal(await folder.locator(".tool-read-entry").count(),3);
  assert.equal(await folder.locator(".tool-read-entry img").count(),0);
  assert.match(await folder.locator(".tool-read-entry").last().innerText(),/img src=x/);
  assert.equal(await folder.locator(".tool-target").evaluate(e=>getComputedStyle(e).textAlign),"right");
  await file.locator('summary').click();assert.equal(await file.locator(".tool-read-line").count(),160);
  assert.equal(await file.locator(".tool-read-number").first().innerText(),"51");
  assert.match(await file.locator(".tool-read-notice").innerText(),/بخشی/);
  assert.equal(await file.locator(".tool-read-line img").count(),0);
  await file.locator(".tool-read-more").click();assert.equal(await file.locator(".tool-read-line").count(),210);
  await file.getByRole("button",{name:"کپی محتوای فایل"}).click();
  assert.equal(await page.evaluate(()=>window.lastCopiedCode),readLines.join("\n"));
  await savedFile.locator('summary').click();assert.equal(await savedFile.locator(".tool-read-line").count(),3);
  assert.equal(await savedFile.locator(".tool-read-line code").nth(1).textContent(),"");
  for(const [w,locator,filename] of [[1440,folder,"folder"],[320,file,"file"]]){
    await page.setViewportSize({width:w,height:930});
    await locator.locator('summary').scrollIntoViewIfNeeded();
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await locator.screenshot({path:".artifacts/chat-read-"+filename+"-"+w+".png",animations:"disabled"});
  }
  permissions=[{id:"fake_permission",sessionID:id,permission:"edit",patterns:["src/example.ts"],metadata:{}}];
  const approval=page.locator("#permissions .permission");
  await approval.waitFor();
  assert.equal(await busyGlyph.getAttribute('data-state'),'waiting');
  await approval.getByRole("button",{name:"اجازه نمی‌دم"}).click();
  await approval.waitFor({state:"hidden"});
  assert.equal(lastReply,"reject");
  busy=false;await page.locator("#activity").waitFor({state:"hidden"});
  assert.equal(await page.locator("#run-recap").count(),0);
  assert.equal(errors.length,0,errors.join("\n"));
  console.log("Workbench browser acceptance passed: live activity, auto-follow/manual reading, persistent tool expansion, empty output, desktop/390/320px.");
}finally{await browser.close();await app.close();}
