import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
const html='<!doctype html><meta charset="utf-8"><html dir="rtl"><link rel="stylesheet" href="/tabs.css"><div id="mount"></div><script type="module" src="/boot.js"></script>';
const init=`import {mountReactTabs} from '/tabs.js';
const host=document.querySelector('#mount');
const items=[{value:'image',label:'Image'},{value:'video',label:'Video'}];
let root;
const model={items,value:'image',label:'Media type',onChange(value){model.value=value;root.update(model);}};
window.remount=()=>{root=mountReactTabs(host,model);};
window.rerender=()=>{root.update(model);};
window.teardown=()=>root.unmount();
window.remount();`;
const server=createServer(async(req,res)=>{
  const asset={'/tabs.js':['web/react-controls.js','text/javascript'],'/tabs.css':['web/react-controls.css','text/css']}[req.url];
  if(asset){res.setHeader('content-type',asset[1]);res.end(await readFile(asset[0]));}
  else if(req.url==='/boot.js'){res.setHeader('content-type','text/javascript');res.end(init);}
  else{res.setHeader('content-type','text/html');res.end(html);}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
  const page=await browser.newPage({viewport:{width:320,height:480}});
  await page.goto('http://127.0.0.1:'+server.address().port);
  const image=page.getByRole('button',{name:'Image'}), video=page.getByRole('button',{name:'Video'});
  assert.equal(await page.locator('[data-farsify-original=discrete-tabs] .pc-farsify-tabstrip').count(),1);
  await image.focus();
  await image.press('ArrowLeft');
  assert.equal(await video.getAttribute('aria-pressed'),'true');
  await page.evaluate(()=>window.rerender());
  assert.equal(await video.evaluate(e=>document.activeElement===e),true);
  await page.evaluate(()=>window.teardown());
  assert.equal(await page.getByRole('button').count(),0);
  await page.evaluate(()=>window.remount());
  await image.click();
  assert.equal(await image.getAttribute('aria-pressed'),'true');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
  if(process.env.FARSIFY_TABS_SHOTS){
    for(const width of [320,390,1440]){
      await page.setViewportSize({width,height:480});
      await page.locator('#mount').screenshot({path:'.artifacts/farsify-discrete-tabs-'+width+'.png'});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    }
  }
  console.log('PASS React DOM: RTL keyboard, state, re-render focus, unmount and remount at 320px');
}finally{await browser.close();await new Promise(r=>server.close(r));}
