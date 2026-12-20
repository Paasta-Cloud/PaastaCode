import {chromium} from "playwright";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
const files=new Map([["/farsify-billing-select.js","application/javascript"],["/farsify-billing-select.css","text/css"]]);
const server=createServer(async(req,res)=>{
 if(req.url==="/"){res.setHeader("Content-Type","text/html");return res.end(`<!doctype html><meta charset=utf-8><dialog><form><label for="deploy-billing">نوع پرداخت</label><select name="billing" id="deploy-billing"><option value="payg">ساعتی</option><option value="monthly">ماهانه</option></select></form></dialog><script type=module>import {mountBillingSelect} from "./farsify-billing-select.js"; document.querySelector("dialog").showModal(); window.events=[]; for(const type of ["input","change"])document.forms[0].addEventListener(type,e=>events.push(e.type)); mountBillingSelect(document.querySelector("select"));</script>`);}
 if(files.has(req.url)){res.setHeader("Content-Type",files.get(req.url));return res.end(await readFile("web"+req.url));}
 res.writeHead(404).end();
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
let browser;
try{
 browser=await chromium.launch({channel:"msedge",headless:true});
 const page=await browser.newPage({viewport:{width:320,height:680}});
 await page.goto("http://127.0.0.1:"+server.address().port);
 const combo=page.getByRole("combobox",{name:"نوع پرداخت"});
 await combo.waitFor();
 assert.equal(await page.locator("select").isHidden(),true);
 await combo.press("ArrowDown");await combo.press("End");await combo.press("Enter");
 assert.equal(await page.locator("#deploy-billing").inputValue(),"monthly");
 assert.deepEqual(await page.evaluate(()=>[...window.events,new FormData(document.forms[0]).get("billing")]),["input","change","monthly"]);
 await combo.press("ArrowDown");await combo.press("Escape");
 assert.equal(await page.locator("dialog").evaluate(node=>node.open),true);
 assert.equal(await combo.getAttribute("aria-expanded"),"false");
 await page.locator("select").evaluate(node=>{node.disabled=true;});
 await combo.locator("xpath=self::*[@disabled]").waitFor({timeout:3000});
 const fallback=await browser.newPage();
 await fallback.route("**/farsify-billing-select.css",route=>route.abort());
 await fallback.goto("http://127.0.0.1:"+server.address().port);
 assert.equal(await fallback.locator("#deploy-billing").isVisible(),true);
 console.log("Billing GlideSelect keyboard, form events/value, disabled, Escape, fallback OK");
}finally{await browser?.close();await new Promise(r=>server.close(r));}
