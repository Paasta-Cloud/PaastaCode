import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import assert from "node:assert/strict";
const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-directory-visual-")));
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
const history=[{info:{id:"msg_fixture_directory",role:"assistant",time:{created:10,completed:20}},parts:[
 {id:"prt_directory",type:"tool",tool:"read",state:{status:"completed",output:"fixture snapshot",input:{filePath:"C:/workspace/demo"},metadata:{display:{type:"directory",path:"C:/workspace/demo",entries:["src/","docs/","project_settings.example.json","index.ts","README.md","راهنما.md","long-"+"x".repeat(220)+".txt"],totalEntries:7}}}}
]}];
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(route,options){
 if(route==="/session")return options?.method==="POST"?sessions[0]:sessions;
 if(route==="/session/status")return {};
 if(route.endsWith("/message"))return history;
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
 await page.locator('#sessions button[data-session="ses_modelui"]').evaluate(el=>el.click());
 const card=page.locator('[data-tool=prt_directory]');
 const region=card.locator('.tool-read-output'),tree=card.locator('.pc-directory-file-tree');
 for(const width of [1200,390,320]){
   await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setContentSize(width,760),width);
   await page.waitForFunction(width=>Math.abs(innerWidth-width)<3,width);
   await card.locator("summary").press("Enter");await tree.waitFor({state:"attached"});
   assert.equal(await tree.locator("button:disabled").count(),7);
   assert.equal(await region.evaluate(el=>getComputedStyle(el).direction),"ltr");
   assert.equal(await card.locator(".tool-read-caption").evaluate(el=>getComputedStyle(el).direction),"rtl");
   assert(await region.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   if(width===1200){
    await app.evaluate(async({BrowserWindow})=>{await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true});});
    await page.waitForTimeout(300);
    const box=await card.boundingBox(),windowWidth=await page.evaluate(()=>innerWidth);
    const shot=await app.evaluate(async({BrowserWindow},{box,windowWidth})=>{
      const win=BrowserWindow.getAllWindows()[0],im=await win.webContents.capturePage(undefined,{stayHidden:true});
      const scale=im.getSize().width/windowWidth;
      const x=Math.floor(box.x*scale),y=Math.floor(box.y*scale);
      return im.crop({x,y,width:Math.floor(box.width*scale),height:Math.min(im.getSize().height-y,Math.floor(box.height*scale))}).toPNG().toString("base64");
    },{box,windowWidth});
    await writeFile(resolve(".artifacts/paasta-directory-ltr.png"),Buffer.from(shot,"base64"));
   }
   await card.locator("summary").press("Enter");await tree.waitFor({state:"detached"});
 }
 console.log("PASS native Electron FileTree: left-aligned contents, right-aligned card label, read-only, narrow fit");
}finally{
 await app?.close().catch(()=>{});await service.close();
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-directory-visual-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}
