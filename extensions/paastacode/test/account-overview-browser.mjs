import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {chromium} from 'playwright';
process.env.PAASTACODE_HOME=resolve('.artifacts/overview-'+process.pid);
const {startServer}=await import('../src/server.mjs');
const owner={id:'12345678-2222-4222-8222-222222222222',tenantId:'12345678-3333-4333-8333-333333333333',name:'Sandbox account',balanceToman:322000};
let requests=0,deny=false,burstActive=true;
const account={
  origin:'https://console.paasta.cloud',credentials:{token:'fixture-no-network',aiKey:'fixture-ai-no-network'},
  async context(){return {account:owner,features:{codingUsage:true},models:[{id:'sample',name:'Sample',supported_parameters:['tools'],input_toman_per_million:10,output_toman_per_million:20}]};},
  async request(path,options){
    if(path==='/api/coding/usage'){
      assert.equal(options.token,'fixture-ai-no-network');
      return {active:true,plan:'Sandbox plan',mode:'subscription',endsAt:'2026-12-31T12:00:00Z',quotas:{week:{remainingPercent:77,resetAt:'2026-12-22T22:15:00Z'},burst:{remainingPercent:burstActive?60:100,active:burstActive,resetAt:'2026-12-16T03:40:00Z'}}};
    }
    assert.equal(path,'/api/paastacode/subscription');
    assert.equal(options.token,'fixture-no-network');
    assert.equal(options.method,undefined);
    requests++;
    if(deny)throw Object.assign(new Error('private upstream body'),{status:403});
    return {account:owner,mode:'subscription',current:{plan:{name:'Sandbox plan',burstSeconds:18000},startsAt:'2026-12-01',endsAt:'2026-12-31',pendingRequests:2,quotas:{week:{limitToman:10000,usedToman:2300,remainingToman:7700,resetAt:'2026-12-22T22:15:00Z'},burst:{limitToman:5000,usedToman:burstActive?2000:0,remainingToman:burstActive?3000:5000,active:burstActive,resetAt:'2026-12-16T03:40:00Z'},period:{limitToman:30000,usedToman:2300,remainingToman:27700}}}};
  }
};
const app=await startServer({account,runtime:{url:null,async start(){this.url='http://127.0.0.1:1';},async stop(){},async call(path){return path==='/session/status'?{}:[];}}});
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
  assert.equal((await fetch(app.url+'/api/account/overview')).status,401);
  const page=await browser.newPage({viewport:{width:1100,height:850}});
  let popups=0;page.on('popup',()=>popups++);
  await page.goto(app.launchUrl);
  await page.waitForFunction(()=>document.querySelector('#subscription-burst')?.value===60);
  const weekly=page.locator("#subscription-week-row"),toggle=page.getByRole("button",{name:"نمایش سهمیهٔ هفتگی"});
  assert(await weekly.isHidden());
  await toggle.focus();await toggle.press("Enter");
  await weekly.waitFor({state:"visible"});

  const closeWeek=page.getByRole("button",{name:"بستن سهمیهٔ هفتگی"});
  assert.equal(await closeWeek.getAttribute("aria-expanded"),"true");

  assert.match(await page.locator('#subscription-week-label').innerText(),/77/);
  assert.match(await page.locator('#subscription-burst-reset').innerText(),/07:10/);
  await page.locator("#subscription-summary").screenshot({path:'.artifacts/subscription-rail-1100.png'});
  await closeWeek.click();
  assert(await weekly.isHidden());
  await page.locator("#subscription-summary").screenshot({path:'.artifacts/subscription-rail-collapsed.png'});
  await page.locator('#billing-open').click();
  const dialog=page.locator('#account-overview');
  await dialog.getByText('Sandbox plan',{exact:false}).waitFor();
  assert.equal(requests,1);
  const five=dialog.locator('[data-window=burst]'),week=dialog.locator('[data-window=week]');
  await five.getByRole('heading',{name:'5 ساعته'}).waitFor();
  assert.match(await five.innerText(),/60[%٪] باقی‌مانده/);
  for(const amount of ['5,000','2,000','3,000'])assert((await five.innerText()).includes(amount));
  assert.match(await week.innerText(),/77[%٪] باقی‌مانده/);
  assert.match(await dialog.innerText(),/2 درخواست در انتظار تسویه/);
  const tabs=dialog.locator(".pa-settings-original-tabs");
  await tabs.waitFor();
  await tabs.locator('[data-settings-panel=models]').press("End");
  assert(await five.isHidden());
  assert.equal(requests,1);
  await dialog.getByRole('heading',{name:'کل دوره'}).waitFor();
  await page.screenshot({path:'.artifacts/account-overview-1100.png'});
  deny=true;
  await dialog.getByRole('button',{name:'تازه‌سازی'}).click();
  await dialog.getByRole('status').getByText('نشست فعلی اجازه',{exact:false}).waitFor();
  assert.equal(await dialog.getByText('Sandbox plan',{exact:false}).count(),0);
  assert.equal(popups,0);
  assert.equal(requests,2);
  assert.equal(await dialog.evaluate(el=>el.matches(':modal')),false);
  assert.equal(await dialog.evaluate(el=>el.parentElement.dataset.sidebarPage),'account-overview');
  await dialog.getByRole('button',{name:'بازگشت به کارتابل'}).click();
  await dialog.waitFor({state:'detached'});
  deny=false;burstActive=false;
  await page.setViewportSize({width:320,height:680});
  await page.locator('#menu').click();
  await page.locator('#billing-open').click();
  await dialog.getByText('Sandbox plan',{exact:false}).waitFor();
  assert.equal(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
  assert.equal(popups,0);
  assert.match(await five.innerText(),/بازه هنوز شروع نشده/);
  assert.doesNotMatch(await five.innerText(),/07:10/);
  await page.screenshot({path:'.artifacts/account-overview-320.png'});
  await page.setViewportSize({width:390,height:760});
  assert.equal(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  await page.screenshot({path:'.artifacts/account-overview-390.png'});
  await dialog.getByRole('button',{name:'بازگشت به کارتابل'}).click();
  await dialog.waitFor({state:'detached'});
  console.log('PASS: authorized and denied billing reads through actual workbench, no popup, no mutation');
}finally{await browser.close();await app.close();}
