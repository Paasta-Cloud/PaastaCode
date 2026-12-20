import {chromium} from "playwright";
import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {modelCapabilityFlags} from "../web/model-dialog.js";
const capabilityOnly={id:"listing",input_modalities:["file","image"],input_modalities_source:"paasta-subscription"};
assert.deepEqual(modelCapabilityFlags(capabilityOnly,{local:true}),{image:false,file:true,directPdf:false,tools:false});
assert.deepEqual(modelCapabilityFlags({...capabilityOnly,input_modalities_source:"public"},{local:true}),{image:false,file:false,directPdf:false,tools:false});
assert.equal(modelCapabilityFlags(capabilityOnly,{local:false,directImageModels:["listing"]}).image,false);
const browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined});
try{
 for(const [width,dir,locale] of [[320,"rtl","fa"],[390,"ltr","en"],[1440,"rtl","fa"]]){
 const p=await browser.newPage({viewport:{width,height:720},reducedMotion:"reduce"});
 await p.route("https://models.test/**",async r=>{
  const path=new URL(r.request().url()).pathname;
  if(path!=="/"){
   try{return await r.fulfill({contentType:path.endsWith(".css")?"text/css":path.endsWith(".woff2")?"font/woff2":path.endsWith(".svg")?"image/svg+xml":"text/javascript",body:await readFile(new URL("../web"+path,import.meta.url))});}catch{return r.fulfill({status:404});}
  }
  return r.fulfill({contentType:"text/html",body:`<html lang="${locale}" dir="${dir}" data-desk-locale="${locale}"><meta charset="utf-8"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/model-dialog.css"><button id="openModel">Pick</button><select id="model"></select><script type=module>
   import {renderModelPicker} from "/model-policy.js";import {picker} from "/components.js";
   const models=[{id:"initial",name:"Initial"},{id:"glm",name:"A very long GLM name used for responsive checks",input_modalities_source:"paasta-subscription",input_modalities:["file"],supported_parameters:["tools"]},{id:"other",name:"GLM Direct",input_modalities:["image"],supported_parameters:["tools"]}];
   renderModelPicker(model,models);model.value="initial";
   openModel.onclick=()=>picker(model,models,undefined,undefined,undefined,undefined,{local:true,directImageModels:["other"]});
  </script>`});
 });
 await p.goto("https://models.test/");
 await p.locator("#openModel").click();
 const pane=p.locator(".pa-model-shell[open]"),row=pane.locator(".pa-model-option-wrap").filter({has:p.locator('[data-model-id="glm"]')});
 const file=row.locator('[data-capability="file"]');
 assert.equal(await row.locator('[data-capability="image"]').count(),0);
 assert.equal(await row.locator('[data-capability="tools"]').count(),1);
 const {name,symbol}=await row.evaluate(el=>({name:el.querySelector(".pa-model-name bdi").getBoundingClientRect().toJSON(),symbol:el.querySelector('[data-capability="file"]').getBoundingClientRect().toJSON()}));
 assert.ok(Math.abs((name.y+name.height/2)-(symbol.y+symbol.height/2))<2,"vertical centers "+JSON.stringify({name,symbol}));
 const gap=dir==="rtl"?name.x-symbol.x-symbol.width:symbol.x-name.x-name.width;
 assert.ok(gap>=-0.1&&gap<10,"capability icons should be directly after the model name: "+gap);
 await file.focus();await p.keyboard.press("Enter");
 const details=p.locator(".pa-model-capability-dialog[open]");
 assert.equal(await details.locator("section").first().getAttribute("data-kind"),"file");
 assert.match(await details.locator('[data-kind="image"] p').textContent(),locale==="en"?/not verified/:/تأیید نشده/);
 assert.equal(await p.locator("#model").inputValue(),"initial");
 await p.keyboard.press("Escape");await details.waitFor({state:"detached"});
 assert.equal(await file.evaluate(el=>document.activeElement===el),true);
 assert.equal(await pane.count(),1);
 await pane.locator('[data-capability="image"]').click();
 assert.match(await details.locator('[data-kind="image"] p').textContent(),/4/);
 await p.keyboard.press("Escape");await details.waitFor({state:"detached"});
 await pane.locator('[data-model-id="glm"]').click();
 await pane.waitFor({state:"detached"});
 assert.equal(await p.locator("#model").inputValue(),"glm");
 await p.close();
 }
 console.log("Model capability icons sit beside model names; keyboard/modal scope and verified image routing pass in RTL and LTR.");
}finally{await browser.close();}
