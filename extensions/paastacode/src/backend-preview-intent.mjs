// An explicit local launch request may offer one fixed tool, never a command or URL.
export function requestsBackendPreview(text){
 if(typeof text!=="string"||text.length>360||/[\r\n\x00-\x1f\u202a-\u202e\u2066-\u2069]/u.test(text))return false;
 const s=text.trim().normalize("NFC").replace(/[يى]/g,"ی").replace(/ك/g,"ک").replace(/[\u200c\u200d]/g," ").replace(/\s+/g," ").toLowerCase();
 if(s==="/qa-backend"||s==="/qa-backend start")return true;
 if(/^[/>'"«“`]/.test(s)||/(?:https?:\/\/|[;&|]|\x60|چرا|نیار|نیاری|نباید|باز نشه|اجرا نشه|تست نکن|چطور|چطوری|آموزش|راهنما|نکن|نزن|اجرا ن|does not|do not|don't|how to|how do|why|explain)/iu.test(s))return false;
 const explicitBrowser=/(?:مروگر|مرورگر)(?:ش| داخلی)?|(?:\b(?:internal|in-app) browser\b)/iu.test(s);
 const appSubject=/(?:بک[ -]?اند(?:ش|و)?|بکند|سرور(?:ش| پروژه| برنامه| محلی)?|(?:همین|این) پروژه|نرم[ -]?افزار(?:ش|و)?|\b(?:backend|uvicorn|local app|dev server)\b)/iu.test(s);
 const bringUp=/(?:بالا (?:بیار|بیاور)(?:ی|ش|یش|ید)?|(?:بیار|بیاور)(?:ی|ش|یش|ید)? (?:[^.!؟? ]+ ){0,6}بالا|راه[ -]?انداز(?:ی)?|راهش بنداز|راه بنداز|راش بنداز|اجرا(?:ش|یش)? (?:کن(?:ی|ید)?|بکن(?:ی|ید)?)|\b(?:bring up|start|launch|run)\b)/iu.test(s);
 const openBrowser=/(?:باز(?:ش|یش)? (?:کن(?:ی|ید)?|بکن(?:ی|ید)?)|\bopen\b)/iu.test(s);
 const explicitBringUp=/(?:بالا (?:بیار|بیاور)(?:ی|ش|یش|ید)?|(?:بیار|بیاور)(?:ی|ش|یش|ید)? (?:[^.!؟? ]+ ){0,6}بالا|\bbring up\b)/iu.test(s);
 const action=(appSubject&&(bringUp||(explicitBrowser&&openBrowser)))||(explicitBrowser&&explicitBringUp);
 const clearFollowUp=/^(?:نه[، ]+)?(?:تو[ ]+)?(?:بیارش بالا|بالا بیارش|راهش بنداز)[.!؟ ]*(?:دسترسی کامل داری(?: دیگه)?)?[.!؟ ]*$/u.test(s);
 return action||clearFollowUp;
}
