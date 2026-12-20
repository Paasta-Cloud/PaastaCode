// Read-only context budgeting. These reserves are advisory, not runtime quota,
// tokenizer results, model capabilities, or a request mutation.
const count=value=>Number.isSafeInteger(value)&&value>=0?value:null;
const positive=value=>{const n=Number(value);return Number.isSafeInteger(n)&&n>0?n:null;};

export function planContextBudget({contextLimit,outputReserve,usedTokens,toolTokens=0,pendingInputTokens=0,busy=false,pressureAfterCompaction=0}={}){
  const advertisedContext=positive(contextLimit),reservedOutput=positive(outputReserve),used=count(usedTokens),
    pending=count(pendingInputTokens),tools=count(toolTokens);
  const unknown={advertisedContext,effectiveContext:advertisedContext,reservedOutput,toolResponseReserve:null,safetyMargin:null,
    availableInputBudget:null,compactionThreshold:null,predictedNextInput:null,headroom:null,state:"unknown",action:"observe"};
  if(advertisedContext===null||reservedOutput===null||used===null||pending===null||tools===null)return unknown;
  const safetyMargin=Math.ceil(advertisedContext*0.04);
  const toolResponseReserve=Math.ceil(Math.min(8192,advertisedContext*0.10,Math.max(advertisedContext*0.04,tools*0.20)));
  const availableInputBudget=Math.max(0,advertisedContext-reservedOutput-toolResponseReserve-safetyMargin);
  if(!Number.isSafeInteger(used+pending))return unknown;
  const predictedNextInput=used+pending,headroom=availableInputBudget-predictedNextInput;
  const state=availableInputBudget===0?"reserve-conflict":headroom<=0?"pressure":headroom<=safetyMargin?"approaching":"normal";
  const action=busy?"wait-for-turn":state==="reserve-conflict"?"review-model-limit":state==="normal"?"none":
    pressureAfterCompaction>=2?"review-context-growth":tools>availableInputBudget*0.35?"review-tool-output":
    state==="pressure"?"consider-native-compaction":"observe";
  return {...unknown,toolResponseReserve,safetyMargin,availableInputBudget,compactionThreshold:availableInputBudget,
    predictedNextInput,headroom,state,action};
}

export function cacheObservation(usage){
  // The installed engine projects missing usage cache counters to zero, so
  // a normalized zero cannot prove that the provider reported a cache miss.
  const input=count(usage?.inputTokens),read=count(usage?.cachedInputTokens),write=count(usage?.cacheWriteTokens);
  const readReported=read!==null&&read>0&&input!==null&&read<=input,writeReported=write!==null&&write>0&&input!==null&&write<=input;
  return {inputTokens:input,cacheReadTokens:readReported?read:null,cacheWriteTokens:writeReported?write:null,
    uncachedInputTokens:readReported&&writeReported&&read+write<=input?input-read-write:null,
    cacheHitRate:readReported?read/input:null,cacheMissCause:null,
    source:readReported||writeReported?"provider-reported-positive":"not-distinguishable-from-zero"};
}

const evidenceHeadings={
  objective:/^(?:هدف فعلی|هدف|(?:current )?objective|goal)(?=\s|:|$)/i,
  requirements:/^(?:requirements|instructions|constraints|hard constraints|الزامات|محدودیت)/i,
  decisions:/^(?:discoveries|important context|decisions|architecture decisions|تصمیم)/i,
  files:/^(?:relevant files|files changed|code references|فایل)/i,
  state:/^(?:accomplished|work state|pending tasks|وضعیت کار)/i,
  verification:/^(?:verification|test(?:s| results)?|known failures|نتایج آزمون|تست)/i,
  security:/^(?:security|approvals|permissions|امنیت|مجوز)/i,
  next:/^(?:next (?:steps|actions|move)|اقدام(?:‌| )?های بعدی|گام بعد)/i,
};
export function compactionHeaderEvidence(text){
  const headings=String(text||"").slice(0,24000).split(/\r?\n/).flatMap(line=>{
    const m=/^#{1,4}\s+(.+?)\s*$/.exec(line);return m?[m[1]]:[];
  });
  return {sections:Object.fromEntries(Object.entries(evidenceHeadings).map(([field,pattern])=>[field,headings.some(item=>pattern.test(item))])),
    scope:"structure-only"};
}
