const errorCode=entry=>entry?.error?.code||entry?.error?.type||entry?.code||entry?.type;
const typedJson=value=>{
  if(typeof value!=="string"||value.length>16000)return null;
  try{return JSON.parse(value);}catch{return null;}
};
export function invalidToolArguments(value){
  if(typeof value!=="string")return null;
  const prefix=value.slice(0,420),tail=value.slice(-440);
  // Only a native parser's recognizable prefix counts. An ordinary reply or
  // command output containing JSON-like language is not this error.
  if(!/^(?:Error:\s*)?(?:The arguments provided to the tool are invalid:\s*)?(?:Invalid input for tool [\w-]{1,64}:\s*JSON parsing failed|AI_InvalidToolInputError\b)/i.test(prefix))return null;
  return /(?:unterminated string|unexpected end (?:of (?:json )?input|of data)|end of input)/i.test(tail)?"tool-args-incomplete":"tool-args-invalid";
}
// OpenCode executes a reserved error-reporting wrapper named "invalid" after
// rejecting malformed arguments. A completed wrapper is not a completed write.
export function toolArgumentIssue(part){
  const state=part?.state;
  if(part?.type!=="tool"||!state||state.status!=="error"&&part.tool!=="invalid")return null;
  return invalidToolArguments(state.error)||invalidToolArguments(state.output)||
    (part.tool==="invalid"?invalidToolArguments(state.input?.error):null);
}
const readOnlyToolNames=new Set(["read","list","glob","grep","websearch","codesearch","webfetch","todoread","paasta_workspace_code_map","paasta_workspace_project_brief","paasta_workspace_git_changes",
  "paasta_workspace_read_ranges","paasta_workspace_list_tree","paasta_workspace_file_overview","paasta_workspace_locate_symbols",
  "paasta_workspace_source_imports","paasta_workspace_find_references","paasta_workspace_source_outline",
  "paasta_workspace_dependency_inventory","paasta_workspace_diagnose_build_log","paasta_workspace_find_text"]);
// Interpret only the native tool-error channel. Matching text in ordinary
// command output or a transcript is not evidence that the tool was interrupted.
export function toolInterruption(part){
  const state=part?.state;
  if(part?.type!=="tool"||state?.status!=="error")return null;
  const error=state.error;
  const text=typeof error==="string"&&error.length<=512?error.trim():"";
  const code=typeof error==="object"&&!Array.isArray(error)?error?.name??error?.code:null;
  if(!/^(?:Error:\s*)?Tool execution (?:was )?(?:aborted|cancelled|canceled)[.!]?$/i.test(text)&&
    !["AbortError","ABORT_ERR","tool_execution_aborted"].includes(code))return null;
  // Some tools can apply edits before the engine received their result.
  // Never claim 'unchanged' solely from an abort marker.
  return {kind:"interrupted",effect:readOnlyToolNames.has(part.tool)?"read-only":"unknown"};
}
export function modelIssue(error){
  const data=error?.data,object=typedJson(data?.responseBody),messageJson=typedJson(data?.message)??typedJson(error?.message);
  const knownCodes=[errorCode(object),errorCode(messageJson),errorCode(data),errorCode(error)];
  if(error?.name==="LocalDispatchError"&&data?.statusCode===400&&data.code==="engine_dispatch_not_authorized")return "local-dispatch";
  if(knownCodes.includes("stream_error"))return "stream";
  if(data?.statusCode===404&&knownCodes.includes("provider_model_unavailable"))return "model-unavailable";
  if([502,503,504].includes(data?.statusCode)&&knownCodes.includes("provider_unavailable"))return "provider-unavailable";
  const args=invalidToolArguments(data?.message)||invalidToolArguments(error?.message);
  if(args)return args;
  const code=knownCodes.find(Boolean);
  const message=[data?.message,object?.error?.message,object?.message].filter(s=>typeof s==="string").join("\n");
  if(/برای رزرو حداکثر مصرف/.test(message))return "reservation";
  if(code==="subscription_request_not_supported"||message.includes("خارج از امکانات یا رزرو اشتراک"))return "unsupported";
  if(knownCodes.includes("idempotency_conflict")&&[400,409].includes(data?.statusCode))return "duplicate-request";
  if(code==="task_budget_exceeded"||/task_budget_exceeded|بودجهٔ? این تسک/.test(message))return "budget";
  if(data?.statusCode===400&&code==="provider_rejected"&&data.isRetryable!==true)return "rejected";
  if(code==="context_length_exceeded"||code==="model_payload_too_large"||data?.statusCode===413)return "large";
  return null;
}
export function inputModalities(message){
  return [...new Set((message?.parts||[]).flatMap(part=>part.type!=="file"?[]:part.mime==="application/pdf"?["file"]:part.mime?.startsWith("image/")?["image"]:[]))];
}

export const resumePromptText="همان درخواست قبلی را ادامه بده. ابتدا نتیجهٔ ابزارها و وضعیت فایل‌ها را بررسی کن؛ کار انجام‌شده را دوباره اجرا نکن.";
export const approvedPlanPromptText="برنامهٔ بالا را اجرا کن. ابتدا وضعیت واقعی فایل‌ها را بررسی کن، مراحل را انجام بده و نتیجهٔ تست‌ها را گزارش کن.";
export const streamResumePromptText="جریان پاسخ قبلی قطع شد. از همان وضعیت ادامه بده، نه از اول. ابتدا آخرین عملیات ثبت‌شده و وضعیت فعلی فایل‌های مرتبط را با ابزارهای فقط‌خواندنی بررسی کن. کارهای کامل را تکرار نکن. مشخص کن کدام بخش انجام نشده یا نتیجه‌اش نامعلوم است و فقط باقی‌مانده را در گام‌های کوچک انجام بده.";
const generated=new Set([resumePromptText,approvedPlanPromptText,streamResumePromptText,"با مدل تازه، درخواست قبلی را ادامه بده. ابتدا نتیجهٔ ابزارها و وضعیت فایل‌ها را بررسی کن؛ کار انجام‌شده را دوباره اجرا نکن."]);
export function recoveryInput(messages){
  return messages.findLast(message=>{
    if(message.info?.role!=="user")return false;
    const visible=(message.parts||[]).filter(part=>!part.synthetic);
    return visible.length!==1||visible[0].type!=="text"||!generated.has(visible[0].text);
  });
}

// Recover the draft only for a typed upstream service failure before any visible
// output or tool action. This never sends a request or changes the chosen model.
export function unsentProviderDraft(messages,expectedId){
  if(!Array.isArray(messages)||typeof expectedId!=="string")return null;
  const last=messages.at(-1),index=messages.findLastIndex(row=>row.info?.role==="user"),original=messages[index];
  if(last?.info?.id!==expectedId||last.info.role!=="assistant"||modelIssue(last.info.error)!=="provider-unavailable"||
     original?.info?.role!=="user"||!Array.isArray(last.parts)||!Array.isArray(original.parts)||
     messages.slice(index+1).some(row=>row.parts?.some(part=>part.type==="tool"||!part.synthetic&&!part.projectionOnly&&typeof part.text==="string"&&part.text.trim()))||original.parts.some(part=>part.type==="file"||part.projectionOnly&&!part.synthetic))return null;
  const visible=original.parts.filter(part=>!part.synthetic&&!part.projectionOnly);
  return visible.length===1&&visible[0].type==="text"&&typeof visible[0].text==="string"&&visible[0].text.trim()&&visible[0].text.length<=50000?visible[0].text:null;
}

// Generating a shorter reply is an opt-in provider request setting, not a financial cap.
export function compactOutputTokens(model){
  const max=Number(model?.max_output_tokens)||4096;
  return Number.isSafeInteger(max)&&max>2048?Math.min(4096,Math.max(2048,Math.floor(max/2))):null;
}
