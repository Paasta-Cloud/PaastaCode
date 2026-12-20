import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import assert from "node:assert/strict";
const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-chat-visual-")));
const profile=join(root,"profile"),home=join(root,"state"),workspace=join(root,"Chat UI Fixture");
for(const dir of [profile,home,workspace])await mkdir(dir);
await mkdir(".artifacts",{recursive:true});
await writeFile(join(profile,"workspace.json"),JSON.stringify({workspace,recent:[workspace]}));
await writeFile(join(profile,"first-launch-completed"),"1");
process.env.PAASTACODE_HOME=home;delete process.env.PAASTACODE_DESKTOP_SMOKE;
const {startServer}=await import("../src/server.mjs");
const models=["Atlas","Saffron","Darya","Bahar"].map((name,i)=>({id:"visual-"+i,name,input_modalities:["text"],provider:"Paasta",supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:125*(i+1),output_toman_per_million:525*(i+1)}));
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},models,features:{}};},async request(){throw Error("unexpected external call");}};
const sessions=[{id:"ses_modelui",title:"بازطراحی رابط یک پروژهٔ نمونه",directory:workspace}];
const stamp=Date.now();
const t=(id,tool,output)=>({id,type:"tool",tool,state:{status:"completed",output}});
const history=[
 {info:{id:"msg_fixture_user",role:"user",time:{created:stamp}},parts:[{id:"prt_user",type:"text",text:"این پروژهٔ آزمایشی رو منظم کن و نتیجهٔ تغییرات رو نشون بده."}]},
 {info:{id:"msg_fixture_assistant",role:"assistant",parentID:"msg_fixture_user",providerID:"paasta",modelID:"visual-0",time:{created:stamp+1,completed:stamp+12}},
  parts:[t("prt_read","read","<path>fixture.txt</path>\n<type>file</type>\n<content>\n1: خط اول\n2: second line\n(End of file - total 2 lines)\n</content>"),t("prt_glob","glob","فهرست فایل‌های نمونه"),t("prt_search","grep","موارد مطابق نمونه"),
    {id:"prt_thought",type:"reasoning",text:"ساختار رابط و وابستگی‌های پروژهٔ آزمایشی بررسی شد."},
    {id:"prt_todo",type:"tool",tool:"todowrite",state:{status:"completed",metadata:{todos:[{content:"مرور پروژه",status:"completed"},{content:"هماهنگ‌کردن رابط",status:"in_progress"},{content:"تست چیدمان",status:"pending"}]}}},
    {id:"prt_reply",type:"text",text:"ساختار پروژه را بررسی کردم. قدم بعدی این است که فاصله‌ها و کارت‌های رابط را یک‌دست کنم و رفتار صفحه را در چند اندازه بسنجیم."}]},
 {info:{id:"msg_fixture_error",role:"assistant",parentID:"msg_fixture_user",providerID:"paasta",modelID:"visual-0",time:{created:stamp+13,completed:stamp+14},error:{name:"APIError",data:{statusCode:400,isRetryable:false,responseBody:'{"error":{"code":"provider_rejected","type":"provider_rejected"}}'}}},parts:[]}
];
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(route,options){
 if(route==="/session")return options?.method==="POST"?sessions[0]:sessions;
 if(route==="/session/status")return {};
 if(route.endsWith("/message"))return history;
 return route==="/session/ses_modelui"?sessions[0]:[];
}};
const service=await startServer({workspace,account,runtime,auraCanary:true,evolutionCanary:true});
let app,stage="launch";
try{
 app=await electron.launch({executablePath:resolve("node_modules/electron/dist/electron.exe"),args:[".","--user-data-dir="+profile,"--workspace="+workspace],env:{...process.env,PAASTACODE_AURA:"on",PAASTACODE_AURA_EVOLUTION:"on",PAASTACODE_DESKTOP_HEADLESS_TEST:"1"}});
 let page;for(let i=0;i<120&&!page;i++){page=app.windows().find(candidate=>candidate.url().startsWith(service.url));if(!page)await new Promise(r=>setTimeout(r,100));}
 stage="renderer";assert(page,"same fixture launcher workbench");page.setDefaultTimeout(10000);
 await app.evaluate(({BrowserWindow})=>{const win=BrowserWindow.getAllWindows()[0];win.setMinimumSize(300,580);win.webContents.setBackgroundThrottling(false);});


 const before=process.argv.includes("--before");
 await page.emulateMedia({reducedMotion:"reduce"});
 await page.locator('#sessions button[data-session="ses_modelui"]').evaluate(el=>el.click());
 await page.locator("#messages article").first().waitFor();
 await page.locator("#messages .message-error").waitFor();
 for(const width of (before?[1440]:[1440,390,320])){
  await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setContentSize(width,width>=1000?930:820),width);
  await page.waitForFunction(width=>Math.abs(innerWidth-width)<3,width);
  await page.locator("#conversation").evaluate(el=>el.scrollTop=0);
  const metrics=await page.evaluate(()=>{
   const out={width:innerWidth,scroll:document.documentElement.scrollWidth};
   for(const [name,selector] of [["head",".thread-heading"],["main",".workspace>main"],["form","#composer"],["messages","#messages"],["error","#messages .message-error"],["tool","#messages .pc-farsify-tool"],["tasks","#agent-checklist"]]){
    const e=document.querySelector(selector),r=e.getBoundingClientRect();
    out[name]={left:r.left,right:r.right,width:r.width,height:r.height,scroll:e.scrollWidth,client:e.clientWidth};
   }
   return out;
  });
  const caption=await page.evaluate(()=>{
   const bar=document.querySelector("#desktop-bar"),bounds=bar.getBoundingClientRect();
   const hit=Number.parseFloat(getComputedStyle(bar).getPropertyValue("--pa-caption-hit"));
   return {hit,bounds:[bounds.top,bounds.bottom],buttons:[...bar.querySelectorAll("#desk-rail, .desktop-preference-button, #desktop-native-menu>summary, #desktop-workspace-open")].filter(el=>el.getClientRects().length).map(el=>{
    const rect=el.getBoundingClientRect(),svg=el.querySelector("svg")?.getBoundingClientRect();
    return {id:el.id,h:rect.height,w:rect.width,c:(rect.top+rect.bottom)/2,iconCenter:svg?(svg.top+svg.bottom)/2:null,drag:getComputedStyle(el).webkitAppRegion};
   })};
  });
  assert(caption.buttons.length>=4,JSON.stringify(caption));
  for(const button of caption.buttons){
   assert(Math.abs(button.h-caption.hit)<1&&button.w>=caption.hit-1&&Math.abs(button.c-(caption.bounds[0]+caption.bounds[1])/2)<2,JSON.stringify(caption));
   assert(button.iconCenter!==null&&Math.abs(button.iconCenter-button.c)<1.5&&button.drag==="no-drag",JSON.stringify(caption));
  }
  assert(metrics.scroll<=metrics.width+1,JSON.stringify(metrics));
  if(!before){
   assert(Math.abs(metrics.form.left-metrics.messages.left)<13&&Math.abs(metrics.form.right-metrics.messages.right)<13,JSON.stringify(metrics));
   assert(Math.abs(metrics.head.left-metrics.form.left)<3&&Math.abs(metrics.head.right-metrics.form.right)<3,JSON.stringify(metrics));
   if(width===1440)assert(metrics.messages.width<=882&&metrics.form.width<=882,JSON.stringify(metrics));
   for(const name of ["tool","error","tasks"]){
    assert(Math.abs(metrics[name].width-metrics.messages.width)<2,JSON.stringify({name,...metrics}));
    assert(metrics[name].scroll<=metrics[name].client+1,JSON.stringify({name,...metrics}));
   }
  }
  await app.evaluate(async({BrowserWindow})=>{await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true});});
  await page.waitForTimeout(300);
  await page.locator("#conversation").evaluate(el=>{el.scrollTop=0;el.dispatchEvent(new Event("scroll"));});
  await page.waitForTimeout(100);
  const shot=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true})).toPNG().toString("base64"));
  await writeFile(resolve(".artifacts/paasta-chat-"+(before?"before":"after")+"-"+width+".png"),Buffer.from(shot,"base64"));
  console.log("native transcript",width,JSON.stringify(metrics));
 }
 if(!before){
  stage="clipboard";
  await app.evaluate(({BrowserWindow,clipboard})=>{
   BrowserWindow.getAllWindows()[0].setContentSize(1440,930);
   // Observe the actual native IPC handler without reading or changing the host clipboard.
   globalThis.verifiedTranscriptClipboard=[];
   clipboard.writeText=text=>globalThis.verifiedTranscriptClipboard.push(text);
  });
  await page.waitForFunction(()=>innerWidth>=1438);
  const copies=()=>app.evaluate(()=>globalThis.verifiedTranscriptClipboard);
  const tools=page.locator("#messages article .tool");
  const file=tools.filter({hasText:"خواندن فایل"}).first();
  const search=tools.filter({hasText:"جست‌وجو در کد"}).first();
  await file.locator("summary").click();
  const fileCopy=file.locator("pc-farsify-copy button");
  await fileCopy.waitFor();
  await file.locator(".tool-read-copy").evaluate(el=>el.click());
  assert.deepEqual(await copies(),[],"synthetic copy click must not write");
  await fileCopy.click();
  await file.getByText("کپی شد.",{exact:true}).waitFor().catch(async error=>{
   console.error({copyText:await file.innerText(),calls:await copies()});throw error;
  });
  await search.locator("summary").click();
  await search.locator("pc-farsify-copy button").click();
  await search.getByText("کپی شد.",{exact:true}).waitFor();
  assert.deepEqual(await copies(),["خط اول\nsecond line","موارد مطابق نمونه"],"native IPC receives only exact rendered output for explicit clicks");

  stage="project menu";
  const trigger=page.locator(".pa-header-menu button[aria-expanded]");
  const menuOpen=()=>trigger.getAttribute("aria-expanded");
  const workspaceToggle=page.locator("#desktop-workspace-open");
  const files=page.locator("#desk-files");
  await trigger.click();
  assert.equal(await menuOpen(),"true");
  assert.equal(await workspaceToggle.getAttribute("aria-expanded"),"false","opening menu cannot open workbench");
  await workspaceToggle.click(); // outside dismissal eats the action itself
  await page.waitForFunction(()=>document.querySelector(".pa-header-menu").dataset.open==="false");
  assert.equal(await workspaceToggle.getAttribute("aria-expanded"),"false");
  await workspaceToggle.click();
  await page.waitForFunction(()=>document.querySelector("#desk-start").getAttribute("aria-pressed")==="true");
  await trigger.click();
  assert.equal(await menuOpen(),"true");
  assert.equal(await files.getAttribute("aria-pressed"),"false","opening overflow does not switch workbench Home to Files");
  await files.click();
  await page.waitForFunction(()=>document.querySelector(".pa-header-menu").dataset.open==="false");
  assert.equal(await files.getAttribute("aria-pressed"),"false","outside file click dismisses without switching");
  await files.click();
  assert.equal(await files.getAttribute("aria-pressed"),"true");
  const visibleNative=()=>app.evaluate(({BrowserWindow})=>{
   return BrowserWindow.getAllWindows()[0].contentView.children.find(v=>v.webContents?.getURL()?.endsWith("/desk.html"))?.getVisible();
  });
  assert.equal(await visibleNative(),true);
  await trigger.click();
  assert.equal(await menuOpen(),"true");
  assert.equal(await visibleNative(),false,"native workspace temporarily hides without switching Files");
  await trigger.press("Escape");
  await page.waitForFunction(()=>document.querySelector(".pa-header-menu").dataset.open==="false");
  assert.equal(await menuOpen(),"false");
  assert.equal(await files.getAttribute("aria-pressed"),"true");
  assert.equal(await visibleNative(),true);
  await trigger.click();
  await page.locator(".pa-header-menu").getByRole("button",{name:"فرمان‌ها",exact:true}).click();
  await page.locator("#command-dialog[open],#commands-dialog[open],dialog[open]:has(#command-list)").waitFor();
  console.log("Native transcript clipboard writes exact user-clicked text; project menu has no click-through, preserves workbench mode, and commands still open.");
 }

}catch(error){
 console.error("Native transcript test failed at "+stage,error);
 throw error;
}finally{
 await app?.close().catch(()=>{});await service.close();
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-chat-visual-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}
