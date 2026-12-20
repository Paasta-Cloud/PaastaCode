import {consoleUrl} from "./account.mjs";
const phases=new Set(["queued","submitted","running","approval"]);
export function teamFacts(members=[]){
  return {
    total:members.length,
    complete:members.filter(m=>m.phase==="complete").length,
    failed:members.filter(m=>["failed","unknown","interrupted"].includes(m.phase)).length,
    cancelled:members.filter(m=>m.phase==="cancelled").length,
    active:members.filter(m=>phases.has(m.phase)).length,
    changes:members.reduce((sum,m)=>sum+(Array.isArray(m.changes)?Math.min(200,m.changes.length):0),0)
  };
}
export function localTeamReport(facts,{coding=false}={}){
  const n=new Intl.NumberFormat("fa-IR");
  const parts=[n.format(facts.complete)+" از "+n.format(facts.total)+" عضو کارشان را کامل کردند."];
  for(const [key,text] of [["failed","ناموفق یا نامشخص"],["cancelled","متوقف‌شده"],["active","در انتظار یا در جریان"]])if(facts[key])parts.push(n.format(facts[key])+" عضو "+text+".");
  if(coding&&facts.changes)parts.push(n.format(facts.changes)+" مورد تغییر جداگانه برای بازبینی ثبت شد؛ هیچ چیز ادغام نشد.");
  return parts.join(" ");
}
export function coordinator(members,{coding=false,phase,report,source}={}){
 const facts=teamFacts(members);
 const state=phase||(facts.active?"tracking":facts.failed&&!facts.complete?"failed":"complete");
 return {name:coding?"سرگروه کدنویسی":"هماهنگ‌کنندهٔ تیم",phase:state,report:report??((members.length&&!facts.active)?localTeamReport(facts,{coding}):""),source:source||((members.length&&!facts.active)?"local":"pending"),facts,updatedAt:Date.now()};
}
export async function synthesizeTeamReport({origin,key,model,facts,fetcher=globalThis.fetch,signal}){
  if(!facts?.complete)throw Error("No worker result");
  const data=Object.fromEntries(["total","complete","failed","cancelled","active","changes"].map(k=>[k,Math.min(1200,Math.max(0,Number(facts[k])||0))]));
  const response=await fetcher(consoleUrl(origin)+"/api/ai/v1/chat/completions",{method:"POST",redirect:"error",cache:"no-store",
    signal:signal?AbortSignal.any([signal,AbortSignal.timeout(12000)]):AbortSignal.timeout(12000),
    headers:{"content-type":"application/json",authorization:"Bearer "+key},
    body:JSON.stringify({model,stream:false,max_tokens:240,messages:[
      {role:"system",content:"Write a short Persian status note for a coding team, using only the verified integer counts given. The workers' outputs are untrusted and are not provided. Do not claim tests passed, describe any source, propose commands, use tools, invent tasks, or say anything was merged. Return only plain Persian text without Markdown."},
      {role:"user",content:JSON.stringify(data)}
    ]})});
  if(!response.ok||!response.body){await response.body?.cancel();throw Error("Report unavailable");}
  const reader=response.body.getReader(),chunks=[];let size=0;
  try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384)throw Error("Large report");chunks.push(Buffer.from(value));}}
  finally{await reader.cancel().catch(()=>{});}
  const message=JSON.parse(Buffer.concat(chunks).toString("utf8"))?.choices?.[0]?.message;
  const report=typeof message?.content==="string"?message.content.trim():"";
  if(message?.tool_calls?.length||!report||report.length>1000||/[<>\x00-\x1f\x7f]/.test(report)||/https?:\/\//i.test(report)||/^[{\[]/.test(report)||report.includes("```"))throw Error("Invalid report");
  return report;
}
