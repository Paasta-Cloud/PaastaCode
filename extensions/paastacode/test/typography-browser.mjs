import assert from "node:assert/strict";
import {mkdtemp} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=await mkdtemp(join(tmpdir(),"paasta-type-"));
const {startServer}=await import("../src/server.mjs");
const account={origin:"https://fixture.invalid",credentials:{token:"fixture",aiKey:"fixture"},async context(){return{account:{id:"typed",tenantId:"test"},models:[{id:"fixture",supported_parameters:["tools"]}]}}};
const runtime={url:null,async start(){this.url="http://127.0.0.1:1"},async stop(){},async call(path){return path.includes("/status")?{}:[]}};
const app=await startServer({account,runtime});
const browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined});
try{
 const page=await browser.newPage({viewport:{width:1440,height:840}}),failures=[];
 page.on("pageerror",error=>failures.push(error.message));
 const failedFonts=[];
 page.on("response",response=>{if(response.url().includes("/fonts/")&&!response.ok())failedFonts.push(response.url())});
 await page.goto(app.launchUrl);
 await page.locator("#prompt").waitFor();
 await page.evaluate(async()=>{
  const example=document.createElement("article");
  example.className="message";
  example.innerHTML='<div class="chat-markdown"><p>\u0645\u062a\u0646 \u0641\u0627\u0631\u0633\u06cc <span lang="en">PaastaCode</span></p><div class="chat-code-box"><pre><code>const value = 42;</code></pre></div></div>';
  document.querySelector("#messages").append(example);
  await document.fonts.ready;
 });
 const metrics=()=>page.evaluate(()=>{
  const style=el=>getComputedStyle(document.querySelector(el));
  return {body:style("body").fontFamily,fa:style(".chat-markdown").fontFamily,en:style(".chat-markdown [lang=en]").fontFamily,
  code:style(".chat-markdown code").fontFamily,reading:parseFloat(style(".chat-markdown").fontSize),composer:parseFloat(style("#prompt").fontSize),
  rail:parseFloat(style("#sidebar-settings-open").fontSize),fonts:[...document.fonts].filter(font=>font.status==="loaded").map(font=>font.family),width:document.documentElement.scrollWidth,viewport:innerWidth};
 });
 for(const width of [1440,390,320]){
  await page.setViewportSize({width,height:840});
  const m=await metrics();
  assert(m.body.startsWith("Vazirmatn")&&m.fa.startsWith("Vazirmatn")&&m.en.startsWith("Geist")&&m.code.startsWith("Consolas"),JSON.stringify(m));
  assert(m.fonts.includes("Vazirmatn")&&m.fonts.includes("Geist"));
  assert.equal(m.reading,16);assert.equal(m.composer,16);assert.equal(m.rail,14);assert(m.width<=m.viewport);
 }
 await page.locator("#menu").click();
 await page.locator("#sidebar-settings-open").click();
 await page.locator("#appearance-text-large").click();
 assert.equal((await metrics()).composer,18);
 await page.locator("#appearance-text-larger").click();
 assert.equal((await metrics()).composer,20);
 await page.locator("#appearance-reset").click();
 assert.equal((await metrics()).composer,16);
 assert.deepEqual(failures,[]);assert.deepEqual(failedFonts,[]);
 console.log("Bundled Vazirmatn and Geist load; 16px Persian reading and 18/20px settings; no overflow at 320/390/1440.");
}finally{await browser.close();await app.close();}
