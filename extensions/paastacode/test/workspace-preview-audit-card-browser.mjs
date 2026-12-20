import shape from "../src/preview-audit-shape.cjs";
import assert from "node:assert/strict";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {mkdtemp,realpath} from "node:fs/promises";
import {chromium} from "playwright";
const workspace=await realpath(await mkdtemp(join(tmpdir(),"paasta-audit-card-")));
process.env.PAASTACODE_HOME=join(workspace,"state");
const {startServer}=await import("../src/server.mjs");
const session={id:"ses_browsercards",title:"Browser cards fixture",directory:workspace};
const audit=Object.fromEntries(shape.countKeys.map((key,index)=>[key,index===0?37:key==="sampleLimitReached"?1:0]));
const metrics={code:"preview-check-ok",viewport:{width:390,height:540},horizontalOverflowPx:12,
 visibleElements:38,visibleControls:4,titled:true,audit};
const make=(id,data)=>({id,type:"tool",tool:"paasta_scope_preview_check",projectionOnly:true,
  state:{status:"completed",metadata:{previewCheck:data},output:"PRIVATE_TEST_SENTINEL"}});
const backend=(id,code,status)=>({id,type:"tool",tool:"paasta_scope_backend_preview",projectionOnly:true,
  state:{status,metadata:{backendPreview:{code,unsafe:"PRIVATE_TEST_SENTINEL"}},output:"PRIVATE_TEST_SENTINEL"}});
const messages=[{info:{id:"msg_user",role:"user"},parts:[{type:"text",text:"Synthetic QA fixture."}]},
 {info:{id:"msg_tools",role:"assistant"},parts:[make("audit",metrics),make("legacy",{...metrics,audit:undefined}),make("malformed",{...metrics,audit:{...audit,smallTargets:"PRIVATE_TEST_SENTINEL"}}),backend("backend-ok","backend-preview-visible","completed"),backend("backend-timeout","backend-preview-not-ready","error")]}];
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,opts={}){
 if(path==="/session")return opts.method==="POST"?session:[session];
 if(path==="/session/"+session.id)return session;
 if(path.endsWith("/message"))return messages;
 if(path==="/session/status")return {};
 return [];
}};
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
 async context(){return {account:{name:"Fixture",id:"fixture",tenantId:"test"},coding:{mode:"payg"},
 models:[{id:"fixture",name:"Fixture",supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,
 input_toman_per_million:10,output_toman_per_million:20}]};}};
const app=await startServer({account,runtime,workspace});
const browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined,headless:true});
const page=await browser.newPage({viewport:{width:1440,height:840},colorScheme:"dark"});page.setDefaultTimeout(7500);
try{
 await page.addInitScript(()=>localStorage.setItem("paastacode-locale","en"));
 await page.goto(app.launchUrl);await page.locator("#sessions button").first().click();
 const pane=page.locator('[data-tool="audit"]');await pane.waitFor({state:"attached"});
 const group=page.locator(".pc-tool-run[aria-expanded=false]");if(await group.count())await group.first().click();
 for(const id of ["audit","legacy","malformed","backend-ok","backend-timeout"]){
  const card=page.locator('[data-tool="'+id+'"]');
  await card.locator("summary").first().press("Enter");
  await card.locator(".pc-browser-result").waitFor();
 }
 const detail=pane.locator(".pc-preview-audit");assert.equal(await detail.getAttribute("open"),null);
 assert.equal(await detail.locator("dt").count(),30);
 assert.equal(await page.locator('[data-tool="legacy"] .pc-preview-audit').count(),0);
 assert.equal(await page.locator('[data-tool="malformed"] .pc-preview-audit').count(),0);
 for(const width of [320,390,1440]){
  await page.setViewportSize({width,height:840});
  if(await detail.getAttribute("open")===null)await detail.locator("summary").press("Enter");
  assert(await detail.getByText("37 px",{exact:true}).isVisible());
  assert.equal(await detail.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 }
 assert.match(await page.locator('[data-tool="backend-ok"]').innerText(),/Backend answered the HTTP readiness check/);
 assert.match(await page.locator('[data-tool="backend-timeout"]').innerText(),/did not confirm HTTP readiness/);
 assert.equal(await page.getByText("PRIVATE_TEST_SENTINEL",{exact:false}).count(),0);
 console.log("QA structural chat card: 30 labeled values, keyboard disclosure, legacy and malformed safe, 320/390/1440.");
}finally{await browser.close();await app.close();}
