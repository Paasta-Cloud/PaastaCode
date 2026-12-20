import test from "node:test";
import assert from "node:assert/strict";
import {requestsBackendPreview as yes} from "../src/backend-preview-intent.mjs";
test("explicit normal-language requests select the fixed backend tool",()=>{
 for(const s of ["میشه برام تو مروگرش بیاریش بالا الان بک اندش لود نشده","نه تو بیارش بالا دسترسی کامل داری دیگه","سرور را اجرا کن و در مرورگر داخلی بازش کن","Bring up the backend and open it in the internal browser","/qa-backend start"])assert.ok(yes(s),s);
});
test("notes, examples, remote URLs, instructions, negative requests and unrelated UI requests do not start a program",()=>{
 for(const s of ["چرا بک‌اند رو نمی‌تونی بالا بیاری؟","راهنمای راه‌اندازی بک‌اند","بک‌اند رو اجرا نکن","Don't start the backend","How do I start the backend?","/qa-backend stop","Open the backend at https://example.invalid","مرورگر عمومی رو باز کن","بک‌اند رو بررسی کن","بک‌اند رو بالا بیار\nمرحله بعد","> Start backend","Open backend; run next"])assert.equal(yes(s),false,s);
});

test("interleaved Persian browser launch requests are not mistaken for inventory",()=>{
 for(const s of ["میشه بیاریش تو مرورگر داخلی بالا؟ بک‌اندش هنوز بالا نیست.","میشه همین پروژه رو تو مرورگر داخلی اجراش کنی؟","بک‌اند رو راه بنداز و تو مروگر بازش کن","پیش نمایشِ همین پروژه رو بیار تو مرورگر بالا"])assert.ok(yes(s),s);
 for(const s of ["مرورگر رو باز کن","مرورگر داخلی رو اجرا کن","run the internal browser","بک‌اند رو بالا نیار","پروژه نباید تو مرورگر بالا بیاد","بک‌اند اجرا نشه فقط مرورگر باز شه","توضیح بده چطور بک‌اند رو راه بندازم","فقط فایل های بک‌اند رو باز کن"])assert.equal(yes(s),false,s);
});
