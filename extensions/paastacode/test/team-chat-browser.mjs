import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {openAgents} from './open-agent-page.mjs';
process.env.PAASTACODE_HOME=resolve('.artifacts/draft-team-'+process.pid);
const {startServer}=await import('../src/server.mjs');
let calls=0;
const offline=process.env.TEAM_FIXTURE_OFFLINE;
const model={id:'fixture-model',name:'Fixture model',supported_parameters:['tools'],input_toman_per_million:1,output_toman_per_million:2};
const account={origin:'https://console.paasta.cloud',credentials:offline==='guest'?null:{token:'fixture',aiKey:'fixture-ai'},async context(){return {account:{id:'fixture',tenantId:'tenant'},models:[model],features:{taskBudgets:true},coding:{mode:offline==='paused'?'paused':'payg'}};}};
const localSession={id:'ses_fixture',title:'Fixture conversation',directory:process.cwd()};
const app=await startServer({account,runtime:{url:'fixture',async start(){},async stop(){},async call(path){if(path==='/session')return [localSession];if(path==='/session/ses_fixture')return localSession;if(path==='/permission'||path.endsWith('/message'))return [];if(path==='/session/status')return {};return {};}},deployment:{async state(){return {connected:false}}},teamDraftFetch:async(url,options)=>{
  calls++;assert.equal(url,'https://console.paasta.cloud/api/ai/v1/chat/completions');
  assert.equal(options.headers.authorization,'Bearer fixture-ai');assert.equal(options.headers['x-paasta-task-budget'],undefined);
  assert.equal(options.headers['x-paasta-task-id'],undefined);
  const data=JSON.parse(options.body);assert.equal(data.model,model.id);assert.equal(data.tools,undefined);assert.equal(data.messages.length,2);
  return Response.json({choices:[{message:{content:JSON.stringify({name:'Draft fixture',mode:'review',members:[{role:'Editor',task:'Outline a draft.'},{role:'Reviewer',task:'Check claims.'}]})}}]});
}});
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
  const header={Authorization:'Bearer '+app.capability,'Content-Type':'application/json'};
  assert.equal((await fetch(app.url+'/api/teams/draft',{method:'POST',body:'{}'})).status,401);
  if(!offline){
  assert.equal((await fetch(app.url+'/api/teams/draft',{method:'POST',headers:header,body:JSON.stringify({confirmed:true,budgetToman:5,model:'unlisted',brief:'draft'})})).status,400);
  }
  const page=await browser.newPage({viewport:{width:1280,height:950}});
  page.setDefaultTimeout(7500);
  if(process.env.TEAM_CHAT_FIXTURE)await page.route('**/api/state',async r=>{
    const f=await r.fetch(),data=await f.json();data.features.codingTeam=true;return r.fulfill({response:f,json:data});
  });
  await page.goto(app.launchUrl);
  if(!offline)await page.locator('[data-session=ses_fixture]').click();
  await openAgents(page);await page.locator('.agent-team-open').click();
  const view=page.locator('#agent-team-panel');
  if(process.env.TEAM_FIXTURE_SHOTS)await page.screenshot({path:'.artifacts/team-'+(offline||'connected')+'-desktop.png'});
  await page.setViewportSize({width:320,height:740});
  if(!offline)for(const id of ['[data-team-brief]','[data-team-draft]']){
    const box=await view.locator(id).boundingBox();assert(box&&box.y>=0&&box.y+box.height<=740,'primary team controls above the mobile fold');
  }
  if(process.env.TEAM_FIXTURE_SHOTS)await page.screenshot({path:'.artifacts/team-'+(offline||'connected')+'-320.png'});
  if(process.env.TEAM_CHAT_FIXTURE){
    await view.locator('[data-team-close]').click();
    let posts=0,reads=0;
    await page.route('**/api/coding-team*',async r=>{
      if(r.request().method()==='POST'){
        const data=r.request().postDataJSON();assert.equal(data.confirmed,true);assert.equal(data.model,"fixture-model");assert.match(data.brief,/یک دکمهٔ آزمایشی اضافه کن/);posts++;
        return r.fulfill({json:{id:"run-1"}});
      }
      if(posts)reads++;
      return r.fulfill({json:{runs:posts?[{id:"run-1",phase:reads===1?"planning":reads===2?"running":"review",members:reads===1?[]:[{id:"w1",role:"Editor",phase:reads>2?"complete":"running",changes:[{path:"index.js",status:"modified"}],diff:"+fixture",newFiles:[{path:"template.txt",text:"<strong>literal</strong>"}]}]}]:[]}});

    });
    await page.locator('#prompt').fill('/team یک دکمهٔ آزمایشی اضافه کن');
    await page.locator('#send').click();
    let review=page.locator('.team-coding-review[open]');
    await review.getByRole('button',{name:'انصراف'}).click();assert.equal(posts,0);
    await page.locator('#prompt').fill('از ایجنت‌های موازی استفاده کن و یک دکمهٔ آزمایشی اضافه کن');
    await page.locator('#send').click();await review.getByRole('button',{name:'تأیید و شروع تیم'}).click();
    const card=page.locator('.team-chat-card');
    if(process.env.TEAM_CHAT_SHOTS)await page.setViewportSize({width:1440,height:950});
    await card.locator('.team-chat-phase').filter({hasText:'در حال برنامه‌ریزی'}).waitFor();
    assert(await card.getByRole('button',{name:'توقف',exact:true}).isVisible());
    await card.getByText('Editor').waitFor();
    if(process.env.TEAM_CHAT_SHOTS)await page.screenshot({path:'.artifacts/team-coding-active-1440.png'});
    await card.getByRole('button',{name:'بازبینی تغییرات'}).click();
    await review.locator('summary').first().click();
    assert.match(await review.locator('pre').first().innerText(),/fixture/);
    await review.locator('summary').last().click();
    assert.match(await review.locator('pre').last().innerText(),/<strong>literal<\/strong>/);
    if(process.env.TEAM_CHAT_SHOTS)await page.screenshot({path:'.artifacts/team-coding-review-1440.png'});
    assert.equal(posts,1);
    console.log("PASS coding chat command, no POST before confirmation, isolated fixture statuses and read-only review");
  }else   if(offline){
    assert(await view.isVisible());assert(await view.locator('[data-team-draft]').isDisabled());assert(await view.locator('[data-team-run]').isDisabled());
    assert(await view.locator('[data-team-template-save]').isDisabled());
    await view.locator('[data-team-name]').fill('Offline manual');
    const pending=page.waitForEvent('download');await view.getByRole('button',{name:'خروجی n8n'}).click();await page.locator('#n8n-export-options').getByRole('button',{name:'دانلود JSON'}).click();await pending;
    assert.equal(calls,0);
    console.log('PASS '+offline+' manual editor and local n8n download, no account writes or model calls');
  }else{
  const panel=page.locator('#agent-team-panel');await panel.locator('[data-team-example]').click();assert.equal(calls,0);
  const action=panel.locator('[data-team-draft]');
  page.once('dialog',dialog=>dialog.dismiss());await action.click();assert.equal(calls,0);
  page.once('dialog',dialog=>dialog.accept());await action.click();
  await panel.locator('[data-team-draft-status]').filter({hasText:'پیش‌نویس آماده است'}).waitFor().catch(async error=>{console.log(await panel.locator('[data-team-draft-status]').innerText(),calls);throw error;});
  assert.equal(calls,1);
  assert.equal(await panel.locator('[data-team-name]').inputValue(),'Draft fixture');
  assert.equal(await panel.locator('[data-role-name]').first().inputValue(),'Editor');
  assert.equal(await panel.locator('[data-team-mode]').inputValue(),'review');
  assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.equal(await page.locator('[data-team-results]').isVisible(),false);
  console.log('PASS actual team workbench, budget and model, cancel 0 calls, approve 1 safe draft, editable review, no run');
  }
}finally{await browser.close();await app.close();}
