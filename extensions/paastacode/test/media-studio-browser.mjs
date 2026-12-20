import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import externalLinks from '../desktop/external-links.cjs';
process.env.PAASTACODE_HOME=resolve('.artifacts/media-studio-'+process.pid);
const {startServer}=await import('../src/server.mjs');
const visual=process.env.PAASTACODE_VISUAL;
const owner={id:'12345678-2222-4222-8222-222222222222',tenantId:'12345678-3333-4333-8333-333333333333',name:'حساب آزمایشی'};
const account={origin:'https://console.paasta.cloud',credentials:{token:'fixture-no-network'},async context(){return {account:owner,models:[]};}};
const app=await startServer({account,runtime:{url:null,async stop(){}}});
const browser=await chromium.launch({channel:'msedge',headless:true});
async function pickStudioFilter(dialog,key,val){
  const native=dialog.locator('select[data-media-filter='+key+']');
  const control=native.locator('xpath=..').getByRole('combobox');
  await control.waitFor();
  const index=await native.evaluate((el,target)=>[...el.options].findIndex(option=>option.value===target),val);
  assert.ok(index>=0);
  const press=key=>control.press(key,{delay:35});
  await press('Enter');
  const menu=control.locator('xpath=..').getByRole('listbox');
  await menu.waitFor();
  await press('Home');
  for(let i=0;i<index;i++)await press('ArrowDown');
  const targetId=await menu.getByRole('option').nth(index).getAttribute('id');
  assert.equal(await control.getAttribute('aria-activedescendant'),targetId);
  await press('Enter');
  await menu.waitFor({state:'hidden'});
  assert.equal(await native.inputValue(),val);
}

try{
  const page=await browser.newPage({viewport:{width:320,height:740},hasTouch:true});
  await page.route('**/media-studio.js',r=>r.fulfill({path:'web/media-studio.js',contentType:'text/javascript'}));
  await page.route('**/media-studio.css',r=>r.fulfill({path:'web/media-studio.css',contentType:'text/css'}));
  let quotedSeed;
  let posts=0,revision=0,projects=[],keyed=false,keyPosts=0;
  await page.route('**/api/media-studio/**',async r=>{
    const route=new URL(r.request().url()).pathname.split('/').slice(3).join('/');
    if(route==='projects'){
      if(r.request().method()==='POST'){const body=r.request().postDataJSON();assert.equal(body.revision,revision);projects=body.projects;revision++;}
      return r.fulfill({json:{revision,projects}});
    }
    if(route==='key'){
      if(r.request().method()==='POST')keyPosts++;
      return r.fulfill({json:{configured:keyed,source:keyed?'account':null}});
    }
    if(route==='catalog'&&!keyed){
      const published=(id,name,kind,provider,listingGroup)=>({id,name,kind,provider,listingGroup,source:'official-snapshot',publicListing:true,executable:false,params:{},pricing:{known:false}});
      return r.fulfill({json:{authenticated:false,checkedAt:'2026-12-15T13:12:12Z',models:[
        published('image-1','مدل تصویر آزمایشی','image','Google','published-other'),
        published('recraft/recraft-v4.1-vector:image','Recraft: Recraft V4.1 Vector','image','Recraft','named-vector'),
        published('recraft/recraft-v4.1-flash:image','Recraft: Recraft V4.1 Flash','image','Recraft','named-fast'),
        published('bytedance/seedance-2.5-flash:video','ByteDance: Seedance 2.5 Flash','video','ByteDance','named-fast'),
        published('bytedance/seedance-2.0-mini:video','ByteDance: Seedance 2.0 Mini','video','ByteDance','named-lite')
      ]}});
    }
    if(route==='catalog')return r.fulfill({json:{authenticated:keyed,models:[
      {id:'google/gemini-2.5-flash-image:image',name:'Nano Banana',kind:'image',params:{sizes:['1024x1024','2048x2048']},pricing:{known:false,inputTomanPerMillion:0,outputTomanPerMillion:15360000}},
      {id:'unrelated-image',name:'Nano Banana',kind:'image',params:{},pricing:{known:false,inputTomanPerMillion:null,outputTomanPerMillion:15360000}},
      {id:'image-1',name:'مدل تصویر آزمایشی',kind:'image',provider:'Google',params:{sizes:['1024x1024']},pricing:{known:true,unit:'image',tomanPerUnit:40}},
      {id:'motion-frame',name:'مدل تصویر به ویدیو',kind:'video',provider:'ارائه‌دهنده الف',params:{durations:[5],firstFrame:true,requiresFirstFrame:true},pricing:{known:true,unit:'second',tomanPerUnit:40}},
      {id:'video-tokens',name:'مدل توکنی آزمایشی',kind:'video',provider:'ارائه‌دهنده ج',params:{},pricing:{known:false,inputTomanPerMillion:2000000,outputTomanPerMillion:5000000}},
      {id:'video-tiered',name:'مدل تعرفهٔ متغیر',kind:'video',provider:'ارائه‌دهنده د',params:{durations:[5,10],resolutions:['720p','1080p']},pricing:{known:true,unit:'second',tiers:[{resolution:'720p',tomanPerUnit:21245.952},{resolution:'1080p',tomanPerUnit:76482.364}]}},
      {id:'video-no-rate',name:'مدل بدون نرخ',kind:'video',provider:'ارائه‌دهنده د',params:{},pricing:{known:false}},
      {id:'video-1',name:'مدل ویدیو آزمایشی',kind:'video',provider:'ارائه‌دهنده ب',params:{durations:[5,10],resolutions:['720p'],audioControl:true,seed:true},pricing:{known:true,unit:'second',tomanPerUnit:30}}
    ]}});
    if(route==='quote'){
      const input=r.request().postDataJSON();quotedSeed=input.seed;assert.equal(input.confirmed,undefined);assert.equal(input.requestId,undefined);
      if(!input.duration)return r.fulfill({status:409,json:{error:'No verified quote'}});
      return r.fulfill({json:{known:true,source:'official-api',currency:'TOMAN',kind:input.kind,model:input.model,totalToman:input.duration*30,
       components:[{code:'video',quantity:input.duration,unit:'second',unitPriceToman:30,subtotalToman:input.duration*30}]}});
    }
    if(route==='jobs'&&r.request().method()==='POST'){
      posts++;const body=r.request().postDataJSON();assert.equal(body.model,'video-1');assert.equal(body.seed,0);assert.equal(body.duration,10);assert.equal(body.confirmed,true);assert.equal(body.maxToman,300);
      return r.fulfill({json:{id:'fixture-job',status:'succeeded'}});
    }
    if(route==='jobs')return r.fulfill({json:{jobs:[{id:'fixture-job',model:'video-1',kind:'video',status:'succeeded'}]}});
    if(route.endsWith('/content'))return r.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==','base64')});
    return r.fulfill({json:{id:'fixture-job',status:'succeeded'}});
  });
  if(process.env.PAASTACODE_TEST_GLASS==="1")await page.addInitScript(()=>localStorage.setItem("paastacode-appearance",JSON.stringify({glass:"liquid"})));
  const preview=new URL(app.launchUrl);preview.searchParams.set('preview','1');await page.goto(preview.href);await page.locator('#billing-open').waitFor({state:'attached'});await page.waitForFunction(()=>!document.querySelector('#billing-open').hidden);await page.locator('#studio-start').click();
  const view=page.locator('#media-studio-page');
  await view.waitFor({timeout:5000});
  if(process.env.PAASTACODE_TEST_GLASS==="1"){
   for(const cls of [".media-studio-compose",".media-studio-preview"]){
     const skin=await view.locator(cls).evaluate(el=>{const c=getComputedStyle(el);return [c.getPropertyValue("--pc-glass-treated").trim(),c.backgroundImage,c.backgroundColor]});
    assert.deepEqual(skin.slice(0,2),["card","none"]);
    assert.match(skin[2],/rgba|color\(srgb/);
   }
  }

  if(process.env.PAASTACODE_TEST_GLASS==="1"){
    const style=selector=>view.locator(selector).evaluate(el=>{
      const c=getComputedStyle(el);return [c.backgroundColor,c.backgroundImage,getComputedStyle(el.querySelector(":scope>.pc-vaso-host>[data-vaso]")??el).backdropFilter];
    });
    const output=await style(".media-studio-output"),panel=await style(".media-studio-mode-panel");
    assert.equal(panel[0],"rgba(0, 0, 0, 0)","avoid rectangular background behind Studio controls");
    assert.match(output[0],/rgba|color[(]srgb/);
    assert.equal(output[1],"none");
    assert.match(output[2],/vaso-g|blur/);
    await page.setViewportSize({width:1440,height:950});
    await view.evaluate(el=>el.style.setProperty("max-inline-size","560px","important"));
    assert.equal(await view.locator(".media-studio-layout").evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(" ").length),1,"narrow Studio inside wide app must stack");
    assert.ok(await view.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await view.evaluate(el=>el.style.removeProperty("max-inline-size"));
    await page.setViewportSize({width:320,height:740});
  }
  await view.locator('option[value=image-1]').waitFor({state:'attached',timeout:5000});
  assert.equal(await view.locator('select[data-model-picker]').isDisabled(),false);
  await view.locator('select[data-model-picker]').tap();
  const imagePicker=page.locator('dialog.media-model-menu[open]');
  await imagePicker.locator('.provider-badge[data-provider=google]').waitFor();
  assert.equal(await imagePicker.locator('.media-catalog-section').count(),3);
  assert.equal(await imagePicker.getByRole('heading',{name:'برداری (Vector)',exact:true}).count(),1);
  assert.equal(await imagePicker.getByRole('heading',{name:'بدون برچسب نسخه',exact:true}).count(),1);
  const labels=await imagePicker.locator('select[data-media-filter=category] option').allTextContents();
  assert.ok(labels.includes('برداری (Vector)')&&!labels.includes('فهرست عمومی'));
  await pickStudioFilter(imagePicker,'category','برداری (Vector)');
  assert.equal(await imagePicker.locator('button[data-media-choice]').count(),1);
  assert.equal(posts,0);

  await page.keyboard.press('Escape');
  await imagePicker.waitFor({state:'detached'});
  await view.getByRole('button',{name:'ویدیو',exact:true}).click();
  await view.locator('select[data-model-picker]').tap();
  const publicVideo=page.locator('dialog.media-model-menu[open]');
  await publicVideo.getByRole('heading',{name:'نسخهٔ سبک (Lite / Mini)',exact:true}).waitFor();
  assert.equal(await publicVideo.locator('.media-catalog-section').count(),2);
  assert.equal(await publicVideo.locator('button[data-media-choice]').count(),2);
  assert.ok(await publicVideo.locator('.media-picker-listing-note').isVisible());
  if(visual) await publicVideo.screenshot({path:'.artifacts/visual-'+visual+'-public-video-groups-320.png'});
  await page.keyboard.press('Escape');
  await publicVideo.waitFor({state:'detached'});
  await view.getByRole('button',{name:'تصویر',exact:true}).click();

  await view.locator('select[data-model-picker]').selectOption('image-1');
  assert.equal(await view.locator('select[data-model-picker]').inputValue(),'image-1');
  assert.equal(await view.locator('.media-studio-dock button.primary').isDisabled(),true);
  assert.equal(await view.locator('input[type=password]').isVisible(),false);
  await view.getByText('راهنمای راه‌اندازی و هزینه',{exact:true}).click();
  const setup=view.locator('.media-studio-usage-guide');
  assert.equal(await setup.getByRole('link',{name:'کلیدهای AI در کنسول پاستا'}).getAttribute('href'),'https://console.paasta.cloud/ai/keys');
  assert.match(await setup.innerText(),/کیف پول/);
  assert.match(await setup.innerText(),/پیشرفته: کلید جداگانه/);
  assert.equal(await setup.locator('li').count(),3);
  const finalHelp=setup.getByRole('link',{name:'مستندات رسمی ویدیو'});
  await finalHelp.scrollIntoViewIfNeeded();
  assert.ok(await finalHelp.evaluate(el=>{
    const rect=el.getBoundingClientRect(),at=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
    return rect.bottom<=innerHeight+1&&el.contains(at);
  }),"Studio help link is not covered by the dock");

  if(visual)await setup.screenshot({path:'.artifacts/visual-'+visual+'-media-setup-320.png'});
  await view.getByText('راهنمای راه‌اندازی و هزینه',{exact:true}).click();
  const projectSettings=view.locator('.media-studio-projects');
  await projectSettings.locator('summary').click();
  assert.equal(await projectSettings.locator('.media-studio-current-project').isVisible(),false);
  assert.equal(await projectSettings.locator('.media-studio-project-switch').isVisible(),false);
  if(visual)await projectSettings.screenshot({path:'.artifacts/visual-'+visual+'-media-projects-320.png'});
  await projectSettings.locator('summary').click();

  if(visual){
    await page.setViewportSize({width:1440,height:950});
    await setup.locator('summary').click();
    await projectSettings.locator('summary').click();
    await view.screenshot({path:'.artifacts/visual-'+visual+'-media-open-1440.png'});
    await setup.locator('summary').click();
    await projectSettings.locator('summary').click();
  }
  for(const width of [320,390,1440]){
    await page.setViewportSize({width,height:800});
    assert(await view.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  await page.setViewportSize({width:320,height:740});
  await view.locator('.media-studio-connection>summary').click();
  assert.equal(await view.locator('.media-studio-manual').isVisible(),true);
  const keyDashboard='https://console.paasta.cloud/ai/keys';
  assert.equal(externalLinks.allowedExternal(keyDashboard,'https://console.paasta.cloud'),true);
  assert.equal(externalLinks.allowedExternal(keyDashboard+'?code=fixture','https://console.paasta.cloud'),false);
  let browserOpens=0;
  await page.context().route(keyDashboard,r=>{browserOpens++;return r.fulfill({contentType:'text/html',body:'<title>Isolated media key dashboard fixture</title>'});});
  const browserShortcut=view.locator('.media-key-browser-link');
  assert.equal(await browserShortcut.getAttribute('href'),keyDashboard);
  assert.equal(await browserShortcut.getAttribute('rel'),'noopener noreferrer');
  assert.equal(await browserShortcut.isVisible(),true);
  assert.ok(await view.getByText('اگر دسترسی رسانه روی حساب فعال نیست',{exact:false}).isVisible());
  const popupPromise=page.waitForEvent('popup');
  await browserShortcut.click();
  const popup=await popupPromise;
  await popup.waitForLoadState();
  assert.equal(popup.url(),keyDashboard);assert.equal(browserOpens,1);
  assert.equal(await popup.evaluate(()=>window.opener),null);
  await popup.close();
  assert.equal(keyPosts,0);assert.equal(posts,0);

  assert.equal(await view.locator('input[type=password]').isVisible(),false);
  keyed=true;
  await view.locator('.media-studio-key-panel button').first().click();
  await view.locator('.media-studio-connection[data-connected=true]').waitFor();
  assert.equal(await view.locator('.media-studio-manual').isVisible(),false);
  assert.equal(keyPosts,0);
  await view.locator('.media-studio-connection>summary').click();
  assert.equal(await view.evaluate(el=>!el.matches(':modal')&&el.scrollWidth<=el.clientWidth),true);
  {
    const picker=view.locator('select[data-model-picker]');
    const dialog=page.locator('dialog.media-studio-rate-dialog');
    const create=view.locator('.media-studio-dock button.primary');
    const text=view.locator('textarea').first();
    await picker.selectOption('google/gemini-2.5-flash-image:image');
    await text.fill('Fixture, no generation');
    await view.locator('.media-studio-price').filter({hasText:'19,814'}).waitFor();
    assert.equal(await create.isDisabled(),true);
    await view.locator('.media-price-launch').click();
    await dialog.locator('.media-token-standard').filter({hasText:'19,814'}).waitFor();
    assert.match(await dialog.innerText(),/۱۰۲۴×۱۰۲۴/);
    await dialog.locator('[data-token-scenario=input]').fill('80');
    await dialog.locator('[data-token-scenario=count]').fill('2');
    assert.match(await dialog.locator('.media-token-result').innerText(),/39,628.8/);
    assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));
    if(visual)await dialog.screenshot({path:'.artifacts/visual-'+visual+'-media-token-320.png'});
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'detached'});
    await view.locator('.media-studio-advanced>summary').click();
    const size=view.getByRole('combobox',{name:'ابعاد',exact:true});
    await size.press('Enter');await size.press('End');await size.press('Enter');
    assert.equal(await view.locator('select[aria-label="ابعاد"]').inputValue(),'1');
    await view.locator('.media-price-launch').click();
    assert.equal(await dialog.locator('.media-token-standard').count(),0);
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'detached'});
    await picker.selectOption('unrelated-image');
    await view.locator('.media-price-launch').click();
    assert.equal(await dialog.locator('.media-token-standard').count(),0);
    assert.equal(await dialog.locator('[data-token-scenario=output]').inputValue(),'1000');
    await dialog.locator('[data-token-scenario=output]').fill('1290');
    await dialog.locator('[data-token-scenario=input]').fill('1');
    assert.match(await dialog.locator('.media-token-result').innerText(),/جمع نامشخص/);
    await dialog.locator('[data-token-scenario=input]').fill('0');
    assert.match(await dialog.locator('.media-token-result').innerText(),/19,814.4/);
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'detached'});
    assert.equal(await create.isDisabled(),true);
    assert.equal(posts,0);
    await picker.selectOption('image-1');
    await text.fill('');
  }
  const motion=await view.evaluate(studio=>{
    const tabs=studio.querySelector('.media-studio-types'),panel=studio.querySelector('.media-studio-mode-panel');
    tabs.querySelector('button[aria-label="ویدیو"]').click();
    const enabled=panel.getAnimations().length>0;
    document.documentElement.dataset.prefMotion='reduce';
    tabs.querySelector('button[aria-label="تصویر"]').click();
    const suppressed=panel.getAnimations().length===0;
    delete document.documentElement.dataset.prefMotion;
    tabs.querySelector('button[aria-label="ویدیو"]').click();
    return {enabled,suppressed};
  });
  assert.deepEqual(motion,{enabled:true,suppressed:true});
  assert.equal(await view.getByRole('button',{name:'ویدیو',exact:true}).getAttribute('aria-pressed'),'true');
  assert(await view.getByText('بعد از ساخت، ویدیو اینجا آمادهٔ پخش و دانلود می‌شود.').isVisible());
  assert.equal(await view.getByRole('combobox',{name:'مدت (ثانیه)',exact:true}).isVisible(),false);
  assert(await view.locator('.media-studio-header-actions').evaluate(el=>{
    const center=x=>{const r=x.getBoundingClientRect();return r.top+r.height/2;};
    return Math.abs(center(el.querySelector('summary'))-center(el.querySelector('#media-studio-back')))<1&&
      !!el.querySelector('#media-studio-back svg')&&getComputedStyle(el.querySelector('#media-studio-back'),'::before').content==='none';
  }));
  const reactMode=view.locator('.media-studio-types [data-react-control=discrete-tabs]');
  assert.equal(await reactMode.getByRole('button',{pressed:true}).getAttribute('aria-label'),'ویدیو');
  for(const width of [320,390,1440]){
    await page.setViewportSize({width,height:800});
    await reactMode.evaluate(group=>Promise.all(group.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{}))));
    const geometry=await reactMode.evaluate(group=>{
      const tabs=Array.from(group.querySelectorAll('button'));
      const [image,video]=tabs.map(tab=>tab.getBoundingClientRect());
      const center=rect=>rect.y+rect.height/2;
      return {rtl:image.x>video.x,equal:Math.abs(image.width-video.width)<1&&Math.abs(image.height-video.height)<1,
        aligned:tabs.every(tab=>Math.abs(center(tab.getBoundingClientRect())-center(tab.querySelector('svg').getBoundingClientRect()))<1),
        text:tabs.map(tab=>[getComputedStyle(tab,'::after').content,getComputedStyle(tab,'::after').lineHeight])};
    });
    assert(geometry.rtl&&geometry.equal&&geometry.aligned,JSON.stringify({width,...geometry}));
    assert.deepEqual(geometry.text.map(([text])=>JSON.parse(text)),['تصویر','ویدیو']);
    assert.equal(geometry.text[0][1],geometry.text[1][1]);
    if(visual) await reactMode.screenshot({path:'.artifacts/visual-'+visual+'-studio-tabs-'+width+'.png'});
  }
  await page.setViewportSize({width:320,height:740});
  assert.equal(await reactMode.evaluate(el=>getComputedStyle(el).display),'grid');
  const originalStudioTab=await view.evaluate(el=>el.dataset.studioKind);
  const nextStudioTab=originalStudioTab==="video"?"image":"video";
  const studioMotionStrip=reactMode.locator(".pc-farsify-tabstrip");
  await studioMotionStrip.evaluate(group=>{
    window.pcStudioFrames=[];
    const until=performance.now()+700;
    const frame=()=>{
      window.pcStudioFrames.push(getComputedStyle(group,"::before").transform);
      if(performance.now()<until)requestAnimationFrame(frame);
    };requestAnimationFrame(frame);
  });
  const clickStudioKind=kind=>reactMode.locator("button").nth(kind==="image"?0:1).click();
  await clickStudioKind(nextStudioTab);
  await page.waitForFunction(()=>new Set(window.pcStudioFrames).size>=5);
  await page.emulateMedia({reducedMotion:"reduce"});
  assert.equal(await studioMotionStrip.evaluate(el=>getComputedStyle(el,"::before").transitionDuration),"0s");
  await clickStudioKind(originalStudioTab);
  await page.emulateMedia({reducedMotion:"no-preference"});
  const model=view.getByLabel('مدل',{exact:true});
  const frame=view.getByLabel('تصویر فریم اول (الزامی)',{exact:true});
  const png=Buffer.from(await page.evaluate(()=>{const sample=document.createElement('canvas');sample.width=sample.height=16;const ctx=sample.getContext('2d');ctx.fillStyle='#3877b3';ctx.fillRect(0,0,16,16);return sample.toDataURL('image/png').split(',')[1];}),'base64');
  await frame.evaluate(el=>el.scrollIntoView({block:'center'}));
  const openFrame=page.waitForEvent('filechooser');
  await frame.tap();
  await (await openFrame).setFiles({name:'frame-first.png',mimeType:'image/png',buffer:png});
  await view.locator('.file-control-name').filter({hasText:'frame-first.png'}).waitFor();
  const thumb=view.getByRole('img',{name:'پیش‌نمایش فریم اول'});
  await thumb.waitFor();await thumb.evaluate(img=>img.decode());
  assert.equal(await thumb.evaluate(img=>img.naturalWidth),16);
  if(visual)await view.locator('.media-studio-frame').screenshot({path:'.artifacts/visual-'+visual+'-frame-file-320.png'});
  await frame.setInputFiles({name:'not-an-image.txt',mimeType:'text/plain',buffer:Buffer.from('fixture')});
  await view.locator('.file-control-name').filter({hasText:'فایلی انتخاب نشده'}).waitFor();
  assert(await view.getByRole('img',{name:'پیش‌نمایش فریم اول'}).isHidden());
  await model.tap();
  const chooser=page.locator('dialog.media-model-menu[open]');
  await chooser.waitFor();
  assert.equal(await chooser.getByRole('heading',{name:'از تصویر به ویدیو',exact:true}).count(),1);
  assert.equal(await chooser.getByRole('heading',{name:'از متن به ویدیو',exact:true}).count(),1);
  assert.equal(await chooser.locator('.media-catalog-section').count(),2);
  assert.equal(await chooser.locator('.media-provider-section').count(),0);
  assert.equal(await chooser.locator('.options .media-picker-tariff').count(),5);
  const metered=chooser.locator('.media-picker-tariff[data-model=video-tokens]');
  assert.match(await metered.innerText(),/5,200 تومان/);
  assert.match(await metered.innerText(),/100 ورودی.*1,000 خروجی.*1 نوبت/);
  assert.match(await chooser.locator('.media-picker-tariff[data-model=video-tiered]').innerText(),/106,229.76 تا 382,411.82 تومان.*فقط خروجی 5 ثانیه/s);
  assert.match(await chooser.locator('.media-picker-tariff[data-model=video-no-rate]').innerText(),/تعرفه در دسترس نیست.*نرخ سازگار منتشر نشده/s);
  await metered.click();
  const meteredDetails=page.locator('dialog.media-studio-rate-dialog[open]');
  assert.match(await meteredDetails.locator('.media-token-reference').innerText(),/5,200 تومان/);
  await meteredDetails.locator('[data-token-scenario=count]').fill('2');
  assert.match(await meteredDetails.locator('.media-token-result').innerText(),/10,400 تومان/);
  assert.equal(posts,0);
  await page.keyboard.press('Escape');
  await meteredDetails.waitFor({state:'detached'});
  assert(await chooser.getByRole('group',{name:'فیلتر مدل‌ها'}).isVisible());
  const tier=chooser.locator('.media-picker-tariff[data-model=video-1]');
  await tier.click();
  const prices=page.locator('dialog.media-studio-rate-dialog[open]');
  await prices.waitFor();
  assert.match(await prices.innerText(),/30 تومان/);
  assert.equal(posts,0);
  await page.keyboard.press('Escape');
  await prices.waitFor({state:'detached'});
  assert.equal(await chooser.evaluate(e=>e.contains(document.activeElement)),true);
  for(const [width,height] of [[1440,900],[390,740],[320,540]]){
    await page.setViewportSize({width,height});
    assert(await chooser.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&el.scrollWidth<=el.clientWidth+1;}));
    const range=chooser.locator('.media-picker-tariff[data-model=video-tiered]');
    const layout=await range.evaluate(button=>{
      const row=button.closest('.media-picker-model'),choice=row.querySelector('[data-media-choice]');
      const a=button.getBoundingClientRect(),b=choice.getBoundingClientRect();
      let textFits=true;
      for(const field of button.children){
        const measured=document.createRange();measured.selectNodeContents(field);
        for(const rect of measured.getClientRects())if(rect.left<a.left-1||rect.right>a.right+1)textFits=false;
      }
      return {textFits,scrollFits:button.scrollWidth<=button.clientWidth+1&&row.scrollWidth<=row.clientWidth+1,
        stacked:a.top>=b.bottom-1};
    });
    assert(layout.textFits&&layout.scrollFits,JSON.stringify(layout));
    assert(!layout.stacked,'price and model share one row at '+width);
    if(visual){await range.scrollIntoViewIfNeeded();await chooser.screenshot({path:'.artifacts/visual-'+visual+'-media-model-'+width+'.png'});}
  }
  await page.setViewportSize({width:320,height:740});
  await pickStudioFilter(chooser,'provider','ارائه‌دهنده ب');
  assert.equal(await chooser.locator('.options button[data-media-choice]:enabled').count(),1);
  assert.match(await chooser.locator('.options button[data-media-choice]:enabled').innerText(),/مدل ویدیو آزمایشی/);
  await pickStudioFilter(chooser,'category','از تصویر به ویدیو');
  assert(await chooser.locator('.picker-empty').isVisible());
  await chooser.getByRole('button',{name:'پاک کردن فیلترها'}).click();
  assert.equal(await chooser.locator('.options button[data-media-choice]:enabled').count(),5);
  const search=chooser.getByRole('searchbox');
  await search.fill('هیچ مدل');
  assert(await chooser.locator('.picker-empty').isVisible());
  await search.fill('video-1');
  await search.press('ArrowDown');
  await page.keyboard.press('Enter');
  await chooser.waitFor({state:'detached'});
  assert.equal(await model.inputValue(),'video-1');
  await page.waitForFunction(()=>document.querySelector('#media-studio-page select[data-model-picker]')===document.activeElement);
  await view.getByText('تنظیمات خروجی',{exact:true}).click();
  const duration=view.getByRole('combobox',{name:'مدت (ثانیه)',exact:true});
  await duration.press('Enter');await duration.press('End');await duration.press('Enter');
  assert.equal(await view.locator('select[aria-label="مدت (ثانیه)"]').inputValue(),'1');
  const seed=view.locator('[data-media-seed]');
  await seed.fill('4294967296');
  assert.match(await view.locator('.media-studio-price').innerText(),/بذر تصادفی/);
  assert.equal(await view.locator('.media-studio-dock button.primary').isDisabled(),true);
  await seed.fill('0');
  await model.tap();
  await chooser.waitFor();
  const total=chooser.locator('.media-picker-tariff[data-model=video-1]');
  assert.match(await total.innerText(),/300 تومان/);
  assert.match(await total.innerText(),/10 ثانیه/);
  await page.keyboard.press('Escape');
  await chooser.waitFor({state:'detached'});

  await view.getByText('تنظیمات خروجی',{exact:true}).click();
  await view.locator('.studio-examples button').first().click();
  assert.match(await view.getByLabel('پرامپت').inputValue(),/کوهستان/);
  await view.getByLabel('پرامپت').fill('نور صبح روی یک فنجان سرامیکی');
  if(visual){
    for(const width of [1440,390,320]){
      await page.setViewportSize({width,height:900});
      assert(await view.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await view.evaluate(el=>el.scrollTop=0);
      await view.screenshot({path:'.artifacts/visual-'+visual+'-studio-'+width+'.png'});
      if(width===320){
        const position=await view.locator('.media-studio-dock').boundingBox();
        if(position)assert(position.y+position.height<=900,'cost and review stay on screen');
        await view.evaluate(el=>el.scrollTop=el.scrollHeight);
        await view.screenshot({path:'.artifacts/visual-'+visual+'-studio-bottom-'+width+'.png'});
        await view.evaluate(el=>el.scrollTop=0);
      }
    }
    await page.setViewportSize({width:320,height:740});
  }
  await view.locator('.media-studio-price').filter({hasText:'10 ثانیه × 30 تومان = 300 تومان'}).waitFor({timeout:8000});
  assert.equal(quotedSeed,0);
  await view.locator('.media-price-launch').click();
  const detail=page.locator('dialog.media-studio-rate-dialog[open]');
  assert.match(await detail.innerText(),/300 تومان/);
  assert.match(await detail.innerText(),/کاتالوگ رسمی API پاستاکلود/);
  if(visual) await detail.screenshot({path:'.artifacts/visual-'+visual+'-media-rate-320.png'});
  await detail.getByRole('button',{name:'بستن جزئیات تعرفه',exact:true}).click();
  assert.equal(posts,0);
  assert.equal(posts,0);
  await view.getByRole('button',{name:'بررسی و شروع تولید'}).click();
  await page.getByRole('button',{name:'انصراف'}).click();assert.equal(posts,0);
  await view.getByRole('button',{name:'بررسی و شروع تولید'}).click();
  await page.getByRole('button',{name:'تأیید و ارسال'}).click();
  await view.getByRole('link',{name:'دانلود خروجی'}).waitFor();
  assert.equal(posts,1);
  await view.locator('#media-studio-back').click({timeout:5000}).catch(async e=>{console.log(await view.innerText());throw e;});
  await page.locator('#menu').click();await page.locator('#media-studio-open').click();
  assert.equal(await view.getByLabel('پرامپت').inputValue(),'نور صبح روی یک فنجان سرامیکی');
  await projectSettings.locator('summary').click();
  const previousProject=await projectSettings.locator('.media-studio-project-switch select').inputValue();
  await projectSettings.getByRole('button',{name:'پروژهٔ جدید',exact:true}).click();
  const projectControl=view.getByRole('combobox',{name:'رفتن به پروژه',exact:true});
  await projectControl.waitFor();await projectControl.press('Enter');await projectControl.press('Escape');
  assert.equal(await view.isVisible(),true);assert.equal(await projectControl.getAttribute('aria-expanded'),'false');
  await projectControl.press('Enter');await projectControl.press('End');await projectControl.press('Enter');
  assert.equal(await projectSettings.locator('.media-studio-project-switch select').inputValue(),previousProject);
  assert.equal(await view.getByLabel('پرامپت').inputValue(),'نور صبح روی یک فنجان سرامیکی');
  assert.equal(posts,1);
  console.log('PASS: actual 320px workbench, separate Media Studio, allowlisted video inputs, no pre-confirmation POST, one confirmed POST, preview/download and saved project draft');
}finally{await browser.close();await app.close();}

