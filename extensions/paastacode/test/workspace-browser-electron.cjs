const {app,BrowserWindow,session}=require('electron');
const {createServer}=require('node:http');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const {createWorkspaceBrowser}=require('../desktop/workspace-browser.cjs');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(test,label){
  for(let i=0;i<100;i++){if(await test())return;await sleep(100);}
  throw Error('Timed out: '+label);
}
async function listen(callback){
  const server=createServer(callback);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return {server,url:'http://127.0.0.1:'+server.address().port};
}
app.disableHardwareAcceleration();
app.on('window-all-closed',()=>{});
let root,fixtures=[];
(async()=>{
  const scratch=await mkdtemp(join(tmpdir(),'paastacode-workspace-browser-test-'));
  app.setPath('userData',scratch);
  await app.whenReady();
  let privateHits=0;
  const daemon=await listen((_req,res)=>{privateHits++;res.end('PRIVATE');});fixtures.push(daemon.server);
  let downloads=0;
  const publicPreview=await listen((req,res)=>{
    const html=(body,code=200)=>{res.writeHead(code,{'Content-Type':'text/html; charset=utf-8'});res.end(body);};
    if(req.url==='/download'){downloads++;res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename=test.bin'});res.end('fixture');return;}
    if(req.url==='/redirect'){res.writeHead(302,{Location:daemon.url+'/hidden'});res.end();return;}
    if(req.url==='/second')return html('<title>Page two</title><h1>Page two</h1>');
    html('<title>Developer preview fixture</title><h1>Hello local workspace</h1><input id="input"><a id="next" href="/second">Next</a><a id="download" href="/download">Download</a>');
  });fixtures.push(publicPreview.server);
  root=new BrowserWindow({show:false,width:870,height:640,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true}});
  const states=[], browser=createWorkspaceBrowser(root,{protectedOrigins:()=>[daemon.url],emit:s=>states.push(s)});
  const action=(op,payload)=>browser.action(op,payload);
  const current=()=>root.contentView.children.find(v=>v.webContents&&v.webContents!==root.webContents)?.webContents;
  action('open');
  assert.equal(action('state').url,'');assert.equal(current(),undefined);
  action('bounds',{x:40,y:100,width:520,height:410});
  for(const unsafe of ['file:///C:/Windows/win.ini','data:text/html,hi','javascript:alert(1)','paasta-app://demo','https://user:pass@example.org']){
    action('navigate',{url:unsafe});assert.equal(current(),undefined);
  }
  action('navigate',{url:daemon.url+'/api/state'});assert.equal(current(),undefined);
  assert.match(action('state').error,/PaastaCode/);
  action('navigate',{url:publicPreview.url+'/first'});
  await wait(()=>action('state').title==='Developer preview fixture'&&!action('state').loading,'fixture one active');
  const wc=current();assert(wc);
  const page=wc.getURL();
  const before=browser.identity();
  action('hide');
  const pendingReveal=browser.waitForReveal(before);
  setTimeout(()=>action('show'),68);
  assert.equal(await pendingReveal,true,'approved local preview waits for actual native visibility');
  action('hide');
  assert.equal(await browser.waitForReveal(before,{stopped:()=>true}),false,'workspace switch cancels reveal');
  assert.equal(await browser.waitForReveal('old-tab-id'),false,'never reveals a different tab');
  action('show');

  for(const op of ['html','screenshot','layout']){
    assert.match((await browser.agent(op,'',page)).error,/tab changed/i);
    assert.match((await browser.agent(op,'',page,'stale-id')).error,/tab changed/i);
  }
  action('new-tab');action('navigate',{url:page});
  await wait(()=>action('state').title==='Developer preview fixture'&&!action('state').loading,'same URL in second tab');
  assert.notEqual(browser.identity(),before);
  for(const op of ['html','screenshot','layout'])assert.match((await browser.agent(op,'',page,before)).error,/tab changed/i);
  action('close-tab',{id:browser.identity()});
  assert.equal(browser.identity(),before);
  const qa=await browser.agent("layout","",page,before);
  assert(qa.viewport.width>0);assert.equal(typeof qa.horizontalOverflowPx,"number");
  assert.match((await browser.agent("layout","h1",page,before)).error,/no target/);
  const outline=await browser.agent("outline","",page);
  assert(outline.some(([tag,text])=>tag==="H1"&&text==="Hello local workspace"));
  await wc.executeJavaScript("document.body.insertAdjacentHTML('beforeend','<button onclick=window.chosen=true>Confirm test</button>')");
  assert.equal((await browser.agent("click","Confirm test",page)).clicked,true);
  assert.equal(await wc.executeJavaScript("window.chosen"),true);
  await wc.executeJavaScript("document.body.insertAdjacentHTML('beforeend','<input type=password id=manual-secret>')");
  for(const name of ["outline","click","scroll"])assert.match((await browser.agent(name,"Confirm test",page)).error,/manual login/i);
  assert.match((await browser.agent("login","must-not-be-passed",page)).error,/accepts no text/);
  await browser.agent("login","",page);
  assert.equal(action("state").manual,true);
  action("new-tab");action("close-tab",{id:before});
  assert.equal(browser.identity(),before);assert.equal(action("state").tabs.length,1);
  assert((await browser.agent("outline","",page)).error);
  assert.match((await browser.agent("open","https://example.test",page)).error,/Manual sign-in active/);
  await wc.executeJavaScript("document.querySelector('#manual-secret').value='test-only-local-value'");
  assert(!JSON.stringify(states).includes("test-only-local-value"));
  action("finish-login");
  assert.equal(action("state").manual,false);
  assert.match((await browser.agent("outline","",page)).error,/manual login/i);
  await wc.executeJavaScript("document.querySelector('#manual-secret').remove()");
  assert((await browser.agent("open",daemon.url+"/api/state",page)).error);
  assert.equal(await wc.executeJavaScript("document.querySelector('h1').textContent"),'Hello local workspace');
  assert.equal(await wc.executeJavaScript("typeof process + ':' + typeof require + ':' + typeof window.paastacodeDesktop"),'undefined:undefined:undefined');
  assert.equal(wc.getLastWebPreferences().sandbox,true);
  assert.equal(wc.getLastWebPreferences().preload,undefined);
  assert.equal(wc.session.isPersistent(),false);
  assert.notEqual(wc.session,session.defaultSession);
  assert.equal(action('state').visible,true);
  assert.deepEqual(root.contentView.children.find(v=>v.webContents===wc).getBounds(),{x:40,y:100,width:520,height:410});
  await wc.executeJavaScript("document.querySelector('#input').value='fixture editable'");
  assert.equal(await wc.executeJavaScript("document.querySelector('#input').value"),'fixture editable');
  assert.equal(await wc.executeJavaScript("window.open('/second','_blank')===null"),true);
  assert.equal(await wc.executeJavaScript("navigator.permissions.query({name:'geolocation'}).then(x=>x.state)"),'denied');
  assert.equal(await wc.executeJavaScript("navigator.mediaDevices.getUserMedia({video:true}).then(()=>false,()=>true)"),true);
  assert.equal(await wc.executeJavaScript(`fetch('${daemon.url}/fetch').then(()=>false,()=>true)`),true);
  assert.equal(privateHits,0);
  await wc.executeJavaScript("document.cookie='fixture=private; SameSite=Lax';document.querySelector('#next').click();true",true);
  await wait(()=>action('state').title==='Page two'&&!action('state').loading,'clicked link');
  assert.equal(action('state').canGoBack,true);
  action('back');await wait(()=>action('state').title==='Developer preview fixture'&&!action('state').loading,'back goes to fixture one');
  assert.equal(action('state').canGoForward,true);
  action('forward');await wait(()=>action('state').title==='Page two'&&!action('state').loading,'forward goes to fixture two');
  action('reload');await wait(()=>action('state').title==='Page two'&&!action('state').loading,'reload goes to fixture two');
  action('hide');assert.equal(action('state').visible,false);assert.equal(current(),wc);
  action('show');assert.equal(action('state').visible,true);
  action('navigate',{url:publicPreview.url+'/redirect'});
  await wait(()=>!!action('state').error&&!action('state').loading,'redirect to daemon blocked');
  assert.equal(privateHits,0);
  action('navigate',{url:publicPreview.url+'/first'});
  await wait(()=>action('state').title==='Developer preview fixture'&&!action('state').loading,'fixture loaded again');
  await wc.executeJavaScript("document.querySelector('#download').click();true");
  await wait(()=>downloads===1&&!!action('state').error,'download request denied and announced');
  assert.notEqual(action('state').url,publicPreview.url+'/download');
  action('close');assert.equal(current(),undefined);assert.equal(action('state').visible,false);
  action('open');action('bounds',{x:40,y:100,width:520,height:410});action('navigate',{url:publicPreview.url+'/first'});
  await wait(()=>action('state').title==='Developer preview fixture'&&!action('state').loading,'fixture reopened');
  assert.equal(await current().executeJavaScript('document.cookie'),'');
  assert.ok(states.some(x=>x.visible));
  await browser.agent('login','',current().getURL());
  await current().executeJavaScript("document.cookie='fixture=cancelled; SameSite=Lax'");
  action('cancel-login');assert.equal(current(),undefined);assert.equal(action('state').manual,false);
  action('open');action('bounds',{x:40,y:100,width:520,height:410});action('navigate',{url:publicPreview.url+'/first'});
  await wait(()=>action('state').title==='Developer preview fixture'&&!action('state').loading,'new session after cancellation');
  assert.equal(await current().executeJavaScript('document.cookie'),'');
  action('close');root.destroy();for(const server of fixtures)server.closeAllConnections();fixtures.forEach(server=>server.close());
  await rm(scratch,{recursive:true,force:true}).catch(()=>{});
  console.log('PASS: native Electron HTML, no website bridge, ephemeral cookie isolation, blocked daemon/top-level schemes/redirect, denied permission/download/popup, in-page navigation and history.');
  app.exit(0);
})().catch(error=>{console.error(error);root?.destroy();for(const server of fixtures)server.closeAllConnections();fixtures.forEach(server=>server.close());app.exit(1);});



