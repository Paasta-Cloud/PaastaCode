import {chromium} from "playwright";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
const files=new Map([["/farsify-model-tabs.js","application/javascript"],["/farsify-model-tabs.css","text/css"]]);
const server=createServer(async(req,res)=>{
 if(req.url==="/"){res.setHeader("Content-Type","text/html");return res.end(`<!doctype html><meta charset=utf-8><dialog class="picker pa-model-shell" dir="rtl"><nav><button data-panel="models">انتخاب مدل</button><button data-panel="rates">تعرفه</button><button data-panel="estimate">برآورد</button></nav><input type="search"></dialog><script type=module>import {mountModelTabs} from "./farsify-model-tabs.js"; document.querySelector("dialog").showModal(); window.active="models"; window.ui=await mountModelTabs(document.querySelector("nav"),()=>window.active,id=>{window.active=id;window.ui.update()});</script>`);}
 if(files.has(req.url)){res.setHeader("Content-Type",files.get(req.url));return res.end(await readFile("web"+req.url));}
 res.writeHead(404).end();
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
let browser;
try{
 browser=await chromium.launch({channel:"msedge",headless:true});
 const page=await browser.newPage({viewport:{width:320,height:680},reducedMotion:"reduce"});
 const url="http://127.0.0.1:"+server.address().port;
 await page.goto(url);
 const rates=page.getByRole("button",{name:"تعرفه"});
 await page.locator(".pa-model-original-tabs").waitFor();
 assert.equal(await rates.count(),1);
 await rates.press("Enter");
 await page.locator('.pa-model-original-tabs button[aria-pressed=true][aria-label="تعرفه"]').waitFor();
 assert.equal(await page.evaluate(()=>window.active),"rates");
 assert.equal(await page.locator("input").isVisible(),true);
 await page.evaluate(()=>window.ui.unmount());
 assert.equal(await page.locator("nav button[data-panel=rates]").isVisible(),true);
 const fallback=await browser.newPage();
 await fallback.route("**/farsify-model-tabs.css",route=>route.abort());
 await fallback.goto(url);
 assert.equal(await fallback.locator("nav button[data-panel=rates]").isVisible(),true);
 console.log("Model tabs keyboard, controlled selection, search availability, cleanup and native fallback OK");
}finally{await browser?.close();await new Promise(r=>server.close(r));}
