import {randomUUID} from "node:crypto";
import {spawnSync} from "node:child_process";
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
const {_electron}=createRequire(import.meta.url)("playwright");
const env={...process.env,PAASTACODE_HOME:join(qa,"account")};
delete env.PAASTACODE_DESKTOP_SMOKE;
delete env.ELECTRON_RUN_AS_NODE;
let application,launcher,closing,nativePid;
try{
  application=await _electron.launch({executablePath:binary,args:["--workspace="+qa,"--user-data-dir="+join(qa,"user-data"),...(process.env.CI?["--enable-unsafe-webgpu","--use-angle=swiftshader","--disable-dev-shm-usage"]:[])],env,timeout:60000});
  launcher=application.process();
  const page=await application.firstWindow({timeout:60000});
  await page.waitForLoadState("domcontentloaded",{timeout:60000});
  const actualVersion=await application.evaluate(({app})=>app.getVersion());
  if(actualVersion!==version)throw new Error("Desktop package version does not match the release being verified.");
  const result=await page.evaluate(async()=>{
    const nativeShell=!!document.getElementById("account-dialog");
    await document.fonts.load("16px Vazirmatn","پاستاکد");
    await document.fonts.load("16px Geist","PaastaCode");
    await document.fonts.ready;
    return {nativeShell,rtl:document.documentElement.dir,login:!!document.getElementById("login"),fonts:[...document.fonts].filter(font=>font.status==="loaded").map(font=>font.family.replaceAll('"',"")),desktop:!!window.paastacodeDesktop,updates:!!document.getElementById("updates-open")};
  });
  const requiredFont=result.nativeShell?"Vazirmatn":process.env.PAASTACODE_YEKAN_FONT?"YekanBakh":null;
  const loaded=requiredFont?result.fonts.includes(requiredFont):result.fonts.some(font=>["YekanBakh","Vazirmatn","Geist"].includes(font));
  if(result.rtl!=="rtl"||!result.login||!loaded||!result.desktop||!result.updates)throw new Error("Installed desktop direction, font, preload or update controls failed: "+JSON.stringify(result));
  if(result.nativeShell){
    // Capture the rendered workbench rather than the static shell while the engine starts.
    await page.locator('#account-dialog').waitFor({state:'visible',timeout:150000});
    await page.frameLocator('#workbench').getByRole('button',{name:'از اشتراک کدنویسی یا موجودی پرداخت به‌ازای مصرف پاستا استفاده کنید'}).waitFor({timeout:60000});
  }
  await mkdir(capture,{recursive:true});
  await page.screenshot({path:join(capture,"desktop.png")});
  const receipt=join(qa,"native-quit-"+randomUUID()+".json");
  nativePid=await application.evaluate(({app},{receipt})=>{
    app.once("quit",(_event,code)=>process.getBuiltinModule("fs").writeFileSync(receipt,JSON.stringify({pid:process.pid,code})));
    return process.pid;
  },{receipt});
  const windowClosed=page.waitForEvent("close",{timeout:30000});
  closing=application.close();
  closing.catch(()=>{});
  await windowClosed;
  let quit;
  const quitDeadline=Date.now()+30000;
  while(!quit&&Date.now()<quitDeadline){
    try{quit=JSON.parse(await readFile(receipt,"utf8"));}catch(error){if(error.code!=="ENOENT")throw error;}
    if(!quit)await new Promise(done=>setTimeout(done,100));
  }
  if(quit?.pid!==nativePid||quit.code!==0)throw new Error("Native desktop did not report a successful quit.");
const png=await readFile(join(capture,"desktop.png"));
if(png.subarray(0,8).toString("hex")!=="89504e470d0a1a0a"||(await stat(join(capture,"desktop.png"))).size<10000)throw new Error("Desktop capture missing or invalid");
console.log("Packaged desktop executed with an isolated profile; local font, direction and preload passed on "+process.platform+"/"+process.arch);
// Closing the actual packaged window must leave its shared workspace broker alive.
process.env.PAASTACODE_HOME=join(qa,"account");
const {readPrivate}=await import("../src/account.mjs"),{workspaceKey}=await import("../src/runtime.mjs");
const connection=await readPrivate(join(qa,"account","workspace-"+workspaceKey(qa)+".json"));
if(!connection?.daemon)throw new Error("Desktop did not start the independent workspace service");
const headers={Authorization:"Bearer "+connection.capability};
if(!(await fetch(connection.url+"/api/state",{headers})).ok)throw new Error("Closing the desktop stopped the shared workspace");
const {stopWorkspace}=await import("../src/workspace-service.mjs");await stopWorkspace(qa);

  console.log("Installed desktop window closed and the shared broker survived its native quit.");
}finally{
  // Release only this instrumented process tree, after assertions and broker QA.
  // On Windows Playwright launches Electron through a cmd.exe wrapper.
  if(nativePid||launcher?.exitCode===null){
    if(process.platform==="win32")spawnSync("taskkill",["/PID",String(nativePid||launcher.pid),"/T","/F"],{windowsHide:true,stdio:"ignore"});
    else launcher.kill("SIGKILL");
  }
  if(closing)await Promise.race([closing.catch(()=>{}),new Promise(done=>setTimeout(done,5000))]);
}
// The standalone driver has completed every assertion and released its QA processes.
// Playwright can retain inspector sockets after the Windows launcher has exited.
process.exit(0);
