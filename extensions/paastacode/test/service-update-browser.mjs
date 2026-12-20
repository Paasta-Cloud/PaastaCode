
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/update-screen-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const account={origin:"http://127.0.0.1:1",credentials:null,async context(){return {account:null,models:[]};}};
const service=await startServer({account,runtime:{async stop(){}}});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
const page=await browser.newPage({viewport:{width:320,height:780}}),errors=[];
page.setDefaultTimeout(7500);
page.on("pageerror",error=>errors.push(error.message));
try{
  await page.addInitScript(()=>{
    window.updateCalls=[];
    const state={version:"1.2.3",availableVersion:"1.2.4",automatic:true};
    window.paastacodeDesktop={nativeWorkspace:true,
      async update(name,value){
        window.updateCalls.push([name,value]);
        return {...state,automatic:name==="automatic"?value:state.automatic,phase:name==="download"?"downloading":"available",percent:name==="download"?42:undefined};
      },
      onUpdate(callback){window.fixtureUpdate=callback;},chooseWorkspace(){},layout(){},menu(){},onDraft(){},onShortcut(){},
    };
  });
  await page.goto(service.launchUrl);
  const skip=page.locator("#first-launch-skip");
  if(await skip.isVisible())await skip.click();
  const rail=page.locator("#desk-rail");
  if(await rail.isVisible())await rail.click();else await page.locator("#menu").click();
  await page.locator("#sidebar-settings-open").click();
  await page.locator("#settings-tab-updates-open").click();
  const view=page.locator("#updates-dialog[open]");
  await view.waitFor();
  await view.locator('#update-status [data-farsify="status-mark"]').waitFor();
  assert.equal(await view.locator("#update-version").textContent(),"1.2.3");
  assert.equal(await view.locator("#update-next").textContent(),"1.2.4");
  assert.equal(await view.locator("#update-install").isVisible(),false);
  assert.equal(await view.locator("#update-progress").isVisible(),false);
  await view.locator("#update-check").click();
  await view.locator("#update-download").click();
  await view.locator("#update-progress").waitFor();
  assert.equal(await view.locator("#update-progress").evaluate(n=>n.value),42);
  await page.evaluate(()=>window.fixtureUpdate({version:"1.2.3",availableVersion:"1.2.4",phase:"ready"}));
  assert.equal(await view.locator("#update-install").isVisible(),true);
  assert.equal(await view.locator("#update-progress").isVisible(),false);
  assert.equal(await page.evaluate(()=>window.updateCalls.filter(call=>call[0]==="install").length),0);
  assert(await view.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
  assert.deepEqual(errors,[]);
  await mkdir(".artifacts",{recursive:true});
  await page.screenshot({path:".artifacts/service-update-320.png",animations:"disabled"});
  console.log("Settings update view uses app updater bridge; progress, readiness, no automatic install, original status mark and narrow layout");
}finally{await browser.close();await service.close();}
