import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import assert from "node:assert/strict";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/farsify-sidebar-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const workspace=resolve(".artifacts/farsify-sidebar-"+process.pid);
await mkdir(workspace,{recursive:true});
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},models:[{id:"fixture",name:"Fixture",input_modalities:["text"],supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200}],features:{}}},async request(){throw Error("unexpected external call");}};
const sessions=[{id:"ses_one",title:"One fixture chat",directory:workspace},{id:"ses_two",title:"Two fixture chat",directory:workspace}];
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(route){if(route==="/session")return sessions;if(sessions.some(s=>"/session/"+s.id===route))return sessions.find(s=>"/session/"+s.id===route);return [];}};
let app=await startServer({workspace,auraCanary:false,account,runtime});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
 for(const width of [650,1440]){
   const page=await browser.newPage({viewport:{width,height:820},reducedMotion:width===650?"reduce":"no-preference"}),errors=[];
   page.setDefaultTimeout(7500);page.on("pageerror",error=>errors.push(String(error)));
   await page.addInitScript(()=>{window.paastacodeDesktop={nativeWorkspace:true,menu(){},layout(){},onDraft(){},onShortcut(){},async projects(){return [{folder:"current_fixture",name:"Current fixture",current:true}];}};});
   await page.goto(app.launchUrl);
   if(width===650)await page.locator("#desk-rail").click();
   const nav=page.locator("#rail nav.pc-rail-navigation"),upstream=nav.locator('[data-slot="bounce-sidebar"]');
   await upstream.waitFor();
   await page.waitForFunction(()=>document.querySelector("#agent-page-open")?.disabled===false);
   assert.equal(await upstream.locator('button[data-slot="bounce-sidebar-item"]').count(),2);
   assert.equal(await nav.locator('[data-app-link="project-switch"],[data-app-link="commands-open"]').count(),0);
   await page.locator("#rail #project-rail-folders .project-rail-folder").getByText("Current fixture",{exact:true}).waitFor();
   assert.equal(await page.locator("#media-studio-open").isVisible(),false);
   if(width===650)await page.locator("#desk-rail").click();
   await page.locator(".pa-header-menu button[aria-expanded]").click();
   await page.locator(".pa-header-menu").getByRole("button",{name:"فرمان‌ها",exact:true}).click();
   await page.locator("#commands").waitFor();
   await page.keyboard.press("Escape");
   if(width===650)await page.locator("#desk-rail").click();
   await upstream.getByRole("button",{name:"تیم‌ها",exact:true}).press("Enter");
   await page.locator("#agent-page").waitFor();
   const teams=upstream.locator('[data-app-link="agent-page-open"]');
   await teams.locator("..").locator('[data-active="true"]').waitFor({state:"attached"});
   if(width===650)await page.locator("#desk-rail").click();
   for(const theme of ["dark","light"]){
     await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);
     await page.waitForFunction(()=>{
       const active=document.querySelector('[data-app-link="agent-page-open"][data-active=true]');
       if(!active)return false;
       const context=document.createElement("canvas").getContext("2d");
       const css=getComputedStyle(active),fill=css.backgroundColor;
       context.fillStyle=fill;context.fillRect(0,0,1,1);
       const [r,g,b,a]=context.getImageData(0,0,1,1).data;
       return a===255&&Math.max(r,g,b)-Math.min(r,g,b)<19&&css.color===getComputedStyle(document.documentElement).getPropertyValue("--ink").trim().replace(/#([\da-f]{2})([\da-f]{2})([\da-f]{2})/i,(_,r,g,b)=>"rgb("+[r,g,b].map(n=>parseInt(n,16)).join(", ")+")");
     });
     await page.screenshot({path:".artifacts/farsify-sidebar-neutral-"+width+"-"+theme+".png",animations:"disabled"});
   }
   if(width===650)await page.locator("#desk-rail").click();
   await page.keyboard.press("Escape");
   await page.waitForFunction(()=>!document.querySelector(".pc-rail-navigation button[data-active=true]"));
   assert.equal(await upstream.locator(':scope > span[aria-hidden=true]').evaluate(el=>getComputedStyle(el).visibility),"hidden");
   if(width===650)await page.locator("#desk-rail").click();
   assert.equal(await nav.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
   assert.deepEqual(errors,[]);
   await page.screenshot({path:".artifacts/farsify-sidebar-"+width+".png",animations:"disabled"});
   await page.close();
 }
 console.log("Farsify sidebar navigation: original DOM, no duplicate project or command entries, header command palette, Teams and responsive rail at 650/1440");
}finally{await browser.close();await app.close();}
