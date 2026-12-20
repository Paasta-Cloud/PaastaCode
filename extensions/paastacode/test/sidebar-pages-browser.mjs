import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
process.env.PAASTACODE_HOME=resolve('.artifacts/sidebar-pages-state-'+process.pid);
const {startServer}=await import('../src/server.mjs');
const {chromium}=createRequire(import.meta.url)('playwright');
const visual=process.env.PAASTACODE_VISUAL;
const account={origin:'https://console.paasta.cloud',credentials:null,async context(){return {account:null,models:[]}}};
const app=await startServer({account,runtime:{async stop(){}}});
const browser=await chromium.launch({headless:true,channel:process.platform==='win32'?'msedge':undefined});
try{
 for(const width of [1440,390,320]){
  const page=await browser.newPage({viewport:{width,height:820}});
  const failures=[];
  page.on('pageerror',err=>failures.push(err.message));
  await page.route('**/*',route=>route.request().url().startsWith(app.url)?route.continue():route.abort());
  await page.goto(app.launchUrl);
  const caption=page.locator('#caption-brand');
  assert.equal(await caption.evaluate(n=>n.getBoundingClientRect().height),0,'plain webpage must not reserve a caption');
  await page.evaluate(()=>document.body.style.setProperty('--boot-caption','38px'));
  assert.equal(await caption.evaluate(n=>n.getBoundingClientRect().height),38);
  assert(await caption.evaluate(n=>n.querySelector('span').getBoundingClientRect().right<=innerWidth-148));
  await page.evaluate(()=>document.body.style.removeProperty('--boot-caption'));
  const welcome=page.locator('#onboarding');
  assert.deepEqual(await welcome.evaluate(el=>{const style=getComputedStyle(el);return [style.backgroundImage,style.backgroundColor,style.borderTopWidth,style.boxShadow];}),['none','rgba(0, 0, 0, 0)','0px','none']);
  assert.equal(await welcome.locator('#wave').count(),0);
  await page.locator('#first-launch-skip').click();
  await welcome.waitFor();
  if(visual)await page.screenshot({animations:'disabled',path:'.artifacts/visual-'+visual+'-welcome-'+width+'.png'});
  assert(await welcome.locator('#login').isVisible());
  assert(await welcome.locator('#studio-start').isVisible());
  await welcome.locator('#studio-start').click();
  const studio=page.locator('#media-studio-page.sidebar-page[open]');
  await studio.waitFor();
  assert.equal(await studio.evaluate(el=>el.matches(':modal')),false);
  assert(await studio.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await studio.locator('#media-studio-back').click();
  await welcome.waitFor();
  assert(await welcome.evaluate(el=>el.scrollWidth<=el.clientWidth));
  if(width===320)assert.equal(await welcome.locator('.onboarding-actions').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),1);
  const settings=page.locator('#sidebar-settings-open');
  if(width<640)await page.locator('#menu').click();
  await settings.click();
  const panel=page.locator('#sidebar-settings');
  assert(await panel.isVisible());
  assert.equal(await panel.evaluate(n=>n.matches(':modal')),false);
  assert.equal(await page.locator('main').getAttribute('data-sidebar-page'),'sidebar-settings');
  assert(await page.locator('#sidebar-setting-theme-toggle').isVisible());
  if(visual)await page.screenshot({animations:'disabled',path:'.artifacts/visual-'+visual+'-settings-'+width+'.png'});
  const old=await page.locator('html').getAttribute('data-theme');
  await page.locator('#sidebar-setting-theme-toggle').click();
  assert.notEqual(await page.locator('html').getAttribute('data-theme'),old);
  for(const id of ['appearance-accent-violet','appearance-text-larger','appearance-density-compact','appearance-width-narrow','appearance-motion-reduce']){
    await page.locator('#'+id).click();assert.equal(await page.locator('#'+id).getAttribute('aria-pressed'),'true');
  }
  assert.equal(await panel.locator('.appearance-preview p').evaluate(el=>getComputedStyle(el).fontSize),'20px');
  assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  if(visual)await page.screenshot({path:'.artifacts/appearance-edited-'+width+'.png',animations:'disabled'});
  await page.reload();
  await page.waitForFunction(()=>document.documentElement.dataset.prefAccent==='violet');
  assert.deepEqual(await page.locator('html').evaluate(el=>[el.dataset.prefText,el.dataset.prefDensity,el.dataset.prefWidth,el.dataset.prefMotion]),['larger','compact','narrow','reduce']);
  if(width<640)await page.locator('#menu').click();
  await settings.click();
  await page.emulateMedia({colorScheme:'light'});
  await page.locator('#appearance-theme-system').click();
  assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
  await page.emulateMedia({colorScheme:'dark'});
  await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
  await page.locator('#appearance-reset').click();
  assert.deepEqual(await page.locator('html').evaluate(el=>[el.dataset.prefAccent,el.dataset.prefText,el.dataset.prefDensity,el.dataset.prefWidth,el.dataset.prefMotion]),['blue','default','default','default','default']);

  await page.keyboard.press('Escape');
  await panel.waitFor({state:'hidden'});
  await welcome.waitFor();assert(await welcome.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await page.screenshot({path:'.artifacts/sidebar-welcome-'+width+'.png'});
  await page.evaluate(()=>{
    document.querySelectorAll('#composer,#workflow-controls,#task-budget-controls').forEach(n=>n.hidden=false);
    document.querySelector('#workflow-summary').textContent='تیم برنامه‌نویسی و هماهنگ‌کننده';
  });
  const composer=page.locator('#composer');
  assert(await composer.isVisible());
  assert(await composer.evaluate(n=>n.scrollWidth<=n.clientWidth));
  assert(await composer.evaluate(n=>n.closest('#chat-float')&&getComputedStyle(n.closest('#chat-float')).position==='absolute'&&getComputedStyle(n).boxShadow!=='none'));
  assert.equal(await composer.locator('#task-budget-limit').count(),0);
  await page.locator('#sidebar-settings-open').evaluate(button=>button.click());
  assert.equal(await page.getByRole('tab',{name:'سقف مصرف',exact:true}).count(),0);
  assert.equal(await page.locator('#task-budget-limit').count(),0);
  await page.locator('#sidebar-settings-back').click();
  assert.equal(await composer.locator('#model-settings').count(),0);
  await page.locator('#agent-page-open').evaluate(button=>{button.disabled=false;button.click()});
  await page.locator('#agent-page #model-settings summary').click();
  assert(await page.locator('#agent-page #model-settings').evaluate(n=>n.open));
  await page.locator('#agent-page #model-settings summary').click();
  await page.locator('#agent-page-back').click();
  if(visual)await composer.screenshot({path:'.artifacts/visual-'+visual+'-composer-'+width+'.png'});
  await page.evaluate(()=>document.querySelector('#composer').hidden=true);

  // Verify integration via the production deployment button's existing click
  // handler. Viewer stays logged out, so refresh() does not contact deployment.
  await page.locator('#deploy-open').evaluate(button=>{button.disabled=false;button.click()});
  const deployment=page.locator('#deployment-dialog');
  await deployment.waitFor();
  assert.equal(await deployment.evaluate(n=>n.matches(':modal')),false);
  assert(await deployment.locator('#deploy-connect').isVisible());
  assert(await deployment.evaluate(n=>n.scrollWidth<=n.clientWidth));
  await deployment.locator('#deploy-close').click();
  await deployment.waitFor({state:'hidden'});
  if(width===1440){
    await page.evaluate(async()=>{
      const {deploymentUI}=await import('/deployment.js');
      document.querySelectorAll('.deployment-facts,.deployment-next,#deployment-dialog>p.muted').forEach(n=>n.remove());
      const job={id:'fixture',project:'demo-local',status:'review',plan:{id:'p',name:'Standard fixture',monthly_price_toman:2000,hourly_price_toman:7},region:{id:'r',name:'Region fixture'},billing:'payg',source:{files:[{path:'index.html'},{path:'app.js'}],bytes:1342},createdAt:Date.now(),expires:Date.now()+100000};
      let seenPreview=false;
      window.localDeployFixture=job;
      window.mockDeploymentCalls=[];
      deploymentUI({getState:()=>({connected:true,workspace:'demo-local'}),notice:()=>{},run:(_button,fn)=>fn(),api:async(path,method,payload)=>{
        window.mockDeploymentCalls.push(path);
        if(path==='deployment/state')return {connected:true,jobs:seenPreview?[job]:[]};
        if(path==='deployment/context')return {plans:[job.plan],clusters:[job.region]};
        if(path==='deployment/request'){ seenPreview=true;return job; }
        throw Error('Unexpected mocked route '+path);
      }});
      document.getElementById('deploy-open').click();
    });
    await page.locator('#deploy-selection-details').waitFor();
    assert.match(await page.locator('#deploy-selection-details').innerText(),/Standard fixture/);
    await page.locator('#deploy-preview').click();
    await page.locator('#deploy-build-details').waitFor();
    const text=await page.locator('#deploy-build-details').innerText();
    assert.match(text,/demo-local/);assert.match(text,/Region fixture/);assert.match(text,/Standard fixture/);
    assert(await page.locator('#deploy-confirm').isEnabled());
    await page.evaluate(()=>Object.assign(window.localDeployFixture,{status:'ready',deployId:'build-id',result:{status:'running',domain:'https://demo.example.test',logs:'build successful'}}));
    await page.locator('#deploy-url').waitFor({state:'visible',timeout:8500});
    assert(await page.locator('#deploy-build-details').evaluate(node=>{
       const style=getComputedStyle(node),probe=document.createElement('span');
       probe.style.backgroundColor='var(--soft)';node.append(probe);
       const match=style.backgroundColor===getComputedStyle(probe).backgroundColor;probe.remove();return match;
    }));
    if(visual)await page.screenshot({animations:'disabled',path:'.artifacts/visual-'+visual+'-deploy-detail-'+width+'.png'});
    assert.equal(await page.locator('#deploy-url').getAttribute('href'),'https://demo.example.test/');
    assert.match(await page.locator('#deploy-build-details').innerText(),/build-id/);
    assert(await page.locator('#deploy-confirm').isDisabled());
    assert(!(await page.evaluate(()=>window.mockDeploymentCalls)).includes('deployment/approve'));
    if(visual)await page.screenshot({animations:'disabled',path:'.artifacts/visual-'+visual+'-deploy-'+width+'.png'});
  await page.locator('#deploy-close').click();
  }
  // Cloud entry is only wired when the app is at its hosted origin; do not
  // connect a live account. Exercise its production page boundary locally.
  await page.locator('#hosted-dialog').evaluate(dialog=>dialog.showModal());
  const cloud=page.locator('#hosted-dialog');
  await cloud.waitFor();
  assert.equal(await cloud.evaluate(n=>n.matches(':modal')),false);
  assert(await cloud.evaluate(n=>n.scrollWidth<=n.clientWidth));
  await cloud.locator('#hosted-close').evaluate(button=>button.closest('dialog').close());
  await cloud.waitFor({state:'hidden'});
  assert.deepEqual(failures,[]);
  await page.close();
 }
 console.log('PASS desktop/390/320: sidebar Settings, theme, back, deployment entry and hosted page boundary.');
}finally{await browser.close();await app.close();}

