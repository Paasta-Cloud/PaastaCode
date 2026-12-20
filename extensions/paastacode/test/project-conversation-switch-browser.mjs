import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const root=await mkdtemp(join(tmpdir(),'paastacode-project-switch-'));
process.env.PAASTACODE_HOME=join(root,'isolated-state');
const {startServer}=await import('../src/server.mjs');
const folders=await Promise.all(['Project-Alfa','Project-Bravo'].map(async name=>{const target=join(root,name,'app');await mkdir(target,{recursive:true});return realpath(target);}));
const chats=folders.map((directory,i)=>({id:i?'ses_projectBravo':'ses_projectAlfa',title:i?'Bravo unique transcript':'Alfa unique transcript',directory}));
function fakeRuntime(){
 return {url:null,async start(){this.url='http://127.0.0.1:1'},async stop(){},async call(path){
  if(path==='/session')return chats;
  if(path==='/session/status')return {};
  if(path==='/permission')return [];
  const item=chats.find(c=>c.id===path.split('/')[2]);
  if(path.endsWith('/message'))return [{info:{id:'m_'+item.id,role:'assistant'},parts:[{type:'text',text:item.title}]}];
  return item;
 }};
}
function fakeAccount(){return {origin:'https://example.test',credentials:{token:'fixture',aiKey:'fixture'},async context(){return {account:{id:'fixture',tenantId:'fixture'},models:[{id:'safe-fixture',supported_parameters:['tools'],input_toman_per_million:1,output_toman_per_million:2}]}},async request(path){if(path==='/api/paastacode/sessions')return {sessions:[{id:'saved-archive',title:'Account archive'}]};return {};}};}
const apps=await Promise.all(folders.map(workspace=>startServer({workspace,runtime:fakeRuntime(),account:fakeAccount()})));
const browser=await chromium.launch({channel:'msedge'});
try{
 const page=await browser.newPage({viewport:{width:1440,height:940}});
 await page.addInitScript(folders=>{
   window.projectSwitches=[];
   window.paastacodeDesktop={windows:true,layout(){},menu(){},onShortcut(){},onDraft(){},projects:async()=>folders.map((folder,i)=>({folder,name:'app',open:true,current:i===0})),chooseWorkspace:async path=>{projectSwitches.push(path);return true;}};
 },folders);
 const list=(page)=>page.locator('#sessions button[data-session]');
 const expectProject=async i=>{
   await page.locator('#sessions button[data-session="'+chats[i].id+'"]').waitFor();
   assert.deepEqual(await list(page).evaluateAll(nodes=>nodes.map(node=>node.dataset.session)),[chats[i].id]);
 };
 for(const [i,app] of apps.entries()){
   const response=await fetch(app.url+'/api/sessions',{headers:{Authorization:'Bearer '+app.capability}});
   assert.equal(response.status,200);assert.deepEqual((await response.json()).map(x=>x.id),[chats[i].id]);
   assert.equal((await fetch(app.url+'/api/messages?id='+chats[1-i].id,{headers:{Authorization:'Bearer '+app.capability}})).ok,false);
 }
 await page.goto(apps[0].launchUrl);await expectProject(0);
 await list(page).first().click();
 await page.locator('#messages').getByText(chats[0].title,{exact:true}).waitFor();
 await page.locator('.pa-header-menu button[aria-expanded]').click();
 await page.locator('.pa-header-menu').getByRole('button',{name:'پروژه‌ها',exact:true}).click();
 await page.locator('#project-rail-folders .project-rail-open').click();
 assert.deepEqual(await page.evaluate(()=>projectSwitches),[folders[1]]);
 await page.goto(apps[1].launchUrl);await expectProject(1);
 assert.equal(await page.locator('#messages').getByText(chats[0].title,{exact:true}).count(),0);
 await list(page).first().click();await page.locator('#messages').getByText(chats[1].title,{exact:true}).waitFor();
 await page.locator('#cloud-tab').evaluate(button=>button.click());
 await page.locator('#sessions button[data-session="saved-archive"]').waitFor();
 assert.equal(await page.evaluate(()=>paastacodePrepareLocalProject()),'local');
 await expectProject(1);
 assert.equal(await list(page).filter({hasText:'Account archive'}).count(),0);
 await page.goto(apps[0].launchUrl);await expectProject(0);
 console.log('Two native project-picker browser views: unique scoped lists in both directions, foreign messages denied, existing archive mode restored to local');
}finally{await browser.close();await Promise.all(apps.map(app=>app.close()));}
