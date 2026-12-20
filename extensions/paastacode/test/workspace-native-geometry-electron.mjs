import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import assert from "node:assert/strict";
const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-dock-position-")));
const profile=join(root,"profile"),home=join(root,"state"),workspace=join(root,"Model UI Fixture");
for(const dir of [profile,home,workspace])await mkdir(dir);
await mkdir(".artifacts",{recursive:true});
await mkdir(join(workspace,"fixtureFolder"));
await writeFile(join(workspace,"alpha.txt"),"alpha native file");
await writeFile(join(workspace,"beta.txt"),"beta native file");
await writeFile(join(workspace,"code.ts"),'// fixture note\nconst greeting: string = "hello";\nconst count = 42;');
await writeFile(join(workspace,".gitignore"),"# Ignore note\n*.session\n!important.session\n.venv/");
await writeFile(join(workspace,"config.json"),'{"number":42,"ready":true}');
await writeFile(join(workspace,"fixtureFolder","nested.txt"),"nested native file");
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
 app=await electron.launch({executablePath:resolve("node_modules/electron/dist/electron.exe"),args:[".","--user-data-dir="+profile,"--workspace="+workspace],env:{...process.env,PAASTACODE_DESKTOP_HEADLESS_TEST:"1"}});
 let page;for(let i=0;i<120&&!page;i++){page=app.windows().find(candidate=>candidate.url().startsWith(service.url));if(!page)await new Promise(r=>setTimeout(r,100));}
 assert(page,"actual renderer");page.setDefaultTimeout(7500);
 await app.evaluate(({BrowserWindow})=>{const win=BrowserWindow.getAllWindows()[0];win.setMinimumSize(300,430);win.webContents.setBackgroundThrottling(false);});

 await page.locator("#prompt").waitFor();
 const setSize=async(width,height,zoom)=>{
   await app.evaluate(({BrowserWindow},{width,height,zoom})=>{
     const win=BrowserWindow.getAllWindows()[0];win.webContents.setZoomFactor(zoom);win.setContentSize(width,height);
   },{width,height,zoom});
   await page.waitForFunction(w=>Math.abs(innerWidth-w)<=2,Math.round(width/zoom));
 };
 const readRects=async()=>{
   const [ui,native]=await Promise.all([
     page.evaluate(()=>{
       const rect=sel=>document.querySelector(sel).getBoundingClientRect().toJSON();
       return {dock:rect("#desk-slot"),chat:rect(".workspace>main"),wide:innerWidth>=1240,narrow:innerWidth<=640};
     }),
     app.evaluate(({BrowserWindow})=>{
       const win=BrowserWindow.getAllWindows()[0],view=win.contentView.children.find(v=>v.webContents?.getURL()?.endsWith("/desk.html"));
       return view?{bounds:view.getBounds(),zoom:win.webContents.getZoomFactor()}:null;
     })
   ]);
   return {ui,native};
 };
 const aligned=async()=>{
   for(let i=0;i<60;i++){
     const {ui,native}=await readRects();
     if(native&&['x','y','width','height'].every(k=>Math.abs(ui.dock[k]*native.zoom-native.bounds[k])<=2)){
       if(ui.wide)assert(ui.chat.right<=ui.dock.left+2);
       else if(ui.narrow)assert(ui.dock.bottom<=ui.chat.top+2);
       else assert(ui.dock.right<=ui.chat.left+2);
       return ui.dock.x;
     }
     await new Promise(r=>setTimeout(r,80));
   }
   assert.fail(JSON.stringify(await readRects()));
 };
 await setSize(1800,850,1);
 await page.locator("#desktop-workspace-open").click();
 await page.locator("#desk-files").click();
 const first=await aligned();
 await page.evaluate(()=>document.body.classList.remove("show-rail"));
 const second=await aligned();
 assert(second>first+150,"position-only sidebar state should move native pane");
 await page.evaluate(()=>document.body.classList.add("show-rail"));
 assert.equal(await aligned(),first);
 for(const [w,h,z] of [[1800,920,1.25],[1060,730,1],[800,720,1],[390,720,1]]){await setSize(w,h,z);await aligned();}
 console.log("PASS actual Electron native dock position at 100%, 125%, sidebar toggle, and narrow widths.");
}finally{
 await app?.close().catch(()=>{});await service.close();
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-dock-position-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}
