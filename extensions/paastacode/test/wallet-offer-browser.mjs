import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {chromium} from "playwright";
import {exhaustedCredits} from "../web/wallet-offer.js";
const now=Date.now(),resetAt=new Date(now+72000).toISOString();
const usage={active:true,mode:"subscription",credits:{week:{total:500,remaining:0,resetAt}}};
assert.deepEqual(exhaustedCredits(usage,now),[{key:"week",resetAt}]);
for(const data of [{...usage,mode:"payg"},{...usage,credits:{week:{total:500,remaining:"0",resetAt}}},{...usage,credits:{burst:{total:500,remaining:0,resetAt}},quotas:{burst:{active:false}}},{active:true,mode:"subscription",quotas:{week:{remainingPercent:0}}}])assert.deepEqual(exhaustedCredits(data,now),[]);
assert.deepEqual(exhaustedCredits(usage,now+73000),[]);
const code=await readFile(new URL("../web/wallet-offer.js",import.meta.url));
let posts=0;
const server=createServer((req,res)=>{
 if(req.method!=="GET")posts++;
 if(req.url==="/wallet.js"){res.writeHead(200,{"content-type":"text/javascript"}).end(code);return;}
 res.writeHead(200,{"content-type":"text/html"}).end('<script type="module">import {createWalletOffer} from "/wallet.js";window.opened=0;window.update=createWalletOffer(()=>window.opened++);</script>');
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
let browser;
try{
 browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
 const page=await browser.newPage({viewport:{width:320,height:740}});
 await page.goto("http://127.0.0.1:"+server.address().port);
 await page.waitForFunction(()=>window.update);
 const update=d=>page.evaluate(q=>window.update("fixture",q),d);
 await update({active:true,mode:"subscription",quotas:{week:{remainingPercent:0}}});
 assert.equal(await page.locator("dialog").count(),0);
 await update(usage);const dialog=page.locator("#wallet-fallback[open]");
 await dialog.getByRole("button",{name:"فعلاً نه"}).click();
 await update(usage);assert.equal(await page.locator("dialog[open]").count(),0);assert.equal(await page.evaluate(()=>window.opened),0);
 await update({...usage,credits:{week:{total:500,remaining:2,resetAt}}});
 await update(usage);
 await dialog.getByRole("button",{name:"بررسی مصرف با کیف پول"}).click();
 assert.equal(await page.evaluate(()=>window.opened),1);assert.equal(posts,0);
 console.log("Exact verified exhaustion only; dismiss de-duplicates; opt-in opens settings only, no POST.");
}finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
