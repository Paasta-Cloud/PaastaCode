import {chromium} from "playwright";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {catalog} from "../web/farsify-catalog-data.js";
const server=createServer(async(req,res)=>{
 if(req.url==="/"){res.writeHead(200,{"content-type":"text/html","content-security-policy":"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob: data:"});return res.end('<main id="catalog"></main><script type="module" src="/fixture.js"></script>');}
 if(req.url==="/fixture.js"){res.writeHead(200,{"content-type":"text/javascript"});return res.end('import {mountFarsifyCatalog} from "/farsify-catalog/index.js"; window.app=mountFarsifyCatalog(document.querySelector("main"));');}
 if(!/^\/farsify-catalog\/(?:chunks\/)?[\w-]+\.(?:js|css)$/.test(req.url)){res.writeHead(404);return res.end();}
 try{const data=await readFile("web"+req.url);res.writeHead(200,{"content-type":req.url.endsWith(".js")?"text/javascript":"text/css"});res.end(data);}catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port;
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
const issues=[];
try{
 for(const width of [320,1440]){
 const page=await browser.newPage({viewport:{width,height:900},reducedMotion:width===320?"reduce":"no-preference"});page.setDefaultTimeout(2500);
 const resources=[],errors=[];page.on("request",r=>resources.push(r.url()));page.on("pageerror",e=>errors.push(String(e)));
 await page.goto(origin);await page.locator(".pc-cols ul li").last().waitFor();
 assert.equal(await page.locator(".pc-cols ul li").count(),88);
 assert.equal(await page.locator(".pc-demo").count(),0);
 if(width===1440){
 for(const row of catalog.filter(r=>r.enabled)){
  try{
   await page.getByRole("searchbox").fill(row.slug);
   await page.locator(`[data-catalog-slug="${row.slug}"]>button`).click();
   await page.locator(".pc-demo").waitFor();
   await page.waitForFunction(()=>{const e=document.querySelector("#catalog")?.shadowRoot?.querySelector(".pc-demo");return e?.childElementCount>0&&!e.querySelector("[data-catalog-loading]");},{},{timeout:2200});
   if(await page.locator(".pc-demo [role=alert]").count())issues.push(row.slug+": error");
  }catch(e){issues.push(row.slug+": "+String(e).split("\n")[0]);}
 }
 }else{
 await page.getByRole("searchbox").fill("lattice-loader");await page.locator(".pc-cols li button").click();
 await page.locator(".lattice-loader").waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 }
 assert.equal(resources.filter(u=>!u.startsWith(origin)).length,0);
 if(errors.length)issues.push(...errors);
 await page.evaluate(()=>window.app.unmount());
 assert.equal(await page.locator(".pc-cat").count(),0);
 await page.close();
 }
 assert.deepEqual(issues,[]); console.log(JSON.stringify({issues,enabled:catalog.filter(x=>x.enabled).length}));
}finally{await browser.close();await new Promise(r=>server.close(r));}

