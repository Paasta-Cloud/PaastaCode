import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import assert from "node:assert/strict";
const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-motion-visual-")));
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
 const control=page.locator('#farsify-composer-access [role="combobox"]');
 await control.waitFor();
 const menu=page.locator("#farsify-composer-access .glide-select__menu");
 const frames=[];
 for(const width of [1200,390,320]){
   await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setContentSize(width,760),width);
   await page.waitForFunction(width=>Math.abs(innerWidth-width)<3,width);
   await control.press("Enter");
   const metric=await menu.evaluate(el=>{
    const a=el.getAnimations().find(a=>a.animationName==="pc-pop-up"||a.animationName==="pc-pop-down");
    if(!a)return null;
    a.pause();a.currentTime=20;
    const early=getComputedStyle(el).translate;
    const earlyOpacity=Number(getComputedStyle(el).opacity);
    a.currentTime=170;const lateOpacity=Number(getComputedStyle(el).opacity);
    return {early,earlyOpacity,lateOpacity,length:a.effect.getTiming().duration};
   });
   assert(metric&&metric.length>=175&&metric.earlyOpacity<metric.lateOpacity&&metric.lateOpacity>.95,JSON.stringify({width,metric}));
   const bounds=await menu.boundingBox();
   assert(bounds&&bounds.x>=-1&&bounds.x+bounds.width<=width+3);
   const area=await page.locator("#composer").evaluate(el=>({composer:el.getBoundingClientRect().toJSON(),access:el.querySelector(".glide-select__menu").getBoundingClientRect().toJSON()}));
   const widthReal=await page.evaluate(()=>innerWidth);
   const out=await app.evaluate(async({BrowserWindow},{area,widthReal})=>{
    const win=BrowserWindow.getAllWindows()[0],im=await win.webContents.capturePage(undefined,{stayHidden:true});
    const scale=im.getSize().width/widthReal;
    const x=Math.max(0,area.access.x-120),y=Math.max(0,Math.min(area.access.y,area.composer.y)-8);
    const right=Math.min(widthReal,Math.max(area.access.right+25,x+240)),bottom=Math.min(win.getContentBounds().height,area.composer.bottom+4);
    return im.crop({x:Math.floor(x*scale),y:Math.floor(y*scale),width:Math.floor((right-x)*scale),height:Math.floor((bottom-y)*scale)}).toPNG().toString("base64");
   },{area,widthReal});
   await writeFile(resolve(".artifacts/paasta-access-motion-"+width+".png"),Buffer.from(out,"base64"));
   frames.push({width,...metric});
   await control.press("Escape");await menu.waitFor({state:"detached"});
 }
 console.log("PASS native Electron live access menu keyframes and viewport",frames);
}finally{
 await app?.close().catch(()=>{});await service.close();
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-motion-visual-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}
