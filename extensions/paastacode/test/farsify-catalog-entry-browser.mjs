import assert from "node:assert/strict";
import {resolve} from "node:path";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/farsify-catalog-test-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},models:[{id:"fixture",name:"Fixture",input_modalities:["text"],supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200}],features:{}};},async request(){throw Error("unexpected external call");}};
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(){return [];}};
const app=await startServer({auraCanary:false,account,runtime});
const browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined,headless:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:840},reducedMotion:"reduce"}), requests=[];
 page.setDefaultTimeout(7500);
 page.on("request",r=>{if(r.url().includes("/farsify-catalog/"))requests.push(r.url());});
 await page.goto(app.launchUrl);
 await page.locator("#project-actions>summary").click();
 assert.equal(requests.length,0);
 await page.locator("#farsify-catalog-open").click();
 const panel=page.getByRole("dialog",{name:"کامپوننت‌های رابط"});
 const list=panel.getByRole("list",{name:"کامپوننت‌ها"});
 await list.getByRole("button").first().waitFor();
 assert.equal(await list.getByRole("button").count(),88);
 const chunksBefore=requests.filter(u=>u.includes("/chunks/")).length;
 await panel.getByRole("searchbox").fill("lattice");
 assert.equal(await list.getByRole("button").count(),1);
 await list.getByRole("button",{name:/Lattice Loader/}).click();
 await panel.locator(".pc-demo svg,.pc-demo [class*=lattice]").first().waitFor();
 assert(requests.filter(u=>u.includes("/chunks/")).length>chunksBefore);
 for(const width of [320,390,1440]){
   await page.setViewportSize({width,height:800});
   assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+2));
   if(process.env.PAASTACODE_VISUAL)await panel.screenshot({path:".artifacts/farsify-catalog-"+width+".png"});
 }
 await panel.getByRole("button",{name:"بستن",exact:true}).click();
 assert.equal(await panel.count(),0);
 assert.equal((await fetch(app.url+"/farsify-catalog/private.json")).status,404);
 console.log("PASS catalog from application menu: 88 entries, lazy preview, search, 320/390/1440, scoped assets.");
}finally{await browser.close();await app.close();}
