import {spawn} from "node:child_process";
import {mkdir,readFile,realpath,stat} from "node:fs/promises";
import {existsSync} from "node:fs";
import {resolve,join,dirname} from "node:path";
import {smokeBrowser} from './smoke-browser.mjs';
import {openCodeV2Contract} from "../src/opencode-v2-contract.mjs";
import {assertVerifiedWindowsV2Engine} from "./package-engine.mjs";
const requestedQa=resolve(process.env.PAASTACODE_SMOKE_ROOT||".artifacts/desktop-installed-"+process.pid);
await mkdir(requestedQa,{recursive:true});
const qa=await realpath(requestedQa);
const capture=resolve(process.env.PAASTACODE_SMOKE_OUTPUT||join(qa,"capture"));
const version=process.env.PAASTACODE_EXPECT_VERSION||JSON.parse(await readFile(new URL("../package.json",import.meta.url),"utf8")).version;
const candidates=process.env.PAASTACODE_SMOKE_BINARY?[process.env.PAASTACODE_SMOKE_BINARY]:process.platform==="win32"?["dist/win-unpacked/PaastaCode.exe"]:process.platform==="darwin"?["dist/mac-arm64/PaastaCode.app/Contents/MacOS/PaastaCode","dist/mac/PaastaCode.app/Contents/MacOS/PaastaCode"]:["/opt/PaastaCode/paastacode","/opt/paastacode/paastacode"];
const binary=candidates.map(path=>resolve(path)).find(path=>existsSync(path));
if(!binary)throw new Error("Packaged desktop executable not found; Linux acceptance requires installing the built deb first.");
const resources=process.platform==='darwin'?join(dirname(binary),'../Resources'):join(dirname(binary),'resources');
// Historical installed releases predate the browser helper; the source release must always provide it.
const sourceVersion=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version;
if(version===sourceVersion||existsSync(join(resources,'app.asar.unpacked/bin/browser-mcp.cjs')))await smokeBrowser(binary,join(resources,'app.asar.unpacked'),qa);
const desktopParity=version===sourceVersion;
const workspaceParity=desktopParity&&process.env.PAASTACODE_ENGINE_SMOKE_ONLY!=="1";
const verifyV2=desktopParity&&process.platform===openCodeV2Contract.platform&&process.arch===openCodeV2Contract.architecture;
if(verifyV2){
  const unpacked=join(resources,"app.asar.unpacked");
  const manifest=JSON.parse(await readFile(join(unpacked,"package.json"),"utf8"));
  if(manifest.paastaDesktopEngine!==openCodeV2Contract.version||existsSync(join(unpacked,"engine","opencode.exe")))
    throw new Error("Windows desktop packaging must declare V2 and must not ship a silent legacy fallback.");
  await assertVerifiedWindowsV2Engine(join(unpacked,"engine-v2","opencode.exe"));
}
const env={...process.env,PAASTACODE_WORKSPACE_SMOKE:workspaceParity?"1":"0",PAASTACODE_HOME:join(qa,"account"),PAASTACODE_DESKTOP_SMOKE:"1",...(process.env.CI?{PAASTACODE_DESKTOP_VISIBLE_SMOKE:"1"}:{}),PAASTACODE_EXPECT_VERSION:version,PAASTACODE_SMOKE_OUTPUT:capture};
let output="",diagnostic="";
await new Promise((done,reject)=>{
  const child=spawn(binary,["--workspace="+qa,"--user-data-dir="+join(qa,"user-data")],{env,windowsHide:true,stdio:["ignore","pipe","pipe"]});
  const timeout=setTimeout(()=>{child.kill();reject(new Error("Packaged desktop did not finish its isolated acceptance check."));},90000);
  child.stdout.on("data",chunk=>{output=(output+chunk).slice(-8192);});
  child.stderr.on("data",chunk=>{diagnostic=(diagnostic+chunk).slice(-8192);});
  child.once("error",error=>{clearTimeout(timeout);reject(error);});
  child.once("exit",code=>{clearTimeout(timeout);if(code===0&&output.includes("PaastaCode desktop smoke passed")&&(!workspaceParity||output.includes("PaastaCode native workspace smoke passed")))done();else reject(new Error("Packaged desktop acceptance failed ("+code+"): "+diagnostic.replace(/paasta(?:_ai)?_[A-Za-z0-9_-]{43}/g,"[redacted]").replaceAll(qa,"[QA profile]")));});
});
const png=await readFile(join(capture,"desktop.png"));
if(png.subarray(0,8).toString("hex")!=="89504e470d0a1a0a"||(await stat(join(capture,"desktop.png"))).size<10000)throw new Error("Desktop capture missing or invalid");
console.log("Packaged desktop executed with an isolated profile; Persian RTL, local font, preload"+(workspaceParity?", real editor, native terminal and embedded browser":"")+" passed on "+process.platform+"/"+process.arch);
// Closing the actual packaged window must leave its shared workspace broker alive.
process.env.PAASTACODE_HOME=join(qa,"account");
const {readPrivate}=await import("../src/account.mjs"),{workspaceKey}=await import("../src/runtime.mjs");
const connection=await readPrivate(join(qa,"account","workspace-"+workspaceKey(qa)+".json"));
if(!connection?.daemon)throw new Error("Desktop did not start the independent workspace service");
const headers={Authorization:"Bearer "+connection.capability};
const {stopWorkspace}=await import("../src/workspace-service.mjs");
try{
  if(!(await fetch(connection.url+"/api/state",{headers})).ok)throw new Error("Closing the desktop stopped the shared workspace");
  if(verifyV2){
    const status=await fetch(connection.url+"/api/runtime",{headers});
    if(!status.ok||(await status.json()).engineVersion!==openCodeV2Contract.version)
      throw new Error("Isolated packaged workspace did not select authenticated OpenCode V2.");
    console.log("Verified bundled and selected OpenCode "+openCodeV2Contract.version+" (no legacy engine).");
  }
}finally{await stopWorkspace(qa);}
