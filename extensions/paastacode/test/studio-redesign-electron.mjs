import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import assert from "node:assert/strict";
const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-studio-dock-")));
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


 const models=[
  {id:'google/gemini-2.5-flash-image:image',name:'Google: Nano Banana',kind:'image',params:{sizes:['1024x1024']},pricing:{known:true,unit:'image',tomanPerUnit:42}},
  {id:'recraft/recraft-v4.1-flash:image',name:'Recraft: Flash',kind:'image',params:{sizes:['1024x1024']},pricing:{known:true,unit:'image',tomanPerUnit:96}},
  {id:'openai/gpt-image-1:image',name:'OpenAI: GPT Image 1',kind:'image',params:{sizes:['1024x1024']},pricing:{known:false}},
  {id:'bytedance/seedance-2.0-mini:video',name:'ByteDance: Seedance 2 Mini',kind:'video',params:{durations:[5],resolutions:['720p']},pricing:{known:true,unit:'second',tomanPerUnit:30}},
  {id:'google/veo-3.1:video',name:'Google: Veo 3.1',kind:'video',params:{durations:[5],resolutions:['720p']},pricing:{known:true,unit:'second',tomanPerUnit:160}},
 ];
 let mutatingCharges=0,revision=0,projects=[];const api=[];
 await page.route('**/api/media-studio/**',async route=>{
   const name=new URL(route.request().url()).pathname.split('/').slice(3).join('/');
   api.push(name);
   if(route.request().method()==='POST'){
     if(name==='projects'){const data=route.request().postDataJSON(); assert.equal(data.revision,revision); projects=data.projects;revision++;}
     else if(name!=='quote')mutatingCharges++;
   }
   const data=name==='key'?{configured:true,source:'account'}:name==='catalog'?{authenticated:true,models}:name==='projects'?{revision,projects}:{jobs:[]};
   return route.fulfill({json:data});
 });
 await page.locator("#prompt").waitFor();
 async function resize(width,height){
   await app.evaluate(({BrowserWindow},{width,height})=>BrowserWindow.getAllWindows()[0].setContentSize(width,height),{width,height});
   await page.waitForFunction(w=>Math.abs(innerWidth-w)<=2,width);
 }
 await resize(1320,900);
 await page.locator("#media-studio-open").evaluate(el=>el.click());
 const studio=page.locator("#media-studio-page[open]");
 await studio.waitFor();
 const pickerButton=studio.locator('select[data-model-picker]');
 const dialog=page.locator('dialog.media-model-menu[open]');
 function fits(el){return el.scrollWidth<=el.clientWidth+1}
 async function openPicker(){
   await pickerButton.click();await dialog.waitFor();
   const text=await dialog.innerText();
   for(const category of [/ارزان/,/گران/,/اقتصادی/,/تولید محتوا/,/انیمه/,/سه[‌ ]?بعدی/,/واقع[‌ ]?گرایانه/])
      assert.match(text,category);
   await dialog.getByRole('searchbox').or(dialog.locator('input[type="search"]')).first().waitFor();
   assert(await dialog.evaluate(fits));
 }
 async function filter(mode,names){
   await dialog.locator('[data-media-use="'+mode+'"]').click();
   const rows=await dialog.locator('[data-media-choice]').allTextContents();
   assert.equal(rows.length,names.length,JSON.stringify(rows));for(const name of names)assert(rows.some(row=>row.includes(name)));
   if(["low","high","value"].includes(mode))assert(rows.every((row,i)=>row.includes(names[i])));
 }
 await pickerButton.locator('option[value="google/gemini-2.5-flash-image:image"]').waitFor({state:'attached'});
 assert(await studio.evaluate(fits));
 assert.equal(await studio.locator('.media-studio-layout').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),2);
 await page.screenshot({path:'.artifacts/studio-redesign-1320.png',timeout:4500}).catch(()=>{});
 await openPicker();
 await filter("low",["Nano Banana","Flash"]);
 await filter("high",["Flash","Nano Banana"]);
 await filter("value",["Nano Banana"]);
 await filter("anime",["Flash"]);
 await filter("all",["Nano Banana","Flash","GPT Image 1"]);
 await page.screenshot({path:'.artifacts/studio-picker-1320.png',timeout:4500}).catch(()=>{});
 await page.keyboard.press('Escape');
 await studio.getByRole('button',{name:'ویدیو',exact:true}).click();
 await pickerButton.locator('option[value="google/veo-3.1:video"]').waitFor({state:'attached'});
 await resize(390,760);
 assert(await studio.evaluate(fits));
 assert.equal(await studio.locator('.media-studio-layout').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),1);
 await openPicker();
 await filter("low",["Seedance 2 Mini","Veo 3.1"]);
 await filter("high",["Veo 3.1","Seedance 2 Mini"]);
 await filter("3d",["Seedance 2 Mini","Veo 3.1"]);
 await page.keyboard.press('Escape');
 assert.equal(mutatingCharges,0);assert(api.includes('catalog'));
 console.log("PASS actual Windows Electron Studio: image and video category UI, searchable selector, two columns to one, no writes.");
}finally{
 await app?.close().catch(()=>{});await service.close();
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-studio-dock-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}
