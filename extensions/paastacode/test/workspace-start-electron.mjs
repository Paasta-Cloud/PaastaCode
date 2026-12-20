import {_electron as electron} from 'playwright';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
const baseline=process.env.PAASTACODE_WORKSPACE_BEFORE==='1',prefix=baseline?'before':'after';
const root=await mkdtemp(join(tmpdir(),'paastacode-compact-start-'));
const profile=join(root,'isolated-profile'), workspace=join(root,'sample-project'), home=join(root,'private-state');
await mkdir(profile);await mkdir(workspace);await writeFile(join(workspace,'hello.html'),'<h1>Local file</h1>');
const remote=createServer((_req,res)=>{res.writeHead(200,{'Content-Type':'text/html'});res.end('<title>Workspace Start Fixture</title><h1>Native preview works</h1>');});
await new Promise(r=>remote.listen(0,'127.0.0.1',r));
const destination='http://127.0.0.1:'+remote.address().port+'/preview';
const env={...process.env,PAASTACODE_HOME:home,PAASTACODE_DESKTOP_HEADLESS_TEST:'1'};delete env.PAASTACODE_DESKTOP_SMOKE;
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
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
  await workbench.locator('#first-launch-skip').click();
  const resize=async(w,h)=>{
    await app.evaluate(({BrowserWindow},[width,height])=>{BrowserWindow.getAllWindows()[0].setSize(width,height);},[w,h]);
    await workbench.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  };
  await resize(1360,840);
  await workbench.locator('#desktop-workspace-open').click();
  const homeTab=workbench.locator('.workspace-kit-home');
  const metrics=[];
  const capture=async(tag)=>{
    await homeTab.waitFor();
    if(!baseline){await homeTab.locator('.pc-workspace-action-card[data-farsify=spotlight-card]').first().waitFor();await workbench.locator('#desktop-workspace-tabs [data-farsify=discrete-tabs]').waitFor();}
    await workbench.evaluate(()=>document.fonts.ready);
    await sleep(350);
    const result=await homeTab.evaluate(el=>{
      const area=el.getBoundingClientRect(), form=el.querySelector('form').getBoundingClientRect();
      return {viewport:innerWidth,top:Math.round(form.top-area.top),height:Math.round(area.height),width:Math.round(area.width),overflows:el.scrollWidth>el.clientWidth,tools:el.querySelectorAll('[data-launch]').length};
    });
    metrics.push({tag,...result});
    if(!baseline){assert.ok(result.top<160,tag+' centered input unexpectedly');assert.equal(result.overflows,false);assert.equal(result.tools,0);}
    const geometry=await workbench.evaluate(()=>{
      const top=document.querySelector('#desktop-workspace-tabs').getBoundingClientRect(),body=document.querySelector('#desk-slot').getBoundingClientRect();
      return {x:Math.max(0,Math.floor(Math.min(top.left,body.left))),y:Math.max(0,Math.floor(top.top)),width:Math.floor(Math.max(top.right,body.right)-Math.min(top.left,body.left)),height:Math.floor(body.bottom-top.top)};
    });
    await workbench.screenshot({path:'.artifacts/workspace-start-'+prefix+'-'+tag+'.png',clip:geometry,timeout:14000});
  };
  await capture('desktop-split');
  await workbench.locator('#desk-expand').click();
  await capture('desktop-expanded');
  await resize(640,760);
  await capture('narrow-expanded');
  await workbench.locator('#desk-expand').click();
  await capture('narrow-split');
  if(!baseline){
    const search=homeTab.locator('#workspace-kit-query');
    assert.equal(await homeTab.getAttribute('dir'),null);
    assert.equal(await homeTab.evaluate(el=>getComputedStyle(el).direction),'rtl');
    await search.fill('hello.html');await search.press('Enter');
    await wait(async()=>await workbench.locator('#desk-files').getAttribute('aria-pressed')==='true','Start query routes to Files');
    await wait(()=>app.evaluate(async({BrowserWindow})=>{
      const native=BrowserWindow.getAllWindows().flatMap(win=>win.contentView.children).find(v=>v.webContents?.getURL().endsWith('/desk.html'));
      return native?.webContents.executeJavaScript("document.querySelector('#finder[open] input[type=search]')?.value==='hello.html'");
    }),'query populated native Files search');

    await workbench.locator('#desk-start').click();
    const preview=homeTab.locator('#workspace-kit-preview-url'); await preview.fill(destination);await preview.press('Enter');
    await wait(async()=>{const state=await workbench.evaluate(()=>window.paastacodeDesktop.workspaceBrowser('state'));return state.visible&&state.title==='Workspace Start Fixture';},'URL routes to actual Browser');
  }
  console.log(JSON.stringify({prefix,metrics}));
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
