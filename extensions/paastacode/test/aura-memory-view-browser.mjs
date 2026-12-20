import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {chromium} from "playwright";

const script=await readFile(new URL("../web/aura-memory-view.js",import.meta.url),"utf8");
const id="ba7194bb-6c8c-4c0b-baca-a9e1d6bb2056";
const row={id,title:"تصمیم پروژه",type:"decision",content:"<b id=not-html>فقط متن</b>",source:"user-approved"};
const browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined,headless:true});
try{
  const page=await browser.newPage({viewport:{width:320,height:680}});
  await page.route("https://aura-fixture.invalid/**",async route=>{
    const url=new URL(route.request().url());
    if(url.pathname==="/aura-memory-view.js")return route.fulfill({contentType:"text/javascript; charset=utf-8",body:script});
    if(/^\/[a-z][a-z0-9-]*\.js$/.test(url.pathname))
      return route.fulfill({contentType:"text/javascript; charset=utf-8",body:await readFile(new URL("../web"+url.pathname,import.meta.url),"utf8")});
    return route.fulfill({contentType:"text/html; charset=utf-8",body:'<!doctype html><meta charset="utf-8"><html dir="rtl"><title>test</title><body></body></html>'});
  });
  await page.goto("https://aura-fixture.invalid/");
  await page.evaluate(async entry=>{
    const {mountAuraMemoryPanel}=await import("/aura-memory-view.js");
    globalThis.calls=[];globalThis.suggestions=[];globalThis.revision=7;globalThis.rejectWrite=false;
    const api=async(path,method,body)=>{
      calls.push({path,method,body});
      if(method!=="POST")return {revision,records:[entry],counts:{matched:1}};
      if(rejectWrite){
        revision++;rejectWrite=false;
        throw Object.assign(new Error("تعارض نسخه"),{status:409});
      }
      return {revision:++globalThis.revision};
    };
    document.body.append(mountAuraMemoryPanel({api,valid:()=>true,use:x=>suggestions.push(x)}));
  },row);
  assert.equal(await page.evaluate(()=>calls.length),0);
  await page.locator(".aura-memory > summary").click();
  await page.getByText("تصمیم پروژه",{exact:true}).waitFor();
  assert.equal(await page.locator("#not-html").count(),0);
  assert.equal(await page.evaluate(()=>calls.length),1);
  assert.equal(await page.evaluate(()=>suggestions.length),0);
  await page.getByRole("button",{name:"افزودن به پیش‌نویس: تصمیم پروژه"}).click();
  assert.equal(await page.evaluate(()=>suggestions[0].id),id);
  assert.equal(await page.evaluate(()=>calls.length),1);
  const search=page.getByRole("searchbox",{name:"جست‌وجوی حافظهٔ پروژه"});
  await search.fill("تست فارسی");
  assert.equal(await page.evaluate(()=>calls.length),1);
  await page.getByRole("button",{name:"جست‌وجو",exact:true}).click();
  await page.waitForFunction(()=>calls.length===2);
  assert.equal(await page.evaluate(()=>new URL("https://example.test/"+calls[1].path).searchParams.get("q")),"تست فارسی");
  await page.locator(".aura-memory summary").last().click();
  const kind=page.locator('.aura-memory [data-farsify="glide-select"] [role=combobox]');
  await kind.waitFor();
  const press=key=>kind.press(key,{delay:35});
  await press("Enter");
  const option=page.getByRole("option",{name:"تصمیم",exact:true});
  await option.waitFor();
  await press("End");await press("ArrowUp");
  assert.equal(await kind.getAttribute("aria-activedescendant"),await option.getAttribute("id"));
  await press("Enter");
  assert.equal(await page.locator(".aura-memory select").inputValue(),"decision");
  await page.getByText("عنوان",{exact:true}).locator("..").locator("input").fill("نمونه تازه");
  await page.locator(".aura-memory textarea").fill("پیش‌نویس خصوصی برای ثبت");
  await page.getByRole("button",{name:"مرور و ذخیره"}).click();
  assert.equal(await page.evaluate(()=>calls.filter(x=>x.method==="POST").length),0);
  await page.evaluate(()=>{rejectWrite=true;});
  await page.getByRole("button",{name:"تأیید ذخیره"}).click();
  await page.waitForFunction(()=>calls.length===4);
  assert.equal(await page.locator(".aura-memory textarea").inputValue(),"پیش‌نویس خصوصی برای ثبت");
  assert.equal(await page.evaluate(()=>calls.filter(x=>x.method==="POST").length),1);
  await page.getByRole("button",{name:"مرور و ذخیره"}).click();
  await page.getByRole("button",{name:"تأیید ذخیره"}).click();
  await page.waitForFunction(()=>calls.length===6);
  assert.deepEqual(await page.evaluate(()=>calls.filter(x=>x.method==="POST").map(x=>[x.body.action,x.body.expectedRevision,x.body.approved])),[["add",7,true],["add",8,true]]);
  assert.deepEqual(await page.evaluate(()=>calls.filter(x=>x.body?.action==="add").map(x=>x.body.record.type)),["decision","decision"]);
  await page.getByRole("button",{name:"حذف یادداشت تصمیم پروژه"}).click();
  await page.getByRole("button",{name:"انصراف",exact:true}).click();
  assert.equal(await page.evaluate(()=>calls.length),6);
  await page.getByRole("button",{name:"حذف یادداشت تصمیم پروژه"}).click();
  await page.getByRole("button",{name:"تأیید حذف"}).click();
  await page.waitForFunction(()=>calls.length===8);
  assert.deepEqual(await page.evaluate(()=>calls[6].body),{action:"remove",id,approved:true,expectedRevision:9});
  console.log("Memory view: lazy reads, safe text, explicit quote/write, cancelled deletion and stale revision pass.");
}finally{await browser.close();}
