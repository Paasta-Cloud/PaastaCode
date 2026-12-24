import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {EventEmitter} from 'node:events';
const require=createRequire(import.meta.url);
const {allowedExternal,billingPage}=require('../desktop/external-links.cjs');
const {registerBilling}=require('../desktop/billing.cjs');
test('desktop opens owned subscription links in the browser without allowing console APIs or unsafe schemes',()=>{
  const origin='https://console.paasta.cloud';
  assert(allowedExternal(origin+'/paastacode?owner=synthetic',origin));
  assert(allowedExternal(origin+'/cli/authorize?code=synthetic',origin));
  assert(allowedExternal('https://github.com/Paasta-Cloud/PaastaCode',origin));
  assert(allowedExternal('http://127.0.0.1:3000/api/paastacode/web/billing.html#owner=synthetic','http://127.0.0.1:3000'));
  for(const value of ['javascript:alert(1)','file:///etc/passwd','http://example.test',origin+'/api/tokens',origin+'/api/admin',origin+'/paastacode/../api/tokens','https://user:secret@console.paasta.cloud/paastacode'])assert.equal(allowedExternal(value,origin),false,value);
});

test('the in-app billing window accepts only the configured Paasta billing page',()=>{
  const path='/paastacode?owner=synthetic';
  assert.equal(billingPage('https://console.paasta.cloud'+path,'https://paasta.cloud')?.href,'https://console.paasta.cloud'+path);
  const local='http://127.0.0.1:3000';
  assert.equal(billingPage(local+'/api/paastacode/web/billing.html#owner=synthetic',local)?.origin,local);
  for(const url of ['https://paasta.cloud'+path,'https://console.paasta.cloud/api/tokens','https://unrelated.example'+path,'https://user:secret@console.paasta.cloud'+path,'javascript:alert(1)']){
    assert.equal(billingPage(url,'https://console.paasta.cloud'),null);
  }
});

test('billing loads the owned account in an isolated window and refreshes the desktop on close',async()=>{
  const target='https://console.paasta.cloud/paastacode?owner=synthetic';
  const server=createServer((request,response)=>{
    assert.equal(request.url,'/api/state');
    assert.equal(request.headers.authorization,'Bearer synthetic');
    response.setHeader('content-type','application/json');
    response.end(JSON.stringify({connected:true,billingUrl:target}));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const service={url:'http://127.0.0.1:'+server.address().port,capability:'synthetic'};
  const sent=[];
  const webContents={mainFrame:{url:service.url+'/'},send:event=>sent.push(event)};
  const host={webContents,isDestroyed:()=>false};
  let handle,panel,cleared=false;
  const ipcMain={handle:(_channel,fn)=>{handle=fn;}};
  const accountSession={setPermissionRequestHandler(){},setPermissionCheckHandler(){},async clearStorageData(){cleared=true;}};
  const session={fromPartition:partition=>{assert.equal(partition,'persist:paastacode-billing');return accountSession;}};
  class BrowserWindow extends EventEmitter{
    constructor(options){super();this.options=options;this.webContents=new EventEmitter();this.webContents.setWindowOpenHandler=fn=>{this.handlePopup=fn;};panel=this;}
    async loadURL(url){this.url=url;}
    destroy(){this.emit('closed');}
    focus(){this.focused=true;}
    isDestroyed(){return false;}
  }
  registerBilling({ipcMain,session,BrowserWindow},host,()=>service);
  try{
    await assert.rejects(handle({sender:{},senderFrame:webContents.mainFrame},'open'),/Access denied/);
    const event={sender:webContents,senderFrame:webContents.mainFrame};
    await handle(event,'open');
    assert.equal(panel.url,target);
    assert.equal(panel.options.parent,host);
    assert.deepEqual(panel.options.webPreferences,{partition:'persist:paastacode-billing',sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true});
    assert.deepEqual(panel.handlePopup(),{action:'deny'});
    let blocked=false;
    panel.webContents.emit('will-redirect',{url:'https://example.test/',preventDefault:()=>{blocked=true;}});
    assert(blocked);
    await handle(event,'open');assert(panel.focused);
    await handle(event,'sign-out');
    assert(cleared);assert.deepEqual(sent,['paastacode:billing-closed']);
  }finally{
    await new Promise(resolve=>server.close(resolve));
  }
});
