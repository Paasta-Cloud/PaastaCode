import {_electron as electron} from 'playwright';
import {mkdtemp,mkdir,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
const root=await mkdtemp(join(tmpdir(),'paastacode-browser-integrated-'));
const profile=join(root,'isolated-profile'), workspace=join(root,'sample-project'), home=join(root,'private-state');
await mkdir(profile);await mkdir(workspace);await writeFile(join(workspace,'hello.html'),'<h1>Local file</h1>');
const remote=createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html'});res.end((req.url==='/second'?'<title>Second Workspace Tab</title>':'<title>Workspace Browser Fixture</title>')+'<h1>Native preview works</h1><input id="persistent">');});
await new Promise(resolve=>remote.listen(0,'127.0.0.1',resolve));
const destination='http://127.0.0.1:'+remote.address().port+'/preview';
const env={...process.env,PAASTACODE_HOME:home};delete env.PAASTACODE_DESKTOP_SMOKE;
let app,workbench;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(condition,context){
 for(let trial=0;trial<100;trial++){if(await condition())return;await sleep(100);}
 throw Error('Timed out: '+context);
}
try{
  app=await electron.launch({executablePath:resolve('node_modules/electron/dist/electron.exe'),args:['.',`--user-data-dir=${profile}`,`--workspace=${workspace}`],env});
  await wait(()=>Boolean(workbench=app.windows().find(w=>w.url().startsWith('http://127.0.0.1:'))),'actual workbench window');
  workbench.setDefaultTimeout(10000);
  await workbench.locator('#first-launch-skip').click();
  await workbench.locator('#desktop-workspace-open').click();
  await workbench.locator('#desk-browser').click();
  const address=workbench.locator('.workspace-browser-tools input');
  await address.focus();
  const focus=await address.evaluate(el=>{
    const input=getComputedStyle(el),group=getComputedStyle(el.parentElement);
    return {outline:input.outlineStyle,inputShadow:input.boxShadow,groupShadow:group.boxShadow};
  });
  assert.equal(focus.outline,'none');assert.equal(focus.inputShadow,'none');assert.notEqual(focus.groupShadow,'none');
  await address.fill(destination);await address.press('Enter');
  const get=()=>workbench.evaluate(()=>window.paastacodeDesktop.workspaceBrowser('state'));
  await wait(async()=>{const state=await get();return state.visible&&state.title==='Workspace Browser Fixture'&&!state.loading;},'native browser rendered from workspace form');
  const live=await app.evaluate(async({BrowserWindow},target)=>{
    const view=BrowserWindow.getAllWindows().flatMap(win=>win.contentView.children).find(v=>v.webContents?.getURL()===target);
    if(!view)return null;
    return {id:view.webContents.id,bounds:view.getBounds(),page:await view.webContents.executeJavaScript(`document.querySelector('h1').textContent`)};
  },destination);
  assert.equal(live?.page,'Native preview works');
  await wait(async()=>{
    const slot=await workbench.locator('.workspace-browser-surface').boundingBox();
    const bound=await app.evaluate(({BrowserWindow},target)=>BrowserWindow.getAllWindows().flatMap(win=>win.contentView.children).find(v=>v.webContents?.getURL()===target)?.getBounds(),destination);
    return slot&&bound&&Math.abs(bound.x-slot.x)<=1&&Math.abs(bound.y-slot.y)<=1&&
      Math.abs(bound.width-slot.width)<=2&&Math.abs(bound.height-slot.height)<=2;
  },'browser bounds match responsive surface after navigation status settles');
  await app.evaluate(({webContents},id)=>webContents.fromId(id).executeJavaScript("document.querySelector('#persistent').value='fixture kept'"),live.id);
  await workbench.locator('#desk-files').click();
  await wait(async()=>!(await get()).visible,'Files hides native view');
  const inFiles=await get();assert.equal(inFiles.url,destination);
  await workbench.locator('#desk-browser').click();
  await wait(async()=>(await get()).visible,'Browser tab restores native view');
  assert.equal(await address.inputValue(),destination);
  assert.equal(await app.evaluate(({webContents},id)=>webContents.fromId(id).executeJavaScript("document.querySelector('#persistent').value"),live.id),'fixture kept');
  await workbench.locator('.workspace-bookmark-toggle').click();
  await wait(async()=>await workbench.locator('.workspace-bookmark-toggle').getAttribute('aria-pressed')==='true','native bookmark saved');
  const persisted=await workbench.evaluate(()=>window.paastacodeDesktop.workspaceBrowser('bookmarks'));
  assert.deepEqual(persisted,[{url:destination,title:'Workspace Browser Fixture'}]);
  const first=(await get()).activeTabId;
  await workbench.locator('.workspace-browser-tabs>button').click();
  const second=(await get()).activeTabId;
  assert.notEqual(first,second);
  assert.equal((await get()).tabs.length,2);
  assert.equal((await get()).visible,false);
  assert.equal(await address.inputValue(),'');
  const landing=workbench.locator('.workspace-browser-landing');
  assert.equal(await landing.isVisible(),true);
  assert.equal(await landing.locator('.workspace-browser-shortcut-list button').count(),3);
  assert.equal(await landing.locator('.workspace-browser-bookmark bdi').textContent(),'Workspace Browser Fixture');
  assert.equal(await address.evaluate(e=>getComputedStyle(e,'::placeholder').textAlign),'right');
  await address.fill(new URL('/second',destination).href);await address.press('Enter');
  await wait(async()=>{const state=await get();return state.visible&&state.title==='Second Workspace Tab'&&!state.loading;},'second independently rendered native tab');
  const secondURL=new URL('/second',destination).href;
  const secondWC=await app.evaluate(({webContents},url)=>webContents.getAllWebContents().find(w=>w.getURL()===url)?.id,secondURL);
  assert.ok(secondWC&&secondWC!==live.id);
  assert.equal(await app.evaluate(({webContents},ids)=>webContents.fromId(ids[0]).session===webContents.fromId(ids[1]).session,[live.id,secondWC]),false);
  await workbench.locator('[data-browser-tab="'+first+'"]').click();
  await wait(async()=>(await get()).visible&&(await get()).url===destination,'first native view restored');
  assert.equal(await app.evaluate(({webContents},id)=>webContents.fromId(id).executeJavaScript("document.querySelector('#persistent').value"),live.id),'fixture kept');
  await workbench.locator('[data-browser-tab="'+second+'"] + button').click();
  await wait(async()=>(await get()).tabs.length===1,'closed background tab');
  await wait(()=>app.evaluate(({webContents},id)=>!webContents.fromId(id),secondWC),'closed tab releases renderer');
  assert.equal((await get()).activeTabId,first);
  await workbench.locator('.workspace-bookmark-toggle').click();
  await wait(async()=>(await workbench.evaluate(()=>window.paastacodeDesktop.workspaceBrowser('bookmarks'))).length===0,'native bookmark removed');
  console.log('PASS: independent native tabs, ephemeral session isolation, RTL placeholder, retained page state and close/dispose.');
  console.log('PASS: actual workspace launcher -> Browser address -> visible native synthetic HTML and matching bounds -> Files hides -> Browser restores same state.');
}finally{
  if(app){
    if(workbench)await workbench.evaluate(async()=>{
      const cap=sessionStorage.getItem('paastacode-cap');
      if(cap)await fetch('/api/shutdown',{method:'POST',headers:{Authorization:'Bearer '+cap}}).catch(()=>{});
    }).catch(()=>{});
    await Promise.race([app.close(),sleep(4000)]);
  }
  remote.closeAllConnections();remote.close();
  await rm(root,{recursive:true,force:true}).catch(()=>{});
}
