import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
process.env.PAASTACODE_HOME=resolve('.artifacts/first-launch-'+process.pid);
const {startServer}=await import('../src/server.mjs');
let begin=0,poll=0,mode='paused';
const account={origin:'https://console.paasta.cloud',credentials:null,
  async context(){return {account:{name:'Fixture',id:'fixture',tenantId:'tenant'},models:[],coding:{mode}};},
  async begin(){begin++;return {code:'TEST-FIXX',url:'https://console.paasta.cloud/cli/authorize?code=TEST-FIXX'}},
  async poll(){poll++;this.credentials={token:'fixture-no-network'};return {pending:false};},
};
const app=await startServer({account,runtime:{url:null,async stop(){}}});
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
  for(const width of [320,1440]){
    const context=await browser.newContext({viewport:{width,height:800}});
    await context.route('https://console.paasta.cloud/**',route=>route.abort());
    const page=await context.newPage();await page.goto(app.launchUrl);
    const setup=page.locator('#first-launch');await page.locator('#first-launch-next').waitFor();
    assert.equal(await page.locator('.workspace').isVisible(),false);
    assert(await setup.evaluate(el=>el.scrollWidth<=el.clientWidth));
    if(process.env.PAASTACODE_SETUP_SHOTS)await page.screenshot({animations:'disabled',path:'.artifacts/first-launch-'+width+'.png'});
    await page.locator('#first-launch-next').click();
    assert.equal(await page.locator('#first-launch-connect').isVisible(),true);
    assert.equal(await setup.locator('#first-launch-progress li[aria-current=step] .f-status-mark').getAttribute('data-state'),'waiting');
    assert.equal(await setup.locator('#first-launch-progress li:first-child .f-status-mark').getAttribute('data-state'),'done');
    if(process.env.PAASTACODE_SETUP_SHOTS)await page.screenshot({animations:'disabled',path:'.artifacts/first-launch-connect-'+width+'.png'});
    if(width===320){
      await page.locator('#first-launch-local').click();
      assert.equal(await setup.isVisible(),false);
      await page.reload();await page.locator('#workspace-intro').waitFor();
      assert.equal(await setup.isVisible(),false);
    }else{
      await page.locator('#first-launch #login').click();
      await page.locator('#first-launch #device-code').getByText('TEST-FIXX').waitFor();
      await page.locator('.workspace').waitFor();
      assert.equal(begin,1);assert.equal(poll,1);
      assert.equal(await setup.isVisible(),false);
      await page.reload();await page.locator('#workspace-intro').waitFor();
      assert.equal(await setup.isVisible(),false,'paused signed-in bypass');
      account.credentials=null;
      await page.reload();await page.locator('#workspace-intro').waitFor();
      assert.equal(await setup.isVisible(),false,'observed completed setup persists across a later failed/signed-out state');
    }
    await context.close();
  }
  console.log('PASS Edge 320/1440 first launch, workspace hidden, local skip persists, real signin entry + code, existing paused account bypass');
}finally{await browser.close();await app.close();}
