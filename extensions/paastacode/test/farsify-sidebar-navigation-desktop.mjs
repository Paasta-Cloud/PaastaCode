import {mkdir} from "node:fs/promises";
import {resolve,join} from "node:path";
import assert from "node:assert/strict";
import {_electron as electron} from "playwright";
const base=resolve(".artifacts/farsify-sidebar-desktop-"+process.pid);
const workspace=join(base,"workspace"),home=join(base,"home");
await mkdir(workspace,{recursive:true});
process.env.PAASTACODE_HOME=home;
const desktop=await electron.launch({executablePath:resolve("node_modules/electron/dist/electron.exe"),
 timeout:18000,args:[".","--workspace="+workspace,"--user-data-dir="+join(base,"profile")],env:{...process.env,PAASTACODE_HOME:home}});
try{
 console.log("Electron launched"); let page;
 for(const end=Date.now()+22000;Date.now()<end&&!page;){
  page=desktop.windows().find(window=>/^http:\/\/127\.0\.0\.1:/.test(window.url()));
  if(!page)await new Promise(resolve=>setTimeout(resolve,150));
 }
 assert(page,"Workbench window not found: "+desktop.windows().map(window=>window.url()).join(","));
 page.on("pageerror",error=>console.error("Renderer:",error.message));
 page.setDefaultTimeout(15000);
 await page.locator("#first-launch-skip").click();
 await desktop.evaluate(({BrowserWindow})=>{
  const window=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().startsWith("http://127.0.0.1:"));
  window.setSize(1380,860);
 });

 const nav=page.locator("#rail nav.pc-rail-navigation [data-slot=bounce-sidebar]");
 await nav.waitFor({state:"attached"}); console.log("Original sidebar rendered");
 if(!await nav.isVisible())await page.locator("#desk-rail").click();
 await nav.waitFor();
 assert.equal(await nav.locator('[data-app-link="project-switch"],[data-app-link="commands-open"]').count(),0);
 const folder=page.locator("#project-rail-folders button").first();await folder.waitFor();
 if(await page.locator("#rail").evaluate(el=>el.classList.contains("open")))await page.locator("#desk-rail").click();
 const header=page.locator(".pa-header-menu");
 await header.locator("button[aria-expanded]").click();
 await header.getByRole("button",{name:"پروژه‌ها",exact:true}).click();
 await page.waitForFunction(()=>document.activeElement?.classList.contains("project-rail-folder"));
 if(await page.locator("#rail").evaluate(el=>el.classList.contains("open")))await page.locator("#desk-rail").click();
 await page.keyboard.press("Control+k");await page.locator("#commands").waitFor();
 await page.keyboard.press("Escape");await page.locator("#commands").waitFor({state:"hidden"});
 await page.screenshot({path:join(base,"desktop.png")});
 console.log("PaastaCode.cmd equivalent native Electron executable: original sidebar and real project bridge passed");
}catch(error){console.error(error);throw error;}finally{
 await Promise.race([desktop.close(),new Promise(resolve=>setTimeout(resolve,3000))]);
 const {stopWorkspace}=await import("../src/workspace-service.mjs");await stopWorkspace(workspace).catch(()=>{});
}


