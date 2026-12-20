import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const b=await chromium.launch({channel:'msedge'});
try{
 for(const width of [320,390,1440]) {
  const p=await b.newPage({viewport:{width,height:720}});
  await p.route('https://models.test/**',async r=>{
   const path=new URL(r.request().url()).pathname;
   if(path==='/fonts/YekanBakh.ttf')return r.fulfill({status:404});
   if(path!=='/')return r.fulfill({contentType:path.endsWith('.css')?'text/css':path.endsWith('.woff2')?'font/woff2':path.endsWith('.svg')?'image/svg+xml':'text/javascript',body:await readFile(new URL('../web'+path,import.meta.url))});
   return r.fulfill({contentType:'text/html',body:`<html lang="fa" dir="rtl"><meta charset="utf-8"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/model-cost.css"><link rel="stylesheet" href="/model-dialog.css"><style>select{max-width:100%}</style><button id="choose">انتخاب مدل</button><button id="chooseRestricted">مدل بدون رایگان</button><button id="chooseTiers">مدل با دسته‌های تعرفه</button><select id="model"></select><select id="primary"></select><select id="execution"></select><select id="restricted"></select><script type=module>
   import {renderModelPicker as render} from "/model-policy.js";
   import {picker} from "/components.js";
   const models=[{id:"domestic",name:"مدل کدنویسی داخلی",provider:"پاستا",input_modalities:["image","pdf"],input_toman_per_million:1200,output_toman_per_million:3000,hostingCountry:"IR",supported_parameters:["tools"]},{id:"premium",provider:"Moonshot",supported_parameters:["tools","reasoning_effort","response_format"]},{id:"chat:free",supported_parameters:[]},{id:"tool:free",name:"مدل رایگان ابزارپذیر",input_toman_per_million:0,output_toman_per_million:0,supported_parameters:["tools"]},{id:"unknown",input_toman_per_million:null,output_toman_per_million:null}];
   render(primary,models);render(execution,models,{execution:true});render(restricted,models.slice(0,2));render(model,models);choose.onclick=()=>{render(model,models);picker(model,models);};chooseRestricted.onclick=()=>{const available=models.slice(0,2);render(model,available);picker(model,available);};chooseTiers.onclick=()=>{const available=[100,500,2000].map((rate,i)=>({id:"tier-"+i,name:"Very Long English Model Title with Reasoning and Document Analysis Version 123456789 Tier "+i,provider:"Moonshot",input_modalities:["image","pdf"],input_toman_per_million:rate*1000000,output_toman_per_million:rate*1000000,context_length:32768*(i+1),supported_parameters:["tools"]}));render(model,available);picker(model,available,undefined,undefined,undefined,undefined,{local:true,directImageModels:["tier-0","tier-1","tier-2"],directPdfModels:["tier-0","tier-1","tier-2"]});};
   </script>`});
  });
  await p.goto('https://models.test/');
  assert.equal(await p.locator('#primary optgroup').count(),5);
  assert.equal(await p.locator('#execution option').count(),3);
  assert.equal(await p.locator('#restricted option:disabled').count(),1);
  assert.equal(await p.locator('#primary option[value="unknown"]').evaluate(x=>x.parentElement.label),'سایر مدل‌ها');
  await p.locator('#primary').selectOption('tool:free');
  assert.equal(await p.locator('#primary').inputValue(),'tool:free');
  assert.ok((await p.locator('#primary').boundingBox()).width<=width);
  await p.locator('#choose').click();
  const dialog=p.locator(".pa-model-shell[open]");
  await dialog.locator(".pa-model-original-tabs").waitFor();
  assert.equal(await dialog.locator("nav>button:visible").count(),0);
  const models=dialog.locator("[data-screen=models]"),rates=dialog.locator("[data-screen=rates]");
  const chooseFeature=async name=>{await models.getByRole("button",{name:/^دسته‌بندی مدل‌ها/}).click();await models.locator(".pa-category-select").getByRole("button",{name,exact:true}).click();};
  await chooseFeature("تحلیل تصویر");
  assert.equal(await models.locator(".pa-model-option").count(),1);
  assert.match(await models.locator(".pa-model-option").innerText(),/کدنویسی داخلی/);
  await chooseFeature("تحلیل و استدلال");
  assert.match(await models.locator(".pa-model-option").innerText(),/premium/);
  await chooseFeature("رایگان");assert.equal(await models.locator(".pa-model-option").count(),2);
  await chooseFeature("همهٔ مدل‌ها");
  const row=models.locator('[data-model-id="domestic"]');
  const radius=()=>row.evaluate(el=>getComputedStyle(el).borderTopLeftRadius);
  const rest=await radius();assert(parseFloat(rest)>=8);await row.hover();assert.equal(await radius(),rest);
  assert.equal(await models.locator(".pa-tariff").count(),0);
  await dialog.locator("[data-panel=rates]").click();
  assert.match(await rates.locator(".pa-rate-unit").innerText(),/تومان.*میلیون توکن/);
  await rates.locator("[data-rate=input]").click();
  assert.equal(await rates.locator('[data-model-id="domestic"] .pa-tariff').innerText(),"1,200");
  assert.match(await rates.locator('[data-model-id="unknown"] .pa-tariff').innerText(),/نامشخص/);
  const before=await p.locator("#model").inputValue();
  await rates.locator('[data-model-id="domestic"]').click();
  const detail=dialog.locator("[data-screen=estimate]");
  assert.equal(await p.locator("dialog[open]").count(),1);
  await detail.getByRole("textbox",{name:"متن درخواست"}).fill("یک نمونهٔ CSS بنویس.");
  await detail.locator(".pa-model-cost-manual>summary").click();
  await detail.locator("[data-cost-count=input]").fill("100000");
  await detail.locator("[data-cost-count=output]").fill("10000");
  await detail.locator("[data-cost-count=runs]").fill("3");
  assert.match(await detail.locator("[data-cost-value=total]").innerText(),/450 تومان/);
  await detail.locator("[data-cost-compare]").click();
  assert.equal(await rates.locator('[data-model-id="domestic"] .pa-tariff').innerText(),"450");
  assert.equal(await p.locator("#model").inputValue(),before);
  await dialog.locator("[data-panel=models]").click();
  await models.getByRole("searchbox").fill("میزبانی ایران");
  await p.keyboard.press("ArrowDown");await p.keyboard.press("Enter");
  await dialog.waitFor({state:"detached"});
  assert.equal(await p.locator("#model").inputValue(),"domestic");
  await p.locator("#chooseRestricted").click();
  await chooseFeature("رایگان");
  assert.match(await models.innerText(),/مدل رایگانی/);
  await p.keyboard.press("Escape");await dialog.waitFor({state:"detached"});
  for(const [lang,dir] of [["fa","rtl"],["en","ltr"]]){
    await p.evaluate(([lang,dir])=>{document.documentElement.lang=lang;document.documentElement.dir=dir;},[lang,dir]);
    await p.locator("#chooseTiers").click();
    await dialog.locator(".pa-category-select select").evaluate(select=>{select.value="expensive";select.dispatchEvent(new Event("change",{bubbles:true}));});
    const paid=dialog.locator(".pa-model-option-wrap").first();
    const geometry=await paid.evaluate(el=>{
      const bounds=target=>el.querySelector(target).getBoundingClientRect().toJSON();
      const title=el.querySelector(".pa-model-name bdi");
      return {row:el.getBoundingClientRect().toJSON(),name:bounds(".pa-model-name"),price:bounds(".pa-model-category-price"),
        check:bounds(".pa-chosen"),caps:bounds(".pa-model-cap-symbols"),priceText:el.querySelector(".pa-model-category-price").textContent,
        truncated:title.scrollWidth>title.clientWidth};
    });
    const outside=(x,y)=>x.right<=y.left+.5||y.right<=x.left+.5;
    assert.ok(outside(geometry.name,geometry.price)&&outside(geometry.price,geometry.caps)&&outside(geometry.name,geometry.caps)&&outside(geometry.price,geometry.check),JSON.stringify({lang,width,geometry}));
    assert.match(geometry.priceText,/2,000,000,000/);
    assert.ok([geometry.name,geometry.price,geometry.caps].every(r=>r.left>=geometry.row.left&&r.right<=geometry.row.right));
    if(width<400)assert.equal(geometry.truncated,true);
    await paid.locator(".pa-model-cap-icon").first().click();
    await p.locator(".pa-model-capability-dialog[open]").waitFor();
    assert.equal(await dialog.count(),1);
    await p.locator(".pa-model-cap-close").click();
    await p.keyboard.press("Escape");await dialog.waitFor({state:"detached"});
  }
  await p.close();
 }
 console.log("Model filters, native keyboard, exact rates and local comparison pass at 320, 390 and 1440.");
}finally{await b.close();}
