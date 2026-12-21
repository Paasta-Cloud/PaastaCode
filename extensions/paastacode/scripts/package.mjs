import {cp,mkdir,mkdtemp,readFile,writeFile,copyFile,chmod,realpath,rm} from "node:fs/promises";
import {existsSync} from "node:fs";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {createRequire} from "node:module";
import {dirname,join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {assertVerifiedWindowsV2Engine,desktopPackageManifest,stageVerifiedWindowsV2Engine,usesPackagedWindowsV2} from "./package-engine.mjs";

const require=createRequire(import.meta.url),root=resolve(fileURLToPath(new URL("../",import.meta.url)));
const pkg=JSON.parse(await readFile(join(root,"package.json"),"utf8"));
const target=process.argv[2]||"portable",arch=process.arch,platform=process.platform;
if(!["desktop","vscode","portable"].includes(target))throw new Error("Unknown package target: "+target);
const stage=join(root,".artifacts/package"),dist=process.env.PAASTACODE_PACKAGE_OUTPUT?resolve(process.env.PAASTACODE_PACKAGE_OUTPUT):join(root,"dist");
await mkdir(stage,{recursive:true});await mkdir(dist,{recursive:true});
const stageRoot=await realpath(stage),client=await mkdtemp(join(stageRoot,"client-"));
const mode={target,platform,arch};
try{
// Rebuild only our known files into a fresh client so one target cannot inherit another engine.
if(usesPackagedWindowsV2(mode)){
  const source=process.env.PAASTACODE_WINDOWS_V2_BINARY||join(root,"engine-v2","opencode.exe");
  await stageVerifiedWindowsV2Engine({source,client});
}
const included=["bin","src","web","licenses","docs","paasta-cli","LICENSE","OPENCODE_LICENSE","THIRD_PARTY_NOTICES.md","README.md","API.md","CHANGELOG.md"];
for(const file of included)if(existsSync(join(root,file)))await cp(join(root,file),join(client,file),{recursive:true});
// Commercial font stays outside the MIT source tree; licensed distributors supply it.
const yekan=process.env.PAASTACODE_YEKAN_FONT||resolve(root,"../../public/fonts/yekan-bakh/yekan-bakh-variable.ttf");
if(process.env.PAASTACODE_YEKAN_FONT&&!existsSync(yekan))throw new Error("Publisher Yekan font path is invalid; refusing a release with a missing font");
if(existsSync(yekan))await copyFile(yekan,join(client,"web/fonts/YekanBakh.ttf"));
await writeFile(join(client,"package.json"),JSON.stringify(desktopPackageManifest(pkg,mode),null,2));
// Preserve driver assets outside node_modules (VSIX excludes dependency folders).
const browserPackages=new Map();
async function bundleBrowser(name,resolver,destination){
  let metadataPath;
  try{metadataPath=resolver.resolve(name+'/package.json');}catch(error){
    if(error.code!=='ERR_PACKAGE_PATH_NOT_EXPORTED')throw error;
    let directory=dirname(resolver.resolve(name));
    while(directory!==dirname(directory)&&!existsSync(join(directory,'package.json')))directory=dirname(directory);
    metadataPath=join(directory,'package.json');
  }
  const source=dirname(metadataPath),metadata=JSON.parse(await readFile(metadataPath,'utf8')),target=join(destination,...name.split('/'));
  if(browserPackages.has(name)){if(browserPackages.get(name)!==metadata.version)throw new Error('Conflicting browser dependency '+name);return;}browserPackages.set(name,metadata.version);
  await cp(source,target,{recursive:true,filter:file=>!file.slice(source.length).split(/[\\/]/).includes('node_modules')});
  const from=createRequire(metadataPath);
  for(const dependency of Object.keys(metadata.dependencies||{}))await bundleBrowser(dependency,from,destination);
}
await bundleBrowser('@playwright/mcp',require,join(client,'vendor/browser'));
await bundleVendor('proxy-chain','vendor/network.cjs');
async function bundleVendor(name,output,external=[]){
  const {build}=await import('esbuild');
  const bundle=await build({stdin:{contents:'module.exports = require('+JSON.stringify(name)+')',resolveDir:root,sourcefile:'vendor-entry.cjs'},bundle:true,platform:'node',format:'cjs',external,outfile:join(client,output),metafile:true,legalComments:'linked',nodePaths:process.env.NODE_PATH?.split(process.platform==='win32'?';':':')||[]});
  const licenses=new Set();
  for(const input of Object.keys(bundle.metafile.inputs).filter(name=>name.includes('node_modules'))){
    let directory=dirname(resolve(root,input));
    while(directory!==dirname(directory)&&!existsSync(join(directory,'package.json')))directory=dirname(directory);
    if(licenses.has(directory)||!existsSync(join(directory,'package.json')))continue;licenses.add(directory);
    const metadata=JSON.parse(await readFile(join(directory,'package.json'),'utf8'));
    const destination=join(client,'licenses',name,metadata.name.replaceAll('/','_'));await mkdir(destination,{recursive:true});
    for(const filename of ['LICENSE','LICENSE.txt','LICENSE.md','license','license.md','NOTICE','NOTICE.txt'])if(existsSync(join(directory,filename)))await copyFile(join(directory,filename),join(destination,filename));
  }
}
await mkdir(join(client,"engine"),{recursive:true});
if(!usesPackagedWindowsV2(mode)){
const engineMeta=require("opencode-ai/package.json"),engineRoot=dirname(require.resolve("opencode-ai/package.json"));
let engine=join(engineRoot,engineMeta.bin.opencode);
const bytes=await readFile(engine);
if(bytes.subarray(0,2).toString()==="#!"){
  const names=Object.keys(engineMeta.optionalDependencies||{}).filter(name=>name.startsWith("opencode-"+({win32:"windows",darwin:"darwin",linux:"linux"}[platform])+"-"+arch));
  const name=names.find(name=>!name.includes("baseline")&&!name.includes("musl"));
  if(!name)throw new Error("No pinned engine for this platform");
  engine=join(dirname(require.resolve(name+"/package.json")),"bin","opencode"+(platform==="win32"?".exe":""));
}
await copyFile(engine,join(client,"engine","opencode"+(platform==="win32"?".exe":"")));
if(platform!=="win32")await chmod(join(client,"engine/opencode"),0o755);
}
const run=(command,args,options={})=>{const result=spawnSync(command,args,{cwd:root,stdio:"inherit",...options});if(result.error)throw result.error;if(result.status!==0)throw new Error(command+" failed ("+result.status+")");};
const cliName="paasta-"+({win32:"windows",darwin:"darwin",linux:"linux"}[platform])+"-"+({x64:"amd64",arm64:"arm64"}[arch])+(platform==="win32"?".exe":"");
const cliBinary=join(client,"engine","paasta"+(platform==="win32"?".exe":""));
const localCli=resolve(root,"../../public/cli/latest",cliName);
const release=JSON.parse(await readFile(join(root,"src/paasta-cli-release.json"),"utf8"));
const builtCli=process.env.PAASTACODE_BUILT_CLI;
if(builtCli){
  const checksum=process.env.PAASTACODE_BUILT_CLI_SHA256||"", cli=await readFile(resolve(builtCli));
  if(!/^[a-f0-9]{64}$/.test(checksum)||createHash("sha256").update(cli).digest("hex")!==checksum)
    throw new Error("Source-built CLI failed its release checksum");
  if(platform!=="linux"||cli.length<64||cli.subarray(0,4).toString("hex")!=="7f454c46"||cli[4]!==2||cli[5]!==1||
     cli.readUInt16LE(18)!==({x64:62,arm64:183}[arch]))
    throw new Error("Source-built CLI does not match the Linux package architecture");
  await writeFile(cliBinary,cli);
}
else if(existsSync(localCli)&&createHash("sha256").update(await readFile(localCli)).digest("hex")===release.files[cliName])await copyFile(localCli,cliBinary);
else run("go",["build","-buildvcs=false","-trimpath","-ldflags=-s -w","-o",cliBinary,"."],{cwd:join(root,"paasta-cli"),env:{...process.env,CGO_ENABLED:"0",GOOS:{win32:"windows",darwin:"darwin",linux:"linux"}[platform],GOARCH:{x64:"amd64",arm64:"arm64"}[arch]}});
if(platform!=="win32")await chmod(cliBinary,0o755);
const portableName="PaastaCode-"+pkg.version+"-"+platform+"-"+arch;
const node=await realpath(process.execPath);
const license=join(dirname(node),"LICENSE");
async function bundleNode(destination){
  await mkdir(destination,{recursive:true});await copyFile(node,join(destination,platform==="win32"?"node.exe":"node"));
  if(platform!=="win32")await chmod(join(destination,"node"),0o755);
  try{await copyFile(license,join(destination,"NODE-LICENSE.txt"));}
  catch(error){
    if(error.code!=="ENOENT")throw error;
    const response=await fetch("https://raw.githubusercontent.com/nodejs/node/v"+process.versions.node+"/LICENSE");
    if(!response.ok)throw new Error("Pinned Node.js licence unavailable");
    await writeFile(join(destination,"NODE-LICENSE.txt"),await response.text());
  }
}
if(target==="desktop"){
  const {buildDesk}=await import("./build-desk.mjs");
  await buildDesk(join(root,"desktop"));
  for(const file of ["desk.bundle.js","desk.bundle.css","desk.bundle.js.LEGAL.txt","desk.bundle.css.LEGAL.txt"])
    if(existsSync(join(root,"desktop",file)))await copyFile(join(root,"desktop",file),join(client,"desktop",file));

  const voice=join(client,"vendor/voice");
  await mkdir(voice,{recursive:true});
  await copyFile(join(root,"desktop/voice.cjs"),join(voice,"voice.cjs"));
  browserPackages.clear();
  await bundleBrowser("@huggingface/transformers",require,join(voice,"deps"));
  for(const name of ["@img/sharp-"+platform+"-"+arch,"@img/sharp-libvips-"+platform+"-"+arch]){
    const source=join(root,"node_modules",name);
    if(existsSync(source))await cp(source,join(voice,"deps",name),{recursive:true});
  }

  const ptyRoot=join(root,"node_modules/node-pty"),native=join(client,"vendor/node-pty");
  const prebuilt="prebuilds/"+platform+"-"+arch;
  const nativeFolder=existsSync(join(ptyRoot,prebuilt,"pty.node"))?prebuilt:"build/Release";
  if(!existsSync(join(ptyRoot,nativeFolder,"pty.node")))
    throw new Error("Missing native node-pty for "+platform+"-"+arch+". Install release dependencies and build node-pty for this Electron target before packaging.");
  for(const file of ["package.json","lib","LICENSE",nativeFolder])
    await cp(join(ptyRoot,file),join(native,file),{recursive:true});
  if(platform!=="win32"&&existsSync(join(native,nativeFolder,"spawn-helper")))
    await chmod(join(native,nativeFolder,"spawn-helper"),0o755);
  const electronPath=require("electron");
  run(electronPath,["-e","require(process.argv[1])",native],{env:{...process.env,ELECTRON_RUN_AS_NODE:"1"}});
  await bundleVendor('electron-updater','desktop/updater-vendor.cjs',['electron']);
  const binary=require.resolve("electron-builder/cli.js");
  const env={...process.env};
  for(const key of ["CSC_LINK","CSC_KEY_PASSWORD","APPLE_ID","APPLE_APP_SPECIFIC_PASSWORD","APPLE_TEAM_ID"])if(!env[key])delete env[key];
  const builderArgs=[binary,"--config","desktop/builder.cjs","--config.directories.app="+client,"--config.directories.output="+dist,"--publish","never"];
  if(process.env.PAASTACODE_PACKAGE_DIR_ONLY==="1")builderArgs.push("--dir");
  if(process.env.PAASTACODE_ELECTRON_DIST)builderArgs.push("--config.electronDist="+resolve(process.env.PAASTACODE_ELECTRON_DIST));
  run(process.execPath,builderArgs,{env});
  if(usesPackagedWindowsV2(mode)){
    const installed=join(dist,"win-unpacked","resources","app.asar.unpacked");
    await assertVerifiedWindowsV2Engine(join(installed,"engine-v2","opencode.exe"));
    const manifest=JSON.parse(await readFile(join(installed,"package.json"),"utf8"));
    if(manifest.paastaDesktopEngine!==desktopPackageManifest(pkg,mode).paastaDesktopEngine||existsSync(join(installed,"engine","opencode.exe")))
      throw new Error("Windows x64 desktop package does not select exactly the verified V2 engine.");
  }
}else if(target==="vscode"){
  const extension=join(stage,"vscode");await mkdir(extension,{recursive:true});
  for(const file of ["extension.cjs","native-workbench.cjs","README.md","LICENSE"])await copyFile(join(root,"vscode",file),join(extension,file));
  await cp(join(root,"vscode/media"),join(extension,"media"),{recursive:true});
  // VS Code has its own numeric upgrade version; stripping beta suffixes would reuse 0.2.0 forever.
  const manifest=JSON.parse(await readFile(join(root,"vscode/package.json"),"utf8"));
  await writeFile(join(extension,"package.json"),JSON.stringify(manifest,null,2));
  await cp(client,join(extension,"client"),{recursive:true});await bundleNode(join(extension,"runtime"));
  const iconSrc=existsSync(join(root,"desktop/icon.png"))?join(root,"desktop/icon.png"):join(root,"web/icons/icon-512.png");
  if(existsSync(iconSrc))await copyFile(iconSrc,join(extension,"icon.png"));
  await writeFile(join(extension,".vscodeignore"),"**/.DS_Store\n**/Thumbs.db\n");
  const vsce=join(dirname(require.resolve("@vscode/vsce/package.json")),require("@vscode/vsce/package.json").bin.vsce);
  run(process.execPath,[vsce,"package","--no-dependencies","--allow-missing-repository","--target",({win32:"win32",darwin:"darwin",linux:"linux"}[platform])+"-"+arch,"--out",join(dist,portableName+".vsix")],{cwd:extension});
}else if(target==="portable"){
  const portable=join(stage,portableName);await mkdir(portable,{recursive:true});await cp(client,join(portable,"client"),{recursive:true});await bundleNode(join(portable,"runtime"));
  if(platform==="win32"){
    await writeFile(join(portable,"paastacode.cmd"),'@echo off\r\n"%~dp0runtime\\node.exe" "%~dp0client\\bin\\paastacode.mjs" %*\r\n');
    await writeFile(join(portable,"PaastaCode Web.cmd"),'@echo off\r\nset /p "PAASTACODE_FOLDER=Project folder: "\r\nif not defined PAASTACODE_FOLDER exit /b 1\r\n"%~dp0runtime\\node.exe" "%~dp0client\\bin\\paastacode.mjs" web "--workspace=%PAASTACODE_FOLDER%"\r\n');
    const archive=join(dist,portableName+".zip");
    run("powershell.exe",["-NoProfile","-NonInteractive","-Command","Compress-Archive -LiteralPath $env:PAASTACODE_PACKAGE_INPUT -DestinationPath $env:PAASTACODE_PACKAGE_OUTPUT -Force"],{env:{...process.env,PAASTACODE_PACKAGE_INPUT:portable,PAASTACODE_PACKAGE_OUTPUT:archive},windowsHide:true});
  }else{
    const launcher='#!/bin/sh\nroot=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)\nexec "$root/runtime/node" "$root/client/bin/paastacode.mjs" "$@"\n';
    await writeFile(join(portable,"paastacode"),launcher,{mode:0o755});run("tar",["-czf",join(dist,portableName+".tar.gz"),"-C",stage,portableName]);
  }
  const smoke=spawnSync(join(portable,"runtime",platform==="win32"?"node.exe":"node"),[join(portable,"client/bin/paastacode.mjs"),"--version"],{cwd:portable,encoding:"utf8"});
  if(smoke.status!==0||!smoke.stdout.includes(pkg.version))throw new Error("Portable version smoke failed");
}else throw new Error("Unknown package target: "+target);
console.log("PaastaCode "+target+" package ready for "+platform+"/"+arch);
}finally{
  const used=await realpath(client).catch(()=>null);
  if(used===client&&dirname(used)===stageRoot)await rm(used,{recursive:true,force:true,maxRetries:4,retryDelay:120});
}
