import { _electron as electron } from 'playwright';
import {mkdtemp,mkdir,writeFile,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
const root=await mkdtemp(join(tmpdir(),'paastacode-native-switch-'));
const profile=join(root,'isolated-profile');await mkdir(profile);
const folders=await Promise.all(['one','two'].map(async name=>{const folder=join(root,name,'app');await mkdir(folder,{recursive:true});return realpath(folder)}));
await writeFile(join(profile,'workspace.json'),JSON.stringify({workspace:folders[0],recent:folders}));
const env={...process.env,PAASTACODE_HOME:join(root,'private-state')};
delete env.PAASTACODE_DESKTOP_SMOKE;
console.log("Launching Electron with isolated profile"); const app=await electron.launch({executablePath:resolve('node_modules/electron/dist/electron.exe'),args:['.',`--user-data-dir=${profile}`,`--workspace=${folders[0]}`],env});
const workbench=async(ignore=null)=>{
  const expiration=Date.now()+15000;
  while(Date.now()<expiration){
    const window=app.windows().find(w=>w!==ignore&&w.url().startsWith("http://127.0.0.1:"));
    if(window){window.setDefaultTimeout(10000);await window.locator("#project-switch").waitFor({state:"attached"});return window;}
    await new Promise(resolve=>setTimeout(resolve,150));
  }
  throw Error("No matching native workbench window: "+app.windows().map(w=>w.url()).join(", "));
};
try{
 const a=await workbench();console.log("Project A opened");
 await a.locator("#first-launch-skip").click();
 await a.locator(".workspace").waitFor({state:"visible"});
 assert.equal(await a.locator("#first-launch").isVisible(),false);
 const state=(page)=>page.evaluate(async()=>{const cap=sessionStorage.getItem('paastacode-cap'); const response=await fetch('/api/state',{headers:{Authorization:'Bearer '+cap}});return response.json();});
 assert.equal((await state(a)).workspace,'app');
 assert.equal((await state(a)).connected,false);
 const select=async(page,folder)=>{
   await page.locator('#project-switch').click();
   await page.locator('dialog.projects .options button').filter({has:page.getByText(folder,{exact:true})}).click();
 };
 await select(a,folders[1]);const b=await workbench(a);console.log("Project B opened");
 await b.locator(".workspace").waitFor({state:"visible"});
 assert.equal(await b.locator("#first-launch").isVisible(),false,"Setup completion persists across native origins");
 assert.notEqual(new URL(a.url()).origin,new URL(b.url()).origin);
 assert.equal((await state(b)).connected,false);
 const current=page=>page.evaluate(async()=> (await window.paastacodeDesktop.projects()).find(item=>item.current)?.folder);
 assert.equal(await current(a),folders[0]);assert.equal(await current(b),folders[1]);
 await select(b,folders[0]);
 await a.waitForFunction(()=>document.hasFocus());
 assert.equal(app.windows().filter(w=>w.url().startsWith('http:')).length,2);
 assert.equal(await current(a),folders[0]);
 assert.equal(await a.locator('#sessions button[data-session]').count(),0);
 assert.equal(await b.locator('#sessions button[data-session]').count(),0);
 const panels=app.windows().filter(w=>w.url().endsWith("/desktop/desk.html"));
 assert.equal(panels.length,2);
 for(const panel of panels)assert.equal(await panel.locator("#editor-toolbar").evaluate(node=>getComputedStyle(node).direction),"rtl");
 console.log('Electron A→B→A passed: same-name folders, distinct local origins and identity, setup persists across origins, no signed-in account/conversations');
}catch(error){console.error(error);throw error;}finally{await Promise.race([app.close(),new Promise(resolve=>setTimeout(resolve,3000))]);}


