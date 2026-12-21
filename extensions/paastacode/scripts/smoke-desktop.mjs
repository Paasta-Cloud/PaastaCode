import {spawn} from "node:child_process";
import {createRequire} from "node:module";
import {mkdir,readFile,stat} from "node:fs/promises";
import {existsSync} from "node:fs";
import {resolve,join,dirname} from "node:path";
import {smokeBrowser} from './smoke-browser.mjs';
const qa=resolve(process.env.PAASTACODE_SMOKE_ROOT||".artifacts/desktop-installed-"+process.pid);
const capture=resolve(process.env.PAASTACODE_SMOKE_OUTPUT||join(qa,"capture"));
const version=process.env.PAASTACODE_EXPECT_VERSION||JSON.parse(await readFile(new URL("../package.json",import.meta.url),"utf8")).version;
await mkdir(qa,{recursive:true});
const candidates=process.env.PAASTACODE_SMOKE_BINARY?[process.env.PAASTACODE_SMOKE_BINARY]:process.platform==="win32"?["dist/win-unpacked/PaastaCode.exe"]:process.platform==="darwin"?["dist/mac-arm64/PaastaCode.app/Contents/MacOS/PaastaCode","dist/mac/PaastaCode.app/Contents/MacOS/PaastaCode"]:["/opt/PaastaCode/paastacode","/opt/paastacode/paastacode"];
const binary=candidates.map(path=>resolve(path)).find(path=>existsSync(path));
if(!binary)throw new Error("Packaged desktop executable not found; Linux acceptance requires installing the built deb first.");
const resources=process.platform==='darwin'?join(dirname(binary),'../Resources'):join(dirname(binary),'resources');
// Historical installed releases predate the browser helper; the source release must always provide it.
const sourceVersion=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version;
if(version===sourceVersion||existsSync(join(resources,'app.asar.unpacked/bin/browser-mcp.cjs')))await smokeBrowser(binary,join(resources,'app.asar.unpacked'),qa);
const {chromium}=createRequire(import.meta.url)("playwright");
const env={...process.env,PAASTACODE_HOME:join(qa,"account")};
delete env.PAASTACODE_DESKTOP_SMOKE;
delete env.ELECTRON_RUN_AS_NODE;
const child=spawn(binary,["--workspace="+qa,"--user-data-dir="+join(qa,"user-data"),"--remote-debugging-port=0",...(process.env.CI?["--disable-gpu","--disable-dev-shm-usage"]:[])],{env,windowsHide:true,stdio:["ignore","ignore","pipe"]});
child.stderr.resume();
let launchError,browser;
child.once("error",error=>{launchError=error;});
try{
  const deadline=Date.now()+60000;
  let port;
  while(Date.now()<deadline&&!port){
    if(launchError)throw launchError;
    if(child.exitCode!==null)throw new Error("Packaged desktop exited before opening its window.");
    try{port=Number((await readFile(join(qa,"user-data","DevToolsActivePort"),"utf8")).split("\n")[0]);}catch(error){if(error.code!=="ENOENT")throw error;}
    if(!port)await new Promise(done=>setTimeout(done,100));
  }
  if(!Number.isInteger(port)||port<1||port>65535)throw new Error("Packaged desktop did not expose its isolated acceptance port.");
  browser=await chromium.connectOverCDP("http://127.0.0.1:"+port,{timeout:60000});
  const context=browser.contexts()[0];
  const page=context.pages()[0]||await context.waitForEvent("page",{timeout:60000});
  await page.waitForLoadState("domcontentloaded",{timeout:60000});
  await page.waitForFunction(()=>!!window.paastacodeDesktop);
  const actualVersion=await page.evaluate(async()=>(await window.paastacodeDesktop.update("state")).version);
  if(actualVersion!==version)throw new Error("Desktop package version does not match the release being verified.");
  const result=await page.evaluate(async()=>{
    await document.fonts.load("16px Vazirmatn","پاستاکد");
    await document.fonts.ready;
    return {rtl:document.documentElement.dir,login:!!document.getElementById("login"),fonts:[...document.fonts].filter(font=>font.status==="loaded").map(font=>font.family.replaceAll('"',"")),desktop:!!window.paastacodeDesktop,updates:!!document.getElementById("updates-open")};
  });
  const requiredFont=process.env.PAASTACODE_YEKAN_FONT?"YekanBakh":null;
  const loaded=requiredFont?result.fonts.includes(requiredFont):result.fonts.some(font=>["YekanBakh","Vazirmatn"].includes(font));
  if(result.rtl!=="rtl"||!result.login||!loaded||!result.desktop||!result.updates)throw new Error("Installed desktop RTL, font, preload or update controls failed.");
  await mkdir(capture,{recursive:true});
  await page.screenshot({path:join(capture,"desktop.png")});
  const exited=new Promise((done,reject)=>{
    const timer=setTimeout(()=>reject(new Error("Packaged desktop did not quit after closing.")),30000);
    child.once("exit",code=>{clearTimeout(timer);code===0?done():reject(new Error("Packaged desktop exited with code "+code));});
  });
  const cdp=await browser.newBrowserCDPSession();
  void cdp.send("Browser.close").catch(()=>{});
  await exited;
}finally{
  if(child.exitCode===null)child.kill();
  await browser?.close().catch(()=>{});
}
const png=await readFile(join(capture,"desktop.png"));
if(png.subarray(0,8).toString("hex")!=="89504e470d0a1a0a"||(await stat(join(capture,"desktop.png"))).size<10000)throw new Error("Desktop capture missing or invalid");
console.log("Packaged desktop executed with an isolated profile; Persian RTL, local font and preload passed on "+process.platform+"/"+process.arch);
// Closing the actual packaged window must leave its shared workspace broker alive.
process.env.PAASTACODE_HOME=join(qa,"account");
const {readPrivate}=await import("../src/account.mjs"),{workspaceKey}=await import("../src/runtime.mjs");
const connection=await readPrivate(join(qa,"account","workspace-"+workspaceKey(qa)+".json"));
if(!connection?.daemon)throw new Error("Desktop did not start the independent workspace service");
const headers={Authorization:"Bearer "+connection.capability};
if(!(await fetch(connection.url+"/api/state",{headers})).ok)throw new Error("Closing the desktop stopped the shared workspace");
const {stopWorkspace}=await import("../src/workspace-service.mjs");await stopWorkspace(qa);
