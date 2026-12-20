import {agentCost,agentUsage} from "./model-cost.js";

export function costFor(model,input,output){
  return agentCost(model,input,output);
}
export function scopeFor(text,stats){
  const large=/از صفر|پلتفرم|بازطراحی|سرتاسر|full.stack|migration|from scratch/i.test(text);
  const small=/رنگ|فونت|غلط|تایپو|typo|rename|spacing/i.test(text);
  const files=large?12:small?1:4;
  return {files,steps:files+2,lines:files*(large?65:small?18:40),checks:stats.tests?2:1};
}
export function forecast(model,text,stats,scope,profile){
  const basis=agentUsage(profile,text);
  const average=stats.files?Math.max(300,Math.min(3500,Math.ceil(stats.kib*256/stats.files))):600;
  const calls=scope.steps+scope.checks;
  const output=scope.lines*12+calls*180;
  const evidence=average*scope.files+scope.checks*700;
  // Each earlier tool result and generated patch can reappear on later calls.
  const input=basis.input*calls+Math.ceil((evidence+output)*(calls-1)/2);
  const low=agentCost(model,input,output,profile,input-basis.input);
  const extra=Math.ceil(calls/2);
  const highInput=input+extra*(basis.input+evidence+output),highOutput=output*2;
  const high=costFor(model,highInput,highOutput);
  return {low,high,input,output,highInput,highOutput,calls,average,extra,base:basis.input};
}
