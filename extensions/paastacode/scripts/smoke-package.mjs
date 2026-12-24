import assert from "node:assert/strict";
import {spawn,spawnSync} from "node:child_process";
import {mkdtemp,realpath,rm,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {smokeBrowser} from './smoke-browser.mjs';
const packageMetadata=JSON.parse(await readFile(new URL("../package.json",import.meta.url),"utf8"));
const packageVersion=packageMetadata.version,engineVersion=packageMetadata.dependencies['@opencode/cli'];
const portableName="PaastaCode-"+packageVersion+"-"+process.platform+"-"+process.arch;
const extracted=process.argv[2]?null:await realpath(await mkdtemp(join(tmpdir(),"paastacode-archive-")));
const bundle=resolve(process.argv[2]||join(extracted,portableName));
const node=join(bundle,"runtime",process.platform==="win32"?"node.exe":"node");
const client=join(bundle,"client"),bin=join(client,"bin/paastacode.mjs");
const home=await realpath(await mkdtemp(join(tmpdir(),"paastacode-package-")));
process.env.PAASTACODE_HOME=home;
let child,stopWorkspace;
try{
  if(extracted){
    const tar=process.platform==="win32"?join(process.env.SystemRoot,"System32","tar.exe"):"tar";
    const archive=resolve("dist",portableName+(process.platform==="win32"?".zip":".tar.gz"));
    const unpack=spawnSync(tar,["-xf",archive,"-C",extracted],{encoding:"utf8"});
    assert.equal(unpack.status,0,unpack.stderr||"Portable archive extraction failed");
  }
  const {readPrivate}=await import(pathToFileURL(join(client,"src/account.mjs")).href);
  const {workspaceKey}=await import(pathToFileURL(join(client,"src/runtime.mjs")).href);
  ({stopWorkspace}=await import(pathToFileURL(join(client,"src/workspace-service.mjs")).href));
  assert((await readFile(join(client,'vendor/network.cjs'),'utf8')).length>0);
  const {startOutboundProxy}=await import(pathToFileURL(join(client,'src/outbound-proxy.mjs')).href);
  const proxy=await startOutboundProxy({enabled:true,url:'socks5://127.0.0.1:2080',username:'',password:''});await proxy.close();
  const {WorkspaceIntegrations}=await import(pathToFileURL(join(client,'src/integrations.mjs')).href);
  const integrations=new WorkspaceIntegrations(home,'package-fixture',{home});
  for(const name of ['ponytail','persian-writing','ui-ux-design'])await integrations.update({kind:'skill',action:'preset',name});
  assert.equal(Object.keys((await integrations.read()).skills).length,3);
  await smokeBrowser(node,client,home);
  const version=spawnSync(node,[bin,"--version"],{encoding:"utf8",cwd:home});assert.equal(version.status,0);assert.equal(version.stdout.trim(),'PaastaCode '+packageVersion);
  const engine=spawnSync(join(client,"engine",process.platform==="win32"?"opencode.exe":"opencode"),["--version"],{encoding:"utf8",cwd:home,timeout:30000});assert.equal(engine.status,0);assert.equal(engine.stdout.trim(),'opencode v'+engineVersion);
  const launcher=process.platform==="win32"?join(bundle,"paastacode.cmd"):join(bundle,"paastacode");
  const launch=spawnSync(launcher,["--version"],{encoding:"utf8",cwd:home,shell:process.platform==="win32"});assert.equal(launch.status,0);assert.equal(launch.stdout.trim(),'PaastaCode '+packageVersion);
  child=spawn(node,[bin,"web","--no-open","--workspace="+home],{cwd:home,env:{...process.env,PAASTACODE_HOME:home},stdio:["ignore","ignore","pipe"],windowsHide:true});child.stderr.resume();
  let connection;
  for(let i=0;i<50;i++){try{connection=await readPrivate(join(home,"workspace-"+workspaceKey(home)+".json"));if(connection)break;}catch{}await new Promise(r=>setTimeout(r,100));}
  assert(connection,"Installed web server must start without npm or a system Node.js");
  assert.equal((await fetch(connection.url+"/api/state")).status,401);
  const root=await fetch(connection.url);assert.equal(root.status,200);
  const html=await root.text();assert.match(html,/<html lang="en" dir="ltr"/);assert.match(html,/id="workbench"/);
  assert.equal((await fetch(connection.url+"/task-state.js")).status,404,"The removed legacy UI helper must not be served");
  const headers={Authorization:"Bearer "+connection.capability};
  const state=await fetch(connection.url+"/api/state",{headers});assert.equal(state.status,200);assert.equal((await state.json()).connected,false);
  const font=await fetch(connection.url+"/fonts/Geist.woff2");assert.equal(font.status,200);assert.equal(Buffer.from(await font.arrayBuffer()).subarray(0,4).toString(),"wOF2");
  const workbench=await fetch(connection.url+"/api/workbench",{headers});assert.equal(workbench.status,200);
  const {url}=await workbench.json();
  const native=await fetch(url);assert.equal(native.status,200);assert.match(await native.text(),/<title>PaastaCode<\/title>/);
  const catalog=await fetch(new URL("api/model",url));assert.equal(catalog.status,200);assert.deepEqual((await catalog.json()).data,[]);
  if(process.env.PAASTACODE_YEKAN_FONT){const yekan=await fetch(connection.url+"/fonts/YekanBakh.ttf");assert.equal(yekan.status,200,"Publisher package must serve Yekan");assert.deepEqual(Buffer.from(await yekan.arrayBuffer()),await readFile(process.env.PAASTACODE_YEKAN_FONT));}
  assert((await readFile(join(client,"licenses/Vazirmatn-OFL.txt"),"utf8")).includes("SIL OPEN FONT LICENSE"));
  await stopWorkspace(home);
  console.log("Installed portable web/CLI package smoke passed: bundled Node/engine, protected APIs, native workbench and local Geist font");
}finally{
  if(child&&stopWorkspace)await stopWorkspace(home).catch(()=>{});
  if(child&&child.exitCode===null){child.kill();await new Promise(r=>{child.once("exit",r);setTimeout(r,3000).unref();});}
  assert(home.startsWith(join(await realpath(tmpdir()),"paastacode-package-")));await rm(home,{recursive:true,force:true,maxRetries:10,retryDelay:300});
  if(extracted){assert(extracted.startsWith(join(await realpath(tmpdir()),"paastacode-archive-")));await rm(extracted,{recursive:true,force:true,maxRetries:10,retryDelay:300});}
}
