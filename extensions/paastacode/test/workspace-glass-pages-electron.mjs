import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import assert from "node:assert/strict";
import {skillPresets} from "../src/integration-catalog.mjs";
const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-context-visual-")));
const profile=join(root,"profile"),home=join(root,"state"),workspace=join(root,"Model UI Fixture");
for(const dir of [profile,home,workspace])await mkdir(dir);
await mkdir(".artifacts",{recursive:true});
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
 let page;
 for(let i=0;i<120&&!page;i++){
  page=app.windows().find(candidate=>candidate.url().startsWith(service.url));
  if(!page)await new Promise(r=>setTimeout(r,100));
 }
 assert(page);page.setDefaultTimeout(7500);
 await app.evaluate(({BrowserWindow})=>{const win=BrowserWindow.getAllWindows()[0];win.setMinimumSize(300,580);win.webContents.setBackgroundThrottling(false);});
 await page.route("**/api/state",async route=>{
  const response=await route.fetch(),json=await response.json();
  json.features={...json.features,integrations:true,projectKnowledge:true};
  await route.fulfill({response,json});
 });
 const skills=[1,2].map(n=>({name:"synthetic-skill-"+n,description:"Fixture description",enabled:true}));
 await page.route("**/api/integrations",route=>route.fulfill({json:{catalog:{mcp:[],skills:skillPresets},proxy:{enabled:false,url:"http://127.0.0.1:2080"},servers:[],skills,browser:{enabled:false,status:"disabled"},workspaceTools:{names:["project_brief"]}}}));
 await page.route("**/api/knowledge",route=>route.fulfill({json:{content:"# Fixture project",revision:1,limit:16384}}));
 await page.route("**/api/account/overview",route=>route.fulfill({json:{name:"Fixture",balanceToman:0,mode:"payg"}}));
 await page.evaluate(()=>localStorage.setItem("paastacode-appearance",JSON.stringify({glass:"liquid"})));
 await page.reload();await page.locator("#prompt").waitFor();
 await page.waitForFunction(()=>document.documentElement.hasAttribute("data-liquid-lenses"));
 const paint=label=>page.locator(label).first().evaluate(el=>{const s=getComputedStyle(el);return {fill:s.backgroundColor,optics:s.backdropFilter,rim:s.boxShadow,kind:s.getPropertyValue("--pc-glass-treated").trim(),radius:s.borderTopLeftRadius};});
 const fit=el=>el.evaluate(n=>{const x=n.getBoundingClientRect();return x.left>=-1&&x.right<=innerWidth+1&&n.scrollWidth<=n.clientWidth+1});
 for(const width of [1200,390,320]){
  await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setContentSize(width,760),width);
  await page.waitForFunction(w=>Math.abs(innerWidth-w)<3,width);
  const desktopMenu=page.locator("#desktop-native-menu");
  await desktopMenu.locator("summary").click();
  await desktopMenu.locator("#app-menus .pc-vaso-host>[data-vaso]").waitFor();
  assert(await fit(desktopMenu.locator("#app-menus")));
  await page.keyboard.press("Escape");assert.equal(await desktopMenu.getAttribute("open"),null);
  const tools=page.locator("#tools-page[open]");
  await page.locator("#integrations-open").evaluate(el=>el.click());await tools.waitFor();
  await tools.locator("[data-skills]>.integration-row").first().waitFor();
  await tools.locator(".integration-discover > summary").evaluate(el=>el.click());
  const installed=tools.locator("[data-skills]>.integration-row"),ready=tools.locator(".skill-library-item");
  await ready.first().waitFor();
  for(const rows of [installed,ready]){
   assert(await fit(rows.first()));
   const style=await rows.first().evaluate(el=>{const s=getComputedStyle(el);return [s.borderTopLeftRadius,s.backgroundColor,s.backdropFilter];});
   assert.equal(style[0],"12px");assert.match(style[1],/\/ 0\.[1-9]/);assert.match(style[2],/blur\((?:1.45|3)px\)/);
   assert(await rows.evaluateAll(items=>items[1].getBoundingClientRect().top-items[0].getBoundingClientRect().bottom>=6));
  }
  assert(await fit(tools));assert.match((await paint("#tools-page>.dialog-heading")).optics,/blur\(/);
  if(width===1200)await page.screenshot({path:".artifacts/workspace-glass-skills.png",animations:"disabled"});
  await tools.locator("[data-close]").evaluate(el=>el.click());
  await page.locator("#knowledge-open").evaluate(el=>el.click());
  const knowledge=page.locator(".knowledge-dialog[open]");await knowledge.waitFor();
  assert(await fit(knowledge));
  assert.equal((await paint("#knowledge-content")).kind,"card");
  assert.match((await paint(".knowledge-dialog>.dialog-heading")).optics,/blur\(/);
  if(width===390)await page.screenshot({path:".artifacts/workspace-glass-knowledge-390.png",animations:"disabled"});
  await knowledge.locator(".dialog-heading>button").evaluate(el=>el.click());
  await page.locator("#billing-open").evaluate(el=>el.click());
  const account=page.locator("#account-overview[open]");await account.waitFor();
  const actions=account.locator(".dialog-heading>.dialog-actions");
  assert.deepEqual(await actions.evaluate(el=>{const s=getComputedStyle(el);return [s.borderTopWidth,s.paddingTop]}),["0px","0px"]);
  assert(await fit(actions));assert(await fit(account));
  await actions.locator("button").last().evaluate(el=>el.click());
 }
 await page.evaluate(()=>document.documentElement.dataset.prefGlass="plain");
 await page.locator("#billing-open").evaluate(el=>el.click());
 const actions=page.locator("#account-overview[open] .dialog-heading>.dialog-actions");await actions.waitFor();
 assert.equal(await actions.evaluate(el=>getComputedStyle(el).borderTopWidth),"0px");
 console.log("PASS Windows Electron: glass installed/ready skills, project knowledge, caption menu, billing header line removed in both themes (1200/390/320)");
}finally{
 await app?.close().catch(()=>{});await service.close();
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-context-visual-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}
