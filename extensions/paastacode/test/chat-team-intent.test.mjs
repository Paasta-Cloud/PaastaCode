import test from "node:test";
import assert from "node:assert/strict";
import {chatTeamRequest} from "../web/agent-teams.js";

test("explicit composer commands send only the requested brief",()=>{
 for(const [text,brief] of [
   ["/team تست را بنویس","تست را بنویس"],
   ["تیم بساز: فایل راهنما را ویرایش کن","فایل راهنما را ویرایش کن"],
   ["از ایجنت‌های موازی استفاده کن و تست واحد بنویس","تست واحد بنویس"],
   ["با چند ایجنت موازی: مستندات و رابط را بهتر کن","مستندات و رابط را بهتر کن"],
   ["با ایجنت موازی تنظیمات را ساده کن","تنظیمات را ساده کن"],
   ["بازطراحی کارت‌ها رو با ایجنت های موازی انجام بده","بازطراحی کارت‌ها رو"]
 ])assert.deepEqual(chatTeamRequest(text),{brief},text);
});
test("questions, quoted examples and refusals do not start a team",()=>{
 for(const text of [
   "با ایجنت موازی چه کارهایی می‌تونی انجام بدی؟",
   "«از ایجنت موازی استفاده کن» چه می‌کند؟",
   "نه، از ایجنت موازی استفاده کن و متن را مثال بزن",
   "از ایجنت‌های موازی استفاده نکن",
   "به من بگو ایجنت موازی چیه",
   "با ایجنت‌های موازی چه کارهایی می‌شود کرد"
 ])assert.equal(chatTeamRequest(text),null,text);
 assert.deepEqual(chatTeamRequest("/team"),{brief:""});
});
