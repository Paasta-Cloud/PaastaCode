import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {openAgents} from './open-agent-page.mjs';
process.env.PAASTACODE_HOME=resolve('.artifacts/draft-team-'+process.pid);
const {startServer}=await import('../src/server.mjs');
let calls=0;
const model={id:'fixture-model',name:'Fixture model',supported_parameters:['tools'],input_toman_per_million:1,output_toman_per_million:2};
const account={origin:'https://console.paasta.cloud',credentials:{token:'fixture',aiKey:'fixture-ai'},async context(){return {account:{id:'fixture',tenantId:'tenant'},models:[model],features:{taskBudgets:true}};}};
const localSession={id:'ses_fixture',title:'Fixture conversation',directory:process.cwd()};
const app=await startServer({account,runtime:{url:'fixture',async start(){},async stop(){},async call(path){if(path==='/session')return [localSession];if(path==='/session/ses_fixture')return localSession;if(path==='/permission'||path.endsWith('/message'))return [];if(path==='/session/status')return {};return {};}},deployment:{async state(){return {connected:false}}},teamDraftFetch:async(url,options)=>{
  calls++;assert.equal(url,'https://console.paasta.cloud/api/ai/v1/chat/completions');
  assert.equal(options.headers.authorization,'Bearer fixture-ai');assert.equal(options.headers['x-paasta-task-budget'],undefined);
  assert.equal(options.headers['x-paasta-task-id'],undefined);
  const data=JSON.parse(options.body);assert.equal(data.model,model.id);assert.equal(data.tools,undefined);assert.equal(data.messages.length,2);
  return Response.json({choices:[{message:{content:JSON.stringify({name:'Draft fixture',mode:'review',members:[{role:'Editor',task:'Outline a draft.'},{role:'Reviewer',task:'Check claims.'}]})}}]});
}});
const browser=await chromium.launch({channel:'msedge',headless:true});
import {readFile} from 'node:fs/promises';
try{
 const page=await browser.newPage({viewport:{width:1280,height:950},acceptDownloads:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(app.launchUrl);await page.locator('[data-session=ses_fixture]').click();
 await openAgents(page);await page.locator('.agent-team-open').click();
 const panel=page.locator('#agent-team-panel');
 const advanced=panel.locator('[data-team-advanced]');
 if(!await advanced.evaluate(el=>el.open))await advanced.locator(':scope > summary').click();
 await panel.locator('.team-extras > summary').filter({hasText:'n8n'}).click();
 for(const width of [1280,320]){
   await page.setViewportSize({width,height:820});
   const exportButton=panel.getByRole('button',{name:'خروجی n8n',exact:true});
   const downloadPromise=page.waitForEvent('download',{timeout:6000});downloadPromise.catch(()=>{});
   await exportButton.click({timeout:5000});
   const options=page.locator('#n8n-export-options[open]');
   if(width===320){
     await options.getByLabel('نوع شروع').selectOption('daily');
     await options.getByLabel('ساعت روزانه').fill('08:25');
   }
   await options.getByRole('button',{name:'دانلود JSON'}).click();
   const download=await downloadPromise.catch(async e=>{console.error('Export status:',await panel.locator('[role=status]').allTextContents(),errors);throw e;});
   assert.equal(download.suggestedFilename(),'paastacode-workflow.json');
   const json=JSON.parse(await readFile(await download.path(),'utf8'));
   assert.equal(json.active,false);
   const trigger=json.nodes[0];
   assert.equal(trigger.type,'n8n-nodes-base.'+(width===320?'scheduleTrigger':'manualTrigger'));
   if(width===320){
     assert.deepEqual(trigger.parameters.rule.interval,[{field:'days',daysInterval:1,triggerAtHour:8,triggerAtMinute:25}]);
     assert.equal(json.settings.timezone,'Asia/Tehran');
   }
   assert(json.nodes.some(n=>n.type.endsWith('.httpRequest')&&n.disabled));
   assert(!JSON.stringify(json).includes('fixture-ai'));
 }
 assert.equal(calls,0);assert.deepEqual(errors,[]);
 console.log('PASS actual team UI export at 1280 and 320px, valid inert JSON downloaded, no provider calls.');
}finally{await browser.close();await app.close();}
