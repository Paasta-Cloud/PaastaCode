import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,realpath} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomBytes} from "node:crypto";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";

const work=await realpath(await mkdtemp(join(tmpdir(),"paasta-stale-runtime-")));
process.env.PAASTACODE_HOME=join(work,"no-account");
const {stateHome,writePrivate}=await import("../src/account.mjs");
const {workspaceKey}=await import("../src/runtime.mjs");
const {connectWorkspace,stopWorkspace}=await import("../src/workspace-service.mjs");
const {runtimeRevision}=await import("../src/runtime-revision.mjs");
const capability=randomBytes(32).toString("base64url");
const calls=[];
let busy=true;
const legacy=createServer((req,res)=>{
  assert.equal(req.headers.authorization,"Bearer "+capability);
  calls.push(req.url);res.setHeader("Content-Type","application/json");
  if(req.url==="/api/runtime"){res.writeHead(400);res.end("{}");return;}
  if(req.url==="/api/update/prepare"&&busy){res.writeHead(400);res.end(JSON.stringify({error:"در حال کار"}));return;}
  if(req.url==="/api/shutdown")res.once("finish",()=>legacy.close());
  res.end(JSON.stringify({ok:true}));
});
await new Promise(resolve=>legacy.listen(0,"127.0.0.1",resolve));
const url="http://127.0.0.1:"+legacy.address().port;
await writePrivate(join(stateHome,"workspace-"+workspaceKey(work)+".json"),{url,capability,workspace:work,version:"0.2.0-beta.26",runtimeRoot:fileURLToPath(new URL("../",import.meta.url))});
let browser;
try{
  const old=await connectWorkspace({workspace:work});assert.equal(old.url,url);assert.equal(old.outdated,true);
  assert(!calls.includes("/api/shutdown"));
  busy=false;
  const newer=await connectWorkspace({workspace:work});
  assert.notEqual(newer.url,url);assert(calls.includes("/api/shutdown"));
  assert.equal(newer.revision,await runtimeRevision());
  const reused=await connectWorkspace({workspace:work});assert.equal(reused.url,newer.url);
  for(const path of ["/agent-teams.js","/chat-mentions.js","/chat-format.js","/sidebar-pages.js","/account-overview.js"]){
    const r=await fetch(newer.url+path);assert.equal(r.status,200,path);assert.match(r.headers.get("Content-Type"),/javascript/);
  }
  browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined,headless:true});
  const page=await browser.newPage({viewport:{width:1360,height:900}}),errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  const launch=new URL(newer.launchUrl);launch.searchParams.set("preview","1");await page.goto(launch.href);
  await page.waitForFunction(()=>document.body.dataset.firstLaunch!=="boot");
  const skip=page.locator("#first-launch-skip");if(await skip.isVisible())await skip.click();
  await page.locator("#onboarding").waitFor();
  await page.locator("#studio-start").click();
  await page.locator("#media-studio-page.sidebar-page[open]").waitFor();
  await page.locator("#media-studio-back").click();
  await page.locator("#login").waitFor();
  assert.equal(await page.locator("#local-preview,#studio").count(),0);
  assert.deepEqual(errors,[]);
  console.log("Legacy 400 bridge detected; busy service preserved; idle bridge replaced; all asset modules and actual guest buttons verified.");
}finally{await browser?.close();await stopWorkspace(work).catch(()=>{});legacy.closeAllConnections();legacy.close();}

