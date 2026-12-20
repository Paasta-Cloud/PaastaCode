import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const server=createServer(async(req,res)=>{
  const files={'/style.css':'style.css','/integrations.css':'integrations.css','/integrations-ui.js':'integrations-ui.js'};
  if(req.url==='/'){res.setHeader('content-type','text/html; charset=utf-8');return res.end('<!doctype html><html dir="rtl" lang="fa"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/integrations.css"><script src="/integrations-ui.js"></script><button id="open">MCP</button>');}
  const name=files[req.url];if(!name){res.writeHead(404);return res.end();}
  res.setHeader('content-type',name.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8');
  res.end(await readFile(new URL('../web/'+name,import.meta.url)));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined,headless:true});
try{
  const page=await browser.newPage({viewport:{width:320,height:820}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.evaluate(()=>{
    window.calls=[];window.reads=0;window.resolveRead=null;
    const directory={restricted:true,servers:[
      {name:'filesystem',label:'Filesystem',managedScoped:true,enabled:true,status:'configured'},
      {name:'git',label:'Git',managedScoped:true,enabled:false,status:'disabled'},
      {name:'firecrawl',label:'Firecrawl',type:'remote',managedScoped:true,enabled:false,status:'disabled'},
      {name:'not-allowlisted',managedScoped:true,enabled:true,status:'connected'},
      {name:'legacy',enabled:true,status:'connected'}
    ],catalog:{mcp:[{id:'safe-reference',name:'Candidate reference',referenceOnly:true,description:'Directory fixture',source:'javascript:throw 123'},{id:'legacy',name:'Legacy catalogue install'}]}};
    window.manager=globalThis.paastacodeIntegrations({page:'mcp',button:document.querySelector('#open'),scopedDirectory:()=>true,api:async(path,method,payload)=>{
      if(method==='POST'){
        window.calls.push({path,payload});directory.servers.find(item=>item.name===payload.name).enabled=payload.enabled;
      }else if(++window.reads>3)await new Promise(resolve=>{window.resolveRead=resolve;});
      return structuredClone(directory);
    }});
  });
  const dir=page.locator('[data-scoped-directory]');
  await page.locator('#open').click();
  await dir.getByRole('switch',{name:/Filesystem/}).waitFor();
  assert.equal(await dir.getByRole('switch').count(),3);
  assert.equal(await dir.getByRole('switch',{name:/Filesystem/}).getAttribute('aria-checked'),'true');
  await dir.getByRole('switch',{name:/Filesystem/}).click();
  await page.waitForFunction(()=>document.querySelector('[data-scoped-toggle=filesystem]').getAttribute('aria-checked')==='false');
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.scopedToggle),'filesystem');
  const firecrawl=dir.getByRole('switch',{name:/Firecrawl/});
  assert.equal(await firecrawl.getAttribute('aria-checked'),'false');
  await firecrawl.click();
  await page.waitForFunction(()=>document.querySelector('[data-scoped-toggle=firecrawl]').getAttribute('aria-checked')==='true');
  assert.equal(await dir.getByText('جست‌وجوی عمومی فعال').isVisible(),true);
  assert.match(await dir.innerText(),/عبارت عمومی که خودت/);
  assert.deepEqual(await page.evaluate(()=>window.calls),[
    {path:'integrations',payload:{kind:'mcp',name:'filesystem',action:'toggle',enabled:false}},
    {path:'integrations',payload:{kind:'mcp',name:'firecrawl',action:'toggle',enabled:true}}
  ]);
  assert.equal(await page.locator('dialog form,[data-oauth],[data-skill-file],[data-figma]').count(),0);
  await dir.locator('summary').click();
  assert.equal(await dir.getByText('Candidate reference').isVisible(),true);
  assert.equal(await dir.getByText('Legacy catalogue install').count(),0);
  assert.equal(await dir.locator('a').count(),0);
  assert.equal(await dir.getByText('تنظیمات ذخیره شده · فقط مشاهده').count(),2);
  for(const width of [280,320,640,1200]){
    await page.setViewportSize({width,height:820});
    assert.equal(await page.locator('dialog').evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
  }
  for(let i=0;i<2;i++){
    await page.locator('dialog').press('Escape');
    await page.locator('#open').click();
    await dir.getByRole('switch',{name:/Filesystem/}).waitFor();
  }
  await page.locator('dialog').press('Escape');await page.locator('#open').click();
  await page.waitForFunction(()=>Boolean(window.resolveRead));
  await page.evaluate(()=>{window.manager.clear();window.resolveRead();});
  assert.equal(await dir.locator('article').count(),0);
  assert.deepEqual(errors,[]);
  console.log('V2 scoped MCP: three allowlisted switches, read-only rows and references, no legacy controls, responsive at 280–1200px, late-account response dropped.');
}finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
