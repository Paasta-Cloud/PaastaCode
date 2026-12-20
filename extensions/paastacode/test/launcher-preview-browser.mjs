import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,readFile,realpath} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {chromium} from "playwright";

const work=await realpath(await mkdtemp(join(tmpdir(),"paasta-preview-")));
process.env.PAASTACODE_HOME=join(work,"fixture-state");
const {startServer}=await import("../src/server.mjs");
const {PaastaAccount,writePrivate}=await import("../src/account.mjs");
let writes=0, reads=0;
const fixture=createServer((req,res)=>{
  res.setHeader("Content-Type","application/json");
  if(req.method!=="GET"){writes++;res.writeHead(400);res.end("{}");return;}
  if(req.url!=="/api/paastacode/connection"||req.headers.authorization!=="Bearer fixture-token"){res.writeHead(401);res.end("{}");return;}
  reads++;res.end(JSON.stringify({account:{id:"synthetic",tenantId:"test",name:"حساب تست"},models:[],coding:{active:false,mode:"paused",canConnectWithoutLimit:false}}));
});
await new Promise(resolve=>fixture.listen(0,"127.0.0.1",resolve));
const origin="http://127.0.0.1:"+fixture.address().port;
const browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined,headless:true});
let app;
try{
  const path=new PaastaAccount(origin).path;
  const launcher=await readFile(new URL("../PaastaCode.cmd",import.meta.url),"utf8");
  assert.doesNotMatch(launcher,/--preview/);
  const page=await browser.newPage({viewport:{width:360,height:800}});
  const failures=[];let popups=0;
  page.on("pageerror",error=>failures.push(error.message));page.on("popup",()=>popups++);
  for(let boot=0;boot<3;boot++){
    if(boot===1)await writePrivate(path,{origin,token:"fixture-token"});
    const account=await new PaastaAccount(origin).load();
    app=await startServer({workspace:work,account});
    const url=new URL(app.launchUrl);url.searchParams.set("preview","1");await page.goto(url.href);
    const setup=page.locator("#first-launch");
    if(boot===0){
      await setup.locator("#first-launch-next").waitFor();
      assert.equal(await page.locator(".workspace").isVisible(),false);
      await setup.locator("#first-launch-next").click();
      assert.equal(await setup.locator("#login").isVisible(),true);
      assert.equal(await setup.locator("#device").isVisible(),false);
      await setup.locator("#first-launch-local").click();
    }
    await setup.waitFor({state:"hidden"});
    const home=page.locator("#onboarding");
    await home.waitFor();
    assert.equal(await page.locator("#local-preview,#studio").count(),0);
    assert.equal(await page.locator("#device").isVisible(),false);
    assert.equal(await page.locator("#composer").isVisible(),false);
    assert.equal(!!account.credentials,boot>0);
    if(boot>0)await page.locator("#subscription-onboarding").waitFor();
    await page.locator("#studio-start").click();
    const pageStudio=page.locator("#media-studio-page.sidebar-page[open]");
    await pageStudio.waitFor();
    if(boot===0)assert(await pageStudio.getByRole("button",{name:"ورود با پاستا",exact:true}).isVisible());
    await pageStudio.locator('#media-studio-back').click();
    await home.waitFor();
    assert.equal(await page.locator("#login").isVisible(),boot===0);
    if(boot>0){
      assert.match(await page.locator("#subscription-heading").textContent(),/دستیار کدنویسی فعلاً متوقف است/);
      assert.equal(await page.locator("#coding-connection-state").count(),0);
      assert.equal(await page.locator("#subscription-wallet").count(),0);
      const headers={Authorization:"Bearer "+app.capability,"Content-Type":"application/json"};
      const get=await fetch(app.url+"/api/status",{headers});assert.equal(get.status,200);assert.deepEqual(await get.json(),{});
      const denied=await fetch(app.url+"/api/sessions",{method:"POST",headers,body:"{}"});assert.equal(denied.status,409);
      const error=await denied.json();assert.equal(error.codingGate,"paused");assert.match(error.error,/ورود دوباره لازم نیست/);
      await page.locator("#coding-recheck").click();await page.locator("#notice").filter({hasText:"پاستا هنوز مصرف مدل را متوقف"}).waitFor();
    }
    assert.equal(await page.getByText("طراحی محلی",{exact:true}).count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await app.close();app=null;
  }
  assert(reads>=2);assert.equal(writes,0);assert.equal(popups,0);assert.deepEqual(failures,[]);
  console.log("Unified workspace and persisted Windows DPAPI login passed across three new runtime launches; no login popups or payment writes.");
}finally{await browser.close();await app?.close();fixture.closeAllConnections();await new Promise(resolve=>fixture.close(resolve));}

