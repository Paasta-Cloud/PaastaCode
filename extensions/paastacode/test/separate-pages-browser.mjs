
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {mcpPresets,skillPresets} from '../src/integration-catalog.mjs';
process.env.PAASTACODE_HOME=resolve('.artifacts/workspace-pages-'+process.pid);
const {startServer}=await import('../src/server.mjs');
const owner={id:'12345678-2222-4222-8222-222222222222',tenantId:'12345678-3333-4333-8333-333333333333',name:'حساب آزمایشی'};
const account={origin:'https://synthetic.test',credentials:{token:'fixture',aiKey:'fixture'},async context(){return {account:owner,models:[{id:'fixture',supported_parameters:['tools'],input_toman_per_million:10,output_toman_per_million:30}]};}};
const runtime={url:null,async start(){this.url='http://127.0.0.1:1'},async stop(){},async call(path){return path.includes('/status')?{}:[];}};
const app=await startServer({account,runtime});
const browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined});
try{
 const page=await browser.newPage({viewport:{width:1440,height:840}}),errors=[],writes=[];
 await page.addInitScript(()=>{window.paastacodeDesktop={chooseWorkspace:async()=>null};});
 page.on('pageerror',err=>errors.push(err.message));
 await page.route('**/api/state',async route=>{
  const response=await route.fetch(),json=await response.json();json.features={...json.features,integrations:true,projectImport:true};
  await route.fulfill({response,json});
 });
 let enabled=false,savedSkills=[];
 await page.route('**/api/integrations',async route=>{
  const data=route.request().postDataJSON();if(data){writes.push(data);if(data.kind==='browser')enabled=data.enabled;if(data.kind==='skill'&&data.action==='save')savedSkills.push({...data,enabled:true});}
  await route.fulfill({json:{catalog:{mcp:mcpPresets,skills:skillPresets},proxy:{enabled:false,url:'http://127.0.0.1:2080'},servers:[],skills:savedSkills,browser:{enabled,status:enabled?'connected':'disabled'}}});
 });
 let ready=true;
 await page.route('**/api/remote/workspaces',route=>route.fulfill({json:{account:owner,workspaces:ready?[{id:'workspace-fixture',name:'سایت نمونهٔ من',status:'ready',current_period_end:'2099-01-01'}]:[]}}));
 await page.route('**/api/remote/workspaces/*/runtime/projects',route=>route.fulfill({json:{projects:[{id:'default',name:'نمونهٔ تست پروژه'}],activeProject:'default'}}));
 await page.goto(app.launchUrl);

 await mkdir('.artifacts',{recursive:true});
 const skillFolder=resolve('.artifacts','fixture-skill-files-'+process.pid);
 await mkdir(skillFolder,{recursive:true});
 await writeFile(resolve(skillFolder,'SKILL.md'),'---\nname: folder-fixture\ndescription: Check the custom file field\n---\nReview the interface.');
 async function open(id,selector,wait){
  if(page.viewportSize().width<640){const menu=page.locator('#menu');if(await menu.getAttribute('aria-expanded')!=='true')await menu.click();}
  if(['mcp-open','import-open'].includes(id))await page.locator('#'+id).evaluate(button=>button.click());
  else await page.locator('#'+id).click();
  const view=page.locator(selector);await view.waitFor();
  assert(await view.evaluate(el=>!el.matches(':modal')&&el.closest('main')?.dataset.sidebarPage===el.id&&el.scrollWidth<=el.clientWidth+1));
  assert.equal(await page.locator('#conversation').isVisible(),false);
  if(wait)await view.getByText(wait,{exact:true}).waitFor();
  return view;
 }
 for(const width of [1440,390,320]){
  await page.setViewportSize({width,height:840});
  if(width<640)await page.locator('#menu').click();
  for(const id of ['agent-page-open','media-studio-open','sidebar-settings-open']){
   const action=page.locator('#'+id),glyph=action.locator('svg[aria-hidden=true]');
   assert.equal(await glyph.count(),1);
   assert(await action.evaluate(el=>{const a=el.getBoundingClientRect(),b=el.querySelector('svg').getBoundingClientRect();return b.right<=a.right&&Math.abs((b.top+b.bottom)-(a.top+a.bottom))<2;}));
  }
  assert.equal((await page.locator('#media-studio-open').textContent()).trim(),'استودیو');
  const column=await page.locator('#rail').evaluate(rail=>
    ['sidebar-settings-open','theme-toggle','knowledge-open','integrations-open'].map(id=>{
      const row=rail.querySelector('#'+id),glyph=row.querySelector('svg');
      const r=row.getBoundingClientRect(),g=glyph.getBoundingClientRect();
      return {id,gRight:g.right,gCenterY:(g.top+g.bottom)/2,centerError:Math.abs(r.top+r.bottom-g.top-g.bottom),visible:r.width>0};
    }));
  const x=column.map(item=>item.gRight).sort((a,b)=>a-b);
  assert(column.every(item=>item.visible&&item.centerError<=1.5&&Math.abs(item.gCenterY-column[0].gCenterY)<1.5)&&
    x.slice(2).every((right,i)=>Math.abs(right-x[i+1]-(x[1]-x[0]))<1.5),JSON.stringify(column));

  assert(await page.locator('#rail').evaluate(rail=>{
    const fresh=rail.querySelector('#new'),team=rail.querySelector('#agent-page-open');
    const rect=node=>node.getBoundingClientRect();
    const key=fresh.querySelector('kbd'),glyph=fresh.firstElementChild;
    return !rail.querySelector('#commands-open')&&rect(team).top-rect(fresh).bottom>=5&&
      rect(key).right+8<rect(glyph).left&&Math.abs((rect(glyph).top+rect(glyph).bottom)-(rect(key).top+rect(key).bottom))<3;
  }), 'sidebar has a distinct new-chat shortcut and Teams action, without command duplication');
  for(const theme of ['dark','light']){
    await page.locator('html').evaluate((el,value)=>el.dataset.theme=value,theme);
    const fresh=page.locator('#new');
    await page.mouse.move(7,7);
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('#new')).backgroundColor==='rgb(40, 107, 216)');
    await fresh.hover();
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('#new')).backgroundColor==='rgb(33, 93, 194)');
    assert.deepEqual(await fresh.evaluate(el=>[getComputedStyle(el).color,getComputedStyle(el.querySelector('kbd')).color,getComputedStyle(el).filter]),['rgb(255, 255, 255)','rgb(255, 255, 255)','none']);
    await page.mouse.down();
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('#new')).backgroundColor==='rgb(25, 79, 174)');
    await page.mouse.move(7,7);await page.mouse.up();
    await fresh.hover();
    await page.screenshot({animations:'disabled',path:'.artifacts/rail-hover-'+theme+'-'+width+'.png'});
  }
  await page.locator('html').evaluate(el=>el.dataset.theme='dark');
  await page.screenshot({animations:'disabled',path:'.artifacts/new-file-rail-'+width+'.png'});
  const settings=await open('sidebar-settings-open','#sidebar-settings');
  const tabs=settings.getByRole('tablist');
  assert(await settings.evaluate(el=>{
    const tabs=el.querySelector('.settings-tabs').getBoundingClientRect(),content=el.querySelector('.settings-content').getBoundingClientRect();
    return tabs.left>=content.right&&el.scrollWidth<=el.clientWidth+1;
  }));
  const appearance=tabs.getByRole('tab',{name:'ظاهر',exact:true});
  await appearance.press('ArrowDown');
  assert.equal(await tabs.getByRole('tab',{name:'سقف مصرف'}).getAttribute('aria-selected'),'true');
  await tabs.getByRole('tab',{name:'ابزارها',exact:true}).click();
  const nestedTools=settings.locator('#tools-page.settings-embedded[open]');
  await nestedTools.getByText('هنوز مهارتی اضافه نشده است.',{exact:true}).waitFor();
  await nestedTools.getByText('مهارت‌های آماده',{exact:true}).click();
  await nestedTools.getByText('کد و بازبینی',{exact:true}).waitFor();
  await nestedTools.getByText('Windows Check',{exact:true}).waitFor();
  assert.equal(await nestedTools.locator('.skill-library-group').count(),3);
  assert(await nestedTools.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert(await nestedTools.locator('.skill-library-item').first().evaluate(el=>!el.querySelector('details').open));
  await page.screenshot({path:'.artifacts/skill-library-settings-'+width+'.png',animations:'disabled'});
  if(width===320){
   await nestedTools.getByText('افزودن مهارت',{exact:true}).click();
   await nestedTools.locator('[data-skill-file]').setInputFiles(resolve(skillFolder,'SKILL.md'));
   const skillForm=nestedTools.locator('[data-skill-form]');
   await page.waitForFunction(()=>document.querySelector('#tools-page [data-skill-form] [name=name]').value==='folder-fixture');
   await skillForm.getByRole('button',{name:'ذخیرهٔ مهارت'}).click();
   await nestedTools.locator('[data-skills]').getByText('folder-fixture',{exact:true}).waitFor();
   assert.equal(writes.at(-1).kind,'skill');assert.equal(writes.at(-1).action,'save');
  }
  await tabs.getByRole('tab',{name:'اتصال‌های MCP',exact:true}).click();
  await nestedTools.waitFor({state:'detached'});
  const nestedMCP=settings.locator('#mcp-page.settings-embedded[open]');
  await nestedMCP.getByText('هنوز سروری اضافه نشده است.',{exact:true}).waitFor();
  if(width===320){await nestedMCP.getByText('اتصال‌های آماده',{exact:true}).click();assert(await nestedMCP.getByText('آمادهٔ افزودن',{exact:true}).first().isVisible());await page.screenshot({path:'.artifacts/new-mcp-catalog-320.png'});savedSkills=[];}
  assert(await nestedMCP.evaluate(el=>!el.matches(':modal')&&el.scrollWidth<=el.clientWidth+1));
  assert.equal(await page.locator('main').getAttribute('data-sidebar-page'),'sidebar-settings');
  await page.screenshot({animations:'disabled',path:'.artifacts/settings-tabs-'+width+'.png'});
  await settings.locator('#sidebar-settings-back').click();
  await settings.waitFor({state:'hidden'});

  const cloud=await open('hosted-open','#desktop-cloud-page','سایت نمونهٔ من');
  const hover=cloud.locator('[data-refresh]');await hover.hover();assert(await hover.evaluate(el=>getComputedStyle(el).boxShadow==='none'));
  await page.screenshot({animations:'disabled',path:'.artifacts/new-cloud-page-'+width+'.png'});
  await cloud.getByText('سایت نمونهٔ من',{exact:true}).click();
  const project=page.getByRole('dialog',{name:'پروژه‌های فضای کار'});
  await project.getByText('نمونهٔ تست پروژه',{exact:true}).waitFor();
  await project.getByRole('button',{name:'بستن'}).click();
  await cloud.locator('[data-close]').click();
  await cloud.waitFor({state:'detached'});
  const tools=await open('integrations-open','#tools-page','مهارت‌های پروژه');
  const skills=tools.locator('.integration-discover');
  assert.equal(await skills.evaluate(el=>el.open),false);
  assert.equal(await tools.locator('[data-panel=mcp]').count(),0);
  assert(await tools.getByRole('button',{name:'مرورگر',exact:true}).isVisible());
  await tools.getByText('هنوز مهارتی اضافه نشده است.',{exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelector('#tools-page [role=status]').textContent==='');
  await page.screenshot({animations:'disabled',path:'.artifacts/new-tools-page-'+width+'.png'});
  if(width===320){
   await skills.getByText('مهارت‌های آماده',{exact:true}).click();
   assert(await skills.getByText('Windows Check',{exact:true}).isVisible());
   await tools.getByText('افزودن مهارت',{exact:true}).click();
   const folder=tools.getByLabel('پوشهٔ مهارت');
   await folder.setInputFiles(skillFolder);
   await tools.locator('.file-control-name').filter({hasText:'fixture-skill-files-'+process.pid}).waitFor();
   await page.waitForFunction(()=>document.querySelector('#tools-page [data-skill-form] [name=name]').value==='folder-fixture');
   await page.screenshot({animations:'disabled',path:'.artifacts/new-skill-file-320.png'});
   await tools.getByRole('button',{name:'مرورگر',exact:true}).click();
   await tools.getByRole('button',{name:'فعال کردن مرورگر',exact:true}).click();
   await tools.getByRole('button',{name:'غیرفعال کردن مرورگر',exact:true}).waitFor();
  }
  await tools.getByRole('button',{name:'بازگشت',exact:true}).click();
  await tools.waitFor({state:'hidden'});
  const mcp=await open('mcp-open','#mcp-page','هنوز سروری اضافه نشده است.');
  assert.equal(await mcp.locator('[data-panel=skills]').count(),0);
  assert(await mcp.getByText('افزودن سرور MCP',{exact:true}).isVisible());
  assert.equal(await mcp.locator('.integration-discover').evaluate(el=>el.open),false);
  await page.waitForFunction(()=>document.querySelector('#mcp-page [role=status]').textContent==='');
  await page.screenshot({animations:'disabled',path:'.artifacts/new-mcp-page-'+width+'.png'});
  await mcp.getByText('افزودن سرور MCP',{exact:true}).click();
  await mcp.locator('[name=type]').click();
  await page.locator('dialog.picker[open]').getByRole('button',{name:'محلی · فرمان',exact:true}).click();
  assert(await mcp.locator('[data-local] textarea').isVisible());
  await mcp.getByRole('button',{name:'بازگشت',exact:true}).click();
  await mcp.waitFor({state:'hidden'});
  const imp=await open('import-open','#import-dialog');
  const input=imp.locator('#import-file');
  assert(await input.evaluate(el=>el.closest('.file-control')?.querySelector('.file-control-name').textContent==='فایلی انتخاب نشده'));
  const part=imp.locator('.file-control');
  const native=page.waitForEvent('filechooser');
  await input.click();
  const chooser=await native;
  const name='یک-نام-طولانی-برای-آزمایش-فایل-گفتگو.md';
  await chooser.setFiles({name,mimeType:'text/markdown',buffer:Buffer.from('fixture')});
  await part.getByText(name,{exact:true}).waitFor();
  await input.focus();
  assert(await part.evaluate(el=>el.getBoundingClientRect().right<=innerWidth&&el.scrollWidth<=el.clientWidth));
  await page.screenshot({animations:'disabled',path:'.artifacts/new-import-file-'+width+'.png'});
  await input.evaluate(el=>el.form.reset());
  await part.getByText('فایلی انتخاب نشده',{exact:true}).waitFor();
  await imp.locator('#import-close').click();
  await imp.waitFor({state:'hidden'});
 }
 ready=false;
 const cloud=await open('hosted-open','#desktop-cloud-page','هنوز فضای کار ابری نداری.');
 await page.keyboard.press('Escape');
 await cloud.waitFor({state:'detached'});
 assert.deepEqual(writes.filter(w=>w.kind!=='skill'),[{kind:'browser',enabled:true}]);assert.equal(writes.filter(w=>w.kind==='skill').length,1);
 assert.deepEqual(errors,[]);
 console.log('PASS: independent Cloud, Tools and MCP pages, project/empty states, quiet hover, custom select and preserved settings, at 1440/390/320');
}finally{await browser.close();await app.close();}
