import {_electron as electron} from 'playwright';
import {mkdtemp,mkdir,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
const root=await mkdtemp(join(tmpdir(),'paastacode-browser-integrated-'));
const profile=join(root,'isolated-profile'), workspace=join(root,'sample-project'), home=join(root,'private-state');
await mkdir(profile);await mkdir(workspace);await writeFile(join(workspace,'hello.html'),'<h1>Local file</h1>');
const remote=createServer((_req,res)=>{res.writeHead(200,{'Content-Type':'text/html'});res.end('<title>Workspace Browser Fixture</title><style>body{background:#151525;color:#eee}h1{color:#303035}.visual-test{width:180px;height:80px;background:#d8aa4f}</style><h1>Native preview works</h1><div class=visual-test></div><input id="persistent"><textarea>privateDefaultFixture</textarea><select><option>privateOptionFixture</option></select><div hidden>hiddenFixture</div><script>window.scriptFixture=1</script>');});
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
  await app.evaluate(({BrowserWindow})=>{
    const window=BrowserWindow.getAllWindows()[0];
    window.webContents.send("agent:browser");
  });
  await wait(async()=>(await get()).visible,'approved reveal event returns actual BrowserView to foreground section');
  assert.equal(await workbench.locator('#desk-browser').getAttribute('aria-pressed'),'true');
  await workbench.locator('#desk-files').click();
  await wait(async()=>!(await get()).visible,'Files still hides browser after agent reveal');

  await workbench.locator('#desk-browser').click();
  await wait(async()=>(await get()).visible,'Browser tab restores native view');
  assert.equal(await address.inputValue(),destination);
  assert.equal(await app.evaluate(({webContents},id)=>webContents.fromId(id).executeJavaScript("document.querySelector('#persistent').value"),live.id),'fixture kept');

  const inspect=op=>app.evaluate(async({webContents},{op,id,modulePath})=>{
    const contents=webContents.fromId(id);
    const {inspectWorkspacePage}=process.mainModule.require(modulePath);
    return inspectWorkspacePage(contents,op,()=>true);
  },{id:live.id,op,modulePath:resolve('desktop/workspace-browser-inspect.cjs')});
  const html=await inspect('html');
  assert.match(html.html,/<h1>Native preview works<\/h1>/);
  assert.doesNotMatch(html.html,/persistent|hiddenFixture|scriptFixture|privateDefaultFixture|privateOptionFixture/);
  await app.evaluate(({webContents},id)=>webContents.fromId(id).executeJavaScript("document.querySelector('h1').style.minWidth='2500px'"),live.id);
  const layout=await inspect('layout');
  assert(layout.viewport.width>0&&layout.horizontalOverflowPx>100);
  assert(!JSON.stringify(layout).includes('Native preview works'));
  assert(layout.offscreenElements.length<=12);
  await app.evaluate(({webContents},id)=>webContents.fromId(id).executeJavaScript("document.querySelector('h1').style.minWidth=''"),live.id);
  const evidence=(await inspect('evidence')).evidence;
  assert(evidence,'actual NativeImage must produce render measurements');
  assert.equal(evidence.pixels.regions.length,9);
  assert(evidence.pixels.dominantColorPct>=50&&evidence.pixels.darkPct>=50);
  assert(evidence.layout.controls.some(c=>c.role==='h1'&&c.label==='Native preview works'));
  assert(evidence.layout.lowContrastSamples.some(c=>c.role==='h1'&&c.ratioTimes100<300));
  assert.doesNotMatch(JSON.stringify(evidence),/base64|data:image|fixture kept|hiddenFixture|privateDefaultFixture/);
  if(process.argv.includes('--print-evidence'))console.log('SYNTHETIC_RENDER_EVIDENCE='+JSON.stringify(evidence));
  const shot=await inspect('screenshot');
  assert.equal(Buffer.from(shot.image,'base64').subarray(0,2).toString('hex'),'ffd8');
  assert.ok(shot.image.length<=228000);
  await app.evaluate(({webContents},id)=>webContents.fromId(id).executeJavaScript("document.body.appendChild(document.createElement('input')).type='password'"),live.id);
  for(const op of ['html','screenshot','layout','evidence'])assert.match((await inspect(op)).error,/private login/);
  await app.evaluate(({webContents},id)=>webContents.fromId(id).executeJavaScript("document.body.innerHTML='<textarea>test only</textarea><div hidden>test only</div>'"),live.id);
  await app.evaluate(({webContents},id)=>webContents.fromId(id).executeJavaScript("document.body.appendChild(document.createElement('iframe'))"),live.id);
  assert.match((await inspect('evidence')).error,/embedded frames/);
  await app.evaluate(({webContents},id)=>webContents.fromId(id).executeJavaScript("document.querySelector('iframe').remove()"),live.id);
  const empty=await inspect('html');
  assert.equal(empty.html,'');
  assert.match(empty.note,/No visible shareable text/);
  console.log('PASS: native HTML/JPEG, credential controls excluded, empty shareable page reported.');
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

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import readline from 'node:readline';
const imageServer=createServer(async(req,res)=>{
  assert.equal(req.method,'POST');
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const data=JSON.parse(Buffer.concat(chunks).toString());
  res.setHeader('content-type','application/json');
  res.end(JSON.stringify(data.action==='screenshot'?{image:'abcd'}:{html:'<main>Fixture</main>'}));
});
await new Promise(r=>imageServer.listen(0,'127.0.0.1',r));
const helper=spawn(process.execPath,['bin/workspace-helpers.mjs','--workspace='+process.cwd()],{
  env:{...process.env,PAASTA_DESK_URL:'http://127.0.0.1:'+imageServer.address().port,PAASTA_DESK_TOKEN:'fixture'},stdio:['pipe','pipe','inherit']
});
const lines=readline.createInterface({input:helper.stdout})[Symbol.asyncIterator]();
for(const action of ['screenshot','html']){
  helper.stdin.write(JSON.stringify({jsonrpc:'2.0',id:action,method:'tools/call',params:{name:'desktop',arguments:{action}}})+'\n');
  const {value}=await lines.next();
  const result=JSON.parse(value).result;
  if(action==='screenshot')assert.deepEqual(result.content[1],{type:'image',mimeType:'image/jpeg',data:'abcd'});
  else assert.match(result.content[0].text,/<main>Fixture/);
}
helper.stdin.end();assert.equal((await once(helper,'exit'))[0],0);
imageServer.closeAllConnections();imageServer.close();
console.log('PASS: MCP sends native image content, not base64 in model text; HTML is returned as text.');
