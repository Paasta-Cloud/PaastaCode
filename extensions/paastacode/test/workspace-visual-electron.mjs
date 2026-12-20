import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import assert from "node:assert/strict";
const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-context-visual-")));
const profile=join(root,"profile"),home=join(root,"state"),workspace=join(root,"Model UI Fixture");
for(const dir of [profile,home,workspace])await mkdir(dir);
await mkdir(".artifacts",{recursive:true});
await writeFile(join(profile,"workspace.json"),JSON.stringify({workspace,recent:[workspace]}));
await writeFile(join(profile,"first-launch-completed"),"1");
process.env.PAASTACODE_HOME=home;delete process.env.PAASTACODE_DESKTOP_SMOKE;
const {startServer}=await import("../src/server.mjs");
const models=["Atlas","Saffron","Darya","Bahar"].map((name,i)=>({id:"visual-"+i,name,input_modalities:["text"],provider:"Paasta",supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:125*(i+1),output_toman_per_million:525*(i+1)}));
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},models,features:{}};},async request(){throw Error("unexpected external call");}};
const sessions=[{id:"ses_modelui",title:"گفتگوی آزمایشی",directory:workspace}];
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(route,options){
 if(route==="/session")return options?.method==="POST"?sessions[0]:sessions;
 if(route==="/session/status")return {};
 if(route.endsWith("/message"))return [];
 return route==="/session/ses_modelui"?sessions[0]:[];
}};
const service=await startServer({workspace,account,runtime,auraCanary:true,evolutionCanary:true});
let app;
try{
 app=await electron.launch({executablePath:resolve("node_modules/electron/dist/electron.exe"),args:[".","--user-data-dir="+profile,"--workspace="+workspace],env:{...process.env,PAASTACODE_AURA:"on",PAASTACODE_AURA_EVOLUTION:"on",PAASTACODE_DESKTOP_HEADLESS_TEST:"1"}});
 let page;for(let i=0;i<120&&!page;i++){page=app.windows().find(candidate=>candidate.url().startsWith(service.url));if(!page)await new Promise(r=>setTimeout(r,100));}
 assert(page,"same fixture launcher workbench");page.setDefaultTimeout(10000);
 await app.evaluate(({BrowserWindow})=>{const win=BrowserWindow.getAllWindows()[0];win.setMinimumSize(300,580);win.webContents.setBackgroundThrottling(false);});


 await page.emulateMedia({reducedMotion:"no-preference"});
 const draft=page.locator("#prompt"),menu=page.locator(".context-menu:popover-open"),close=()=>page.keyboard.press("Escape");
 await draft.waitFor();
 const glass=process.env.PAASTACODE_TEST_GLASS==="1";
 if(glass){
  await page.evaluate(()=>localStorage.setItem("paastacode-appearance",JSON.stringify({glass:"liquid"})));
  await page.reload();await draft.waitFor();
  await page.waitForFunction(()=>document.documentElement.hasAttribute("data-liquid-lenses"));
  const canvas=await page.locator("body").evaluate(el=>{
   const style=getComputedStyle(el),layer=getComputedStyle(el,"::before");
   return [style.backgroundImage,layer.backgroundImage,layer.content,layer.animationName];
  });
  assert.deepEqual(canvas,["none","none","none","none"],"Liquid Glass must not install a wallpaper or motion layer");
  assert.equal(await page.locator("#sessions").evaluate(el=>getComputedStyle(el).overflowY),"visible","sidebar should have only one scroller in Liquid Glass");

 }


 const cards=page.locator("#empty .pa-starter-host");
 const heading=page.locator("#empty h1");
 for(const width of [1200,390,320]){
   await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setContentSize(width,760),width);
   await page.waitForFunction(width=>Math.abs(innerWidth-width)<3,width);
   await cards.waitFor();
   assert.equal(await cards.getAttribute("data-farsify"),"spotlight-card");
   assert.equal(await cards.locator("button").count(),4);
   if(glass){
    const materials=await cards.locator(".pa-starter-action").evaluateAll(els=>els.map(el=>{
      const c=getComputedStyle(el);return [c.getPropertyValue("--pc-glass-treated").trim(),c.backgroundImage,getComputedStyle(el.querySelector(":scope>.pc-vaso-host>[data-vaso]")??el).backdropFilter];
    }));
    assert.equal(materials.length,4);
    for(const [type,gradient,optic] of materials){
      assert.equal(type,"card");assert.equal(gradient,"none");assert.match(optic,/vaso-g|blur/);
    }
    assert.equal(await cards.locator(".pa-starter-card").evaluate(el=>getComputedStyle(el).backgroundColor),"rgba(0, 0, 0, 0)");
    if(await page.locator("#project-task-list button").count()){
      assert.equal(await page.locator("#project-task-list button").first().evaluate(el=>getComputedStyle(el).getPropertyValue("--pc-glass-treated").trim()),"card");
    }
    assert.equal(await page.locator("#rail #new").evaluate(el=>getComputedStyle(el).whiteSpace),"nowrap");

   }

   assert.equal(await page.locator("#empty .pa-starter-fallback").isHidden(),true);
   assert(await cards.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1;}));
   assert(await cards.evaluate(el=>{
     const buttons=[...el.querySelectorAll("button")],first=buttons[0].getBoundingClientRect(),next=buttons[1].getBoundingClientRect();
     return first.left>next.left&&Math.abs(first.top-next.top)<1;
   }));
   if(width!==390){
    const shot=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true})).toPNG().toString("base64"));
    await writeFile(resolve(".artifacts/paasta-starters-"+(glass?"liquid-":"")+width+".png"),Buffer.from(shot,"base64"));
   }
   await cards.locator("button").first().press("Enter");
   assert.match(await draft.inputValue(),/ساختار پروژه/);
   assert(await draft.evaluate(el=>el===document.activeElement));
   await draft.fill("");
   await heading.click({button:"right"});
   await menu.locator(".pa-context-original").waitFor();
   assert.equal(await menu.getAttribute("data-farsify"),"pop-menu");
   assert.equal(await menu.getAttribute("data-context-kind"),"workspace");
   assert.equal(await menu.getAttribute("dir"),"rtl");
   assert.match(await menu.locator(".pa-context-heading").innerText(),/دسترسی سریع/);
   assert.equal(await menu.getByRole("menuitem").count(),5);
   assert.equal(await menu.getByRole("separator").count(),1);
   assert.match(await menu.locator("kbd").allTextContents().then(x=>x.join(" ")),/Ctrl\+K.*Ctrl\+P/);
   assert(await menu.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1;}));
   await page.keyboard.press("End");
   assert(await menu.getByRole("menuitem",{name:"تغییر تم",exact:true}).evaluate(el=>el===document.activeElement));
   if(width===390){
    await menu.locator("li").last().evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await page.waitForTimeout(300);
    const shot=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true})).toPNG().toString("base64"));
    await writeFile(resolve(".artifacts/paasta-workspace-menu-390.png"),Buffer.from(shot,"base64"));
   }
   await close();await menu.waitFor({state:"detached"});
 }
 await heading.click({button:"right"});await menu.locator(".pa-context-original").waitFor();
 await menu.getByRole("menuitem",{name:"فرمان‌ها",exact:true}).click();
 await page.locator("#commands").waitFor();
 await page.keyboard.press("Escape");
 await page.route("**/farsify-header-menu.js",r=>r.abort());
 await page.reload();await draft.waitFor();
 assert(await page.locator("#empty .agent-tasks button").first().isVisible());
 await heading.click({button:"right"});await menu.waitFor();
 assert(await menu.getByRole("menuitem",{name:"تغییر تم",exact:true}).isVisible());
 assert.equal(await menu.getAttribute("data-farsify"),null);
 console.log("PASS actual Windows workspace menu and starter cards: original PopMenu/SpotlightCard, three widths, RTL, keyboard, fallback");

}finally{
 await app?.close().catch(()=>{});await service.close();
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-context-visual-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}
