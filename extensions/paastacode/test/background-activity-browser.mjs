import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from 'playwright';
process.env.PAASTACODE_HOME=resolve('.artifacts/background-activity-'+process.pid);
const {startServer}=await import('../src/server.mjs');
const sessions=[{id:'ses_waiting',title:'گفت‌وگوی منتظر تأیید',directory:process.cwd()},{id:'ses_new',title:'گفت‌وگوی جدید',directory:process.cwd()},{id:'ses_search',title:'به‌روزرسانی کد ۱۲ Git',directory:process.cwd()}];
let waiting=true,replies=0,messages=[];
const account={origin:'https://synthetic.test',credentials:{token:'synthetic',aiKey:'synthetic'},async request(){return {active:true,plan:'حرفه‌ای',endsAt:'2026-12-01',quotas:{week:{remainingPercent:80,resetAt:'2026-11-01'}}};},async context(){return {features:{codingUsage:true},account:{id:'user',tenantId:'tenant',name:'حساب آزمایشی'},models:[{id:'synthetic',supported_parameters:['tools'],input_toman_per_million:10,output_toman_per_million:30}]};}};
const runtime={url:null,async start(){this.url='http://127.0.0.1:1';},async stop(){this.url=null;},async call(path,options={}){
  if(path==='/session')return sessions;
  if(path==='/session/status')return waiting?{ses_waiting:{type:'busy'}}:{};
  if(path==='/permission')return waiting?[{id:'per_synthetic',sessionID:'ses_waiting',permission:'bash',patterns:['echo synthetic']}]:[];
  if(path==='/permission/per_synthetic/reply'){replies++;waiting=false;return {};}
  if(path.endsWith('/message'))return path.includes('ses_waiting')?messages:[];
  return sessions.find(s=>path==='/session/'+s.id)||{};
}};
const app=await startServer({account,runtime}),browser=await chromium.launch({headless:true,channel:process.platform==='win32'?'msedge':undefined});
const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
try{
  await page.goto(app.launchUrl);await page.locator('[data-task=ses_new]').waitFor();
  for(const width of [1440,390,320]){await page.setViewportSize({width,height:950});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:'.artifacts/project-home-'+width+'.png'});}
  await page.setViewportSize({width:1440,height:950});
  const recent=page.locator('[data-task=ses_new]');
  await recent.hover();
  assert.equal(await recent.evaluate(el=>getComputedStyle(el).boxShadow),'none','Hover has no inset blue rectangle');
  await recent.click();
  await page.locator('#background-activity button').waitFor();assert.equal(replies,0);
  await page.locator('[data-filter=waiting]').click();
  assert(await page.locator('[data-session=ses_waiting]').isVisible());assert.equal(await page.locator('[data-session=ses_new]').isVisible(),false);
  await page.locator('#session-search').fill('پیدا نمی‌شود');assert(await page.locator('#session-no-results').isVisible());
  const search=page.locator('#session-search'), clear=page.locator('#session-search-clear');
  await search.press('Escape');
  assert.equal(await search.inputValue(),'');
  await page.locator('[data-filter=all]').click();
  for(const [width,height] of [[1440,950],[390,860],[320,760]]){
    await page.setViewportSize({width,height});
    if(width<640)await page.locator('#menu').click();
    await search.focus();
    assert.equal(await search.evaluate(el=>getComputedStyle(el).boxShadow),'none','Only the outer search box shows focus');
    assert(await search.evaluate(el=>{const box=el.getBoundingClientRect(),icon=el.previousElementSibling.getBoundingClientRect();return icon.left>=box.right+4&&Math.abs((icon.top+icon.bottom)-(box.top+box.bottom))<2;}));
    await search.fill('git ١٢ كد به روز رسانی');
    assert(await page.locator('[data-session=ses_search]').isVisible());
    assert.equal(await page.locator('[data-session=ses_new]').isVisible(),false);
    assert.equal(await page.locator('#session-count').textContent(),'1');
    assert(await clear.evaluate(el=>el.getBoundingClientRect().right<=el.previousElementSibling.getBoundingClientRect().left-4));
    await page.screenshot({path:'.artifacts/session-search-'+width+'.png',animations:'disabled'});
    await search.press('ArrowDown');
    assert(await page.locator('[data-session=ses_search]').evaluate(el=>el===document.activeElement));
    await clear.click();
    assert(await search.evaluate(el=>el===document.activeElement&&!el.value));
    if(width<640){
      await search.fill('بدون نتیجه');
      await search.press('Escape');
      assert(await page.locator('#rail').isVisible(),'Escape clears before closing the drawer');
      assert.equal(await search.inputValue(),'');
      await page.locator('#rail-close').click();
    }
  }
  await page.setViewportSize({width:1440,height:950});
  await search.fill('به روز رسانی');
  await search.press('Enter');
  await page.waitForFunction(()=>document.querySelector('[data-session=ses_search]').getAttribute('aria-current')==='true');
  await clear.click();
  await page.locator('[data-session=ses_new]').click();
  assert.equal(await page.locator('[data-session=ses_new]').getAttribute('aria-current'),'true');
  assert.match(await page.locator('#background-activity').innerText(),/گفت‌وگوی منتظر تأیید/);
  await page.locator('#background-activity button').focus();
  await page.waitForTimeout(2200);
  assert(await page.locator('#background-activity button').evaluate(b=>document.activeElement===b),'Polling preserves keyboard focus');
  assert.match(await page.locator('[data-session="ses_waiting"]').innerText(),/منتظر تأیید/);
  assert.match(await page.locator('#thread-state').innerText(),/آماده/);
  await mkdir('.artifacts',{recursive:true});
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:950});assert(await page.locator('#background-activity button').isVisible());
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:'.artifacts/background-activity-'+width+'.png'});
  }
  await page.locator('#background-activity button').click();
  await page.locator('#permissions .permission').waitFor();assert.equal(replies,0,'Navigation must never grant permission');
  assert.equal(await page.locator('#background-activity').isVisible(),false);
  messages=[{info:{id:'u1',role:'user'},parts:[{type:'text',text:'بررسی ورود'}]},{info:{id:'a1',role:'assistant'},parts:[{id:'tool_error',type:'tool',tool:'bash',state:{status:'error',input:{command:'npm test'},error:'یک تست ناموفق بود.'}}]}];
  waiting=false;await page.locator('#permissions .permission').waitFor({state:'detached'});
  await page.waitForFunction(()=>!document.querySelector('.session-activity'));
  assert.equal(await page.locator('#run-recap').count(),0);
  const inline=page.locator('#messages .tool[data-status=error]');
  await inline.waitFor();
  await inline.locator('summary').click();
  assert(await inline.evaluate(node=>node.open));
  messages.push(
    {info:{id:'u2',role:'user'},parts:[{type:'text',text:'اجرای دوباره'}]},
    {info:{id:'a2',role:'assistant'},parts:[
      {id:'todo1',type:'tool',tool:'todowrite',state:{status:'completed',input:{todos:[
        {id:'first',content:'بررسی فایل‌های پروژه',status:'completed'},
        {id:'second',content:'اجرای تست فرم ورود',status:'in_progress'},
      ]}}},
      {id:'tool_success',type:'tool',tool:'bash',state:{status:'completed',input:{command:'npm test'},output:'موفق'}}
    ]}
  );
  const list=page.locator('#agent-checklist');
  await list.waitFor();
  assert.match(await list.innerText(),/1 از 2 انجام شد/);
  assert.match(await list.locator('li[data-status=in_progress]').innerText(),/اجرای تست فرم ورود/);
  assert.equal(await page.locator('[data-message=a2] .tool').count(),1,'The todo tool is not duplicated as a raw card');
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:950});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await list.screenshot({path:'.artifacts/agent-checklist-'+width+'.png'});
  }
  await page.setViewportSize({width:1440,height:950});
  await page.locator('[data-session=ses_new]').click();assert.equal(await list.isVisible(),false);
  await page.locator('#project-home').click();await page.locator('[data-task=ses_waiting]').click();await list.waitFor();assert.equal(replies,0);
  await page.locator('#project-home').click();await page.waitForFunction(()=>!document.querySelector('#project-home').disabled);await page.locator('#project-task-list button').first().waitFor();
  for(const [width,height] of [[1280,720],[1280,560],[390,720],[320,640]]){
    await page.setViewportSize({width,height});
    await page.waitForFunction(()=>document.querySelector('#conversation').scrollTop===0);
    assert.equal(await page.locator('#follow-output').isVisible(),false,'Project overview is not a streaming transcript');
    if(width===1280&&height===720){const task=await page.locator('#project-task-list button').first().boundingBox(),viewport=await page.locator('#conversation').boundingBox();assert(task.y>=viewport.y&&task.y+task.height<=viewport.y+viewport.height,'Recent work appears in the first laptop viewport');}
    if(width<640)await page.locator('#menu').click();
    await page.locator('#sessions').scrollIntoViewIfNeeded();
    assert((await page.locator('#sessions').boundingBox()).height>=144,'Short windows retain usable task-list height beside an active subscription');
    await page.locator('#logout').scrollIntoViewIfNeeded();
    const logout=await page.locator('#logout').boundingBox();assert(logout.y>=0&&logout.y+logout.height<=height,'Account actions remain reachable within the rail');
    await page.locator('#sessions').scrollIntoViewIfNeeded();
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:'.artifacts/short-window-'+width+'x'+height+'.png'});
    if(width<640)await page.locator('#rail-close').click();
  }
  for(let i=0;i<34;i++)sessions.push({id:'ses_long'+i,title:'گفتگوی آزمایشی '+i,directory:process.cwd()});
  await page.setViewportSize({width:320,height:680});await page.reload();
  await page.locator('#menu').click();
  const rail=page.locator('#rail'),scrollList=page.locator('#sessions');
  await scrollList.locator('[data-session=ses_long33]').waitFor({state:'attached'});
  assert(await rail.evaluate(el=>el.scrollHeight>el.clientHeight&&el.scrollWidth<=el.clientWidth+1));
  assert.equal(await scrollList.evaluate(el=>getComputedStyle(el).overflowY),'visible');
  await scrollList.locator('[data-session=ses_new]').scrollIntoViewIfNeeded();
  const before=await rail.evaluate(el=>el.scrollTop);
  await scrollList.locator('[data-session=ses_new]').hover();
  await page.mouse.wheel(0,320);
  await page.waitForFunction(scroll=>document.querySelector('#rail').scrollTop>scroll,before);
  assert.equal(await scrollList.evaluate(el=>el.scrollTop),0,'A wheel over conversations scrolls the rail, not a nested list');
  assert(await rail.locator('#rail-close').evaluate(el=>el.getBoundingClientRect().top>=0&&el.getBoundingClientRect().bottom<=innerHeight));
  await page.screenshot({path:'.artifacts/rail-one-scroll-320.png',animations:'disabled'});
  assert.deepEqual(errors,[]);console.log('Background approval is visible at desktop and narrow widths, navigates without consent, and clears after completion.');
}finally{await browser.close();await app.close();}
