import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
process.env.PAASTACODE_HOME=resolve('.artifacts/dictation-toast-'+process.pid);
const {startServer}=await import('../src/server.mjs');
const owner={id:'12345678-2222-4222-8222-222222222222',tenantId:'12345678-3333-4333-8333-333333333333',name:'Fixture account'};
const account={origin:'https://synthetic.test',credentials:{token:'fixture',aiKey:'fixture'},async context(){return {account:owner,models:[{id:'fixture',supported_parameters:['tools'],input_toman_per_million:10,output_toman_per_million:30}]};}};
const runtime={url:null,async start(){this.url='http://127.0.0.1:1'},async stop(){},async call(path){return path.includes('/status')?{}:[];}};
const workbench=await startServer({account,runtime});
const browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined});
try{
  const page=await browser.newPage({viewport:{width:1440,height:840}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
    window.volumeFixture=0;window.transcribeCalls=0;window.stopTrackCalls=0;
    window.paastacodeDesktop={allowVoice:async()=>true,transcribe:async()=>{transcribeCalls++;return await new Promise(resolve=>window.finishTranscript=resolve);}};
    Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
      const track={stop(){stopTrackCalls++;}};
      return {getTracks:()=>[track],getAudioTracks:()=>[track]};
    }});
    window.AudioContext=class{
      createMediaStreamSource(){return {connect(){},disconnect(){}};}
      createScriptProcessor(){return this.processor={connect(){},disconnect(){}};}
      async resume(){this.processor.onaudioprocess({inputBuffer:{getChannelData:()=>new Float32Array(4096).fill(window.volumeFixture)}});}
      async close(){}
    };
  });
  await page.goto(workbench.launchUrl);
  const mic=page.locator('#prompt-voice'), inline=page.locator('#notice'),toast=page.locator('#transient-toast');
  await mic.waitFor();
  const idle=await mic.getAttribute('aria-label');
  const begin=async()=>{
    await mic.click();
    await page.locator('#prompt-voice[data-recording=true]').waitFor();
    assert.equal(await mic.getAttribute('aria-label'),'توقف ضبط صدا');
    assert.equal(await mic.locator('svg rect').count(),1);
  };
  const stop=async()=>{
    await mic.click();await page.waitForFunction(()=>!document.querySelector('#prompt-voice').hasAttribute('data-recording'));
    assert.equal(await mic.getAttribute('aria-label'),idle);
    assert.equal(await mic.locator('svg rect').count(),0);
  };
  await begin();
  assert.ok(await inline.isVisible(),'ongoing recording remains inline');
  await stop();
  await toast.waitFor();
  const mark=toast.locator('.pc-toast-mark[data-enhanced=true] .status-mark');
  await mark.waitFor();
  assert.equal(await mark.evaluate(el=>el.closest('.pc-toast-mark').getAttribute('aria-hidden')),'true');
  assert.equal(await mark.getAttribute('data-status'),await toast.getAttribute('data-tone')==='warning'?'failed':'pending');
  assert.ok(await inline.isHidden(),'recording banner clears on silence');
  assert.match(await toast.innerText(),/صدای واضحی دریافت نشد/);
  assert.equal(await page.evaluate(()=>transcribeCalls),0);
  assert.equal(await toast.locator('[aria-live=polite]').count(),1);
  const close=toast.getByRole('button',{name:'بستن اعلان'});
  await page.locator('#sidebar-settings-open').click();
  await page.locator('#sidebar-settings[open]').waitFor();
  assert.ok((await toast.boundingBox()).width<440);
  await page.screenshot({path:'.artifacts/voice-toast-settings-1440.png'});
  await page.evaluate(()=>{
    const dialog=document.createElement('dialog');dialog.id='fixture-toast-modal';dialog.append('Synthetic modal');document.body.append(dialog);dialog.showModal();
  });
  await page.locator('#fixture-toast-modal #transient-toast:popover-open').waitFor();

  await close.click();
  await toast.waitFor({state:'hidden'});
  assert.equal(await toast.locator(".status-mark").count(),0);
  assert.ok(await page.locator('#fixture-toast-modal').isVisible());
  await page.locator('#fixture-toast-modal').evaluate(dialog=>{dialog.close();dialog.remove();});
  await page.locator('#sidebar-settings-back').click();
  // A concurrent persistent notice is not overwritten or cleared by voice progress/results.
  await inline.evaluate(el=>{el.textContent='Fixture persistent network warning';el.hidden=false;});
  await page.evaluate(()=>window.volumeFixture=.12);
  await begin();await stop();
  await page.waitForFunction(()=>typeof window.finishTranscript==='function');
  assert.equal(await inline.innerText(),'Fixture persistent network warning');
  assert.equal(await mic.isDisabled(),true);
  await page.locator('#sidebar-settings-open').click();
  await page.locator('#sidebar-settings[open]').waitFor();
  await page.setViewportSize({width:320,height:740});
  await page.evaluate(()=>window.finishTranscript('متن آزمایشی'));
  await toast.waitFor();
  assert.match(await toast.innerText(),/متن را قبل از ارسال بررسی کن/);
  const dims=await toast.boundingBox();
  assert.ok(dims.x>=0&&dims.x+dims.width<=320&&dims.width<320);
  assert.equal(await inline.innerText(),'Fixture persistent network warning');
  await page.mouse.move(319,700);
  await page.screenshot({path:'.artifacts/voice-toast-settings-320.png'});
  await toast.waitFor({state:'hidden',timeout:6500});
  assert.equal(await page.locator('#prompt').inputValue(),'متن آزمایشی ');
  assert.equal(await page.evaluate(()=>transcribeCalls),1);
  assert.ok(await page.evaluate(()=>stopTrackCalls)>=2);
  assert.deepEqual(errors,[]);
  console.log('PASS actual Edge workbench: same mic transforms, silent toast compact, Settings visible and dismissible, progress stays inline, no conflict with persistent notice, auto-hide, transcript preserved; synthetic audio only.');
}finally{await browser.close();await workbench.close();}
