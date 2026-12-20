import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,writeFile,readFile,realpath} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import assert from "node:assert/strict";
const root=await realpath(await mkdtemp(join(await realpath(tmpdir()),"paasta-wallpaper-test-")));
const profile=join(root,"profile"),home=join(root,"state");
const first=join(root,"Wallpaper First"),second=join(root,"Wallpaper Second");
for(const dir of [profile,home,first,second])await mkdir(dir);
await writeFile(join(profile,"workspace.json"),JSON.stringify({workspace:first,recent:[first]}));
await writeFile(join(profile,"first-launch-completed"),"1");
process.env.PAASTACODE_HOME=home;
delete process.env.PAASTACODE_DESKTOP_SMOKE;
const {startServer}=await import("../src/server.mjs");
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
 async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},
 models:[{id:"fixture",name:"Fixture",supported_parameters:["tools"],context_length:32000,max_output_tokens:4096}],features:{}};},
 async request(){throw Error("unexpected external call");}};
const runtime=()=>({url:"http://127.0.0.1:1",async start(){},async stop(){},async call(path){return path==="/session/status"?{}:[];}});
const service1=await startServer({workspace:first,account,runtime:runtime(),auraCanary:true,evolutionCanary:true});
let service2;
console.log("Started first isolated workspace");
let app;
async function launch(workspace,service){
 app=await electron.launch({executablePath:resolve("node_modules/electron/dist/electron.exe"),
  args:[".","--user-data-dir="+profile,"--workspace="+workspace],env:{...process.env,PAASTACODE_DESKTOP_HEADLESS_TEST:"1",PAASTACODE_AURA:"on",PAASTACODE_AURA_EVOLUTION:"on"}});
 let page;for(let i=0;i<120&&!page;i++){page=app.windows().find(candidate=>candidate.url().startsWith(service.url));if(!page)await new Promise(r=>setTimeout(r,100));}
 assert(page,"actual fixture launcher");page.setDefaultTimeout(10000);
 await page.locator("#composer").waitFor();console.log("Renderer ready: "+workspace.split(/[\\/]/).at(-1));
 return page;
}
const open=page=>page.locator("#sidebar-settings-open").evaluate(el=>el.click());
const prefs=join(profile,"chat-wallpaper.json");
async function closeTestApp(){
 const proc=app.process();let timer;
 try{await Promise.race([app.close(),new Promise(resolve=>{timer=setTimeout(()=>{if(proc.exitCode===null)proc.kill();resolve();},6500);})]);}
 finally{clearTimeout(timer);app=null;}
}
try{
 const original=await launch(first,service1);
 await open(original);
 await original.locator('.pc-wallpaper-settings input[type="file"]').setInputFiles(resolve("web/chat-wallpapers/branch-orbit-thumb.webp"));
 await original.waitForFunction(()=>document.documentElement.dataset.chatWallpaper==="custom");
 await original.locator(".pc-wallpaper-frost input").check();
 await original.locator("#sidebar-settings-back").click();
 await original.waitForFunction(()=>document.querySelector(".pc-chat-wallpaper img").naturalWidth===480);
 assert.equal(JSON.parse(await readFile(prefs,"utf8")).selected,"custom");
 console.log("First renderer persisted custom");
 await closeTestApp();
 service2=await startServer({workspace:second,account,runtime:runtime(),auraCanary:true,evolutionCanary:true});
 assert.notEqual(service1.url,service2.url);console.log("Started second isolated workspace");
 const reopened=await launch(second,service2);
 assert.equal(new URL(reopened.url()).origin,service2.url);
 await reopened.waitForFunction(()=>document.documentElement.dataset.chatWallpaper==="custom");
 await reopened.waitForFunction(()=>document.querySelector(".pc-chat-wallpaper img").naturalWidth===480);
 assert.equal(await reopened.locator(".pc-chat-wallpaper").getAttribute("data-frost"),"true");
 await open(reopened);
 await reopened.locator(".pc-wallpaper-files button").last().click();
 await reopened.waitForFunction(()=>!document.documentElement.dataset.chatWallpaper);
 assert.equal(await reopened.locator('[data-wallpaper="none"]').getAttribute("aria-pressed"),"true");
 console.log("PASS actual Windows Electron: private wallpaper, settings persisted across separate process and loopback origin, removal");
}finally{
 if(app)await closeTestApp();
 await service1.close();await service2?.close();
}
