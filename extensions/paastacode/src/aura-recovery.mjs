import {modelIssue,toolArgumentIssue,toolInterruption} from "../web/model-issue.js";
// Read-only projection. Inputs must come from the owned runtime/ledger, never HTTP request JSON.
const known=new Set(["model","rate-limit","network","tool","permission","context","budget","interrupted","unknown"]);
const id=/^msg_[A-Za-z0-9]{1,120}$/;
const maxTrace=16000;
const cls=(value)=>known.has(value)?value:null;
const own=(o,k)=>Object.hasOwn(o??{},k)?o[k]:undefined;
const finiteCode=v=>Number.isSafeInteger(v)&&v>=100&&v<=599?v:null;
const normalize=v=>typeof v==="string"&&v.length<=80?v.trim().toLowerCase().replace(/[- ]/g,"_"):"";
const typed=Object.freeze({
  provider_rate_limited:"rate-limit",provider_model_unavailable:"model",provider_unavailable:"network",provider_circuit_open:"network",
  provider_credit_unavailable:"network",model_not_allowed:"permission",request_too_large:"context",
  key_budget_exceeded:"budget",workspace_daily_budget_exceeded:"budget",workspace_monthly_budget_exceeded:"budget",
  rate_limit_exceeded:"rate-limit",rate_limit:"rate-limit",ratelimiterror:"rate-limit",too_many_requests:"rate-limit",
  context_length_exceeded:"context",context_overflow:"context",contextoverflowerror:"context",model_payload_too_large:"context",max_tokens_exceeded:"context",
  task_budget_exceeded:"budget",budget_exhausted:"budget",quota_exceeded:"budget",insufficient_quota:"budget",insufficient_credits:"budget",
  subscription_reservation_failed:"budget",coding_quota_exceeded:"budget",subscription_request_not_supported:"model",
  permission_denied:"permission",permissiondeniederror:"permission",authorization_error:"permission",unauthorized:"permission",unauthorizederror:"permission",
  provider_auth_error:"permission",providerautherror:"permission",authentication_error:"permission",forbidden:"permission",
  provider_rejected:"model",model_not_found:"model",unsupported_model:"model",modelerror:"model",modelnotfounderror:"model",unsupported_parameter:"model",
  econnreset:"network",etimedout:"network",econnrefused:"network",enotfound:"network",und_err_connect_timeout:"network",
  networkerror:"network",gateway_timeout:"network",service_unavailable:"network",network_failure:"network",
  tool_error:"tool",toolerror:"tool",tool_execution_failed:"tool",tool_timeout:"tool",
  aborterror:"interrupted",messageabortederror:"interrupted",aborted:"interrupted",cancelled:"interrupted",canceled:"interrupted",
});

export function classifyAuraFailure(error){
  if(!error||typeof error!=="object")return "unknown";
  const clientIssue=modelIssue(error);
  if(clientIssue==="stream")return "network";
  if(clientIssue==="tool-args-incomplete"||clientIssue==="tool-args-invalid")return "tool";
  const data=own(error,"data"),raw=own(data,"responseBody");
  let body=null;
  if(typeof raw==="string"&&raw.length<=16000)try{body=JSON.parse(raw);}catch{/* Raw error text is never interpreted as an action. */}
  for(const candidate of [own(own(body,"error"),"code"),own(body,"code"),own(data,"code"),own(error,"code"),
    own(own(body,"error"),"type"),own(body,"type"),own(data,"type"),own(error,"type"),own(error,"name")]){
    const match=own(typed,normalize(candidate));if(match)return match;
  }
  const status=finiteCode(own(data,"statusCode"))??finiteCode(own(error,"status"))??finiteCode(own(error,"statusCode"));
  if(status===429)return "rate-limit";
  if(status===402)return "budget";
  if(status===413)return "context";
  if(status===401||status===403)return "permission";
  if(status===408||status===502||status===503||status===504)return "network";
  return "unknown";
}

const actions=Object.freeze({
  budget:"inspect-usage",context:"inspect-context",model:"review-model",permission:"review-access",
  "rate-limit":"check-provider-status",network:"check-connection",tool:"inspect-tool-result",
  interrupted:"inspect-workspace",unknown:"inspect-run-history",
});
const observedUser=m=>m?.info?.role==="user"&&id.test(m.info.id||"")&&Array.isArray(m.parts);
const continuation=m=>observedUser(m)&&m.parts.some(p=>p?.type==="compaction"||p?.type==="text"&&
  (p.metadata?.aura_handoff===true||p.synthetic===true&&p.metadata?.compaction_continue===true));
const prompt=m=>observedUser(m)&&!continuation(m)&&m.parts.some(p=>p?.type==="file"||
  p?.type==="text"&&p.synthetic!==true&&typeof p.text==="string"&&p.text.trim());
const nativeResponse=m=>m?.info?.role==="assistant"&&id.test(m.info.id||"")&&id.test(m.info.parentID||"");
function boundTrace(history,anchor){
  const trace=Array.isArray(history)?history.slice(-maxTrace):[];
  const start=typeof anchor==="string"&&id.test(anchor)?trace.findLastIndex(m=>prompt(m)&&m.info.id===anchor):-1;
  if(start<0)return {anchorFound:false,stale:trace.some(nativeResponse),replies:[]};
  const parents=new Set([anchor]),replies=[];
  let stale=false;
  for(const m of trace.slice(start+1)){
    if(prompt(m)){stale=true;break;}
    if(continuation(m))parents.add(m.info.id);
    if(nativeResponse(m)&&parents.has(m.info.parentID))replies.push(m);
    else if(nativeResponse(m))stale=true;
  }
  return {anchorFound:true,stale,replies};
}
function toolReport(replies){
  const toolStates=new Map();
  for(const m of replies)for(const [index,part] of (Array.isArray(m.parts)?m.parts:[]).entries()){
    if(part?.type!=="tool")continue;
    const subkey=typeof part.callID==="string"&&part.callID.length<=160?part.callID:index;
    const key=m.info.id+":"+subkey;
    toolStates.set(key,{status:toolArgumentIssue(part)?"error":part.state?.status,interruption:toolInterruption(part)});
  }
  const out={completed:0,pending:0,failed:0};
  for(const {status:state,interruption} of toolStates.values()){
    if(interruption){
      out.interrupted=(out.interrupted??0)+1;
      if(interruption.effect==="unknown")out.unconfirmedEffects=(out.unconfirmedEffects??0)+1;
    }
    if(state==="completed")out.completed++;
    else if(state==="error")out.failed++;
    else out.pending++;
  }
  return out;
}

// Preflight only. Its inputs come from the owned runtime, not the renderer;
// the renderer may supply the failure ID, which is treated only as an assertion.
// No provider calls, compaction, file edits or repair occur here.
export function continuationPreflight(history,{busy,permissionPending,questionPending,expectedFailure}={}){
  const messages=Array.isArray(history)?history.slice(-maxTrace):[];
  const anchor=messages.findLast(prompt)?.info.id??null;
  const trace=boundTrace(messages,anchor),last=trace.replies.at(-1),latest=last?.info;
  const tools=toolReport(trace.replies),result=(status,reason,kind=null)=>({
    schemaVersion:1,status,reason,kind,messageId:latest?.id??null,originMessageId:anchor,tools,
    automatic:false,replay:false,
  });
  const issue=modelIssue(latest?.error);
  const wrapper=Array.isArray(last?.parts)?last.parts.findLast(part=>toolArgumentIssue(part)):null;
  const kind=issue==="stream"||issue==="tool-args-incomplete"||issue==="tool-args-invalid"?issue:
    latest?.finish==="length"?"output-limit":toolArgumentIssue(wrapper);
  if(expectedFailure!==undefined&&(typeof expectedFailure!=="string"||!id.test(expectedFailure)||latest?.id!==expectedFailure))
    return result("blocked","failure-changed");
  if(busy===true)return result("blocked","busy",kind);
  if(!trace.anchorFound||trace.stale||!latest||last!==messages.at(-1)||latest.summary===true)
    return result("blocked","unbound-or-changed",kind);
  if(!kind)return result("not-applicable","no-verified-interruption");
  if(busy!==false||typeof permissionPending!=="boolean"||typeof questionPending!=="boolean"||!Number.isSafeInteger(latest.time?.completed)||latest.time.completed<=0)
    return result("blocked","status-unknown",kind);
  if(permissionPending||questionPending)return result("blocked","pending-approval",kind);
  if(tools.pending>0)return result("blocked","pending-tool",kind);
  return result("ready",tools.unconfirmedEffects?"inspect-after-interrupted-tool":"inspect-existing-state",kind);
}

export function projectAuraOutcome({run=null,history=[],anchor,busy,permissionPending=false,verification=null}={}){
  const trace=boundTrace(history,anchor),tools=toolReport(trace.replies),last=trace.replies.at(-1),latest=last?.info;
  const verificationStatus=trace.anchorFound&&["PASSED","FAILED","NOT_VERIFIED"].includes(verification?.status)?verification.status:"NOT_VERIFIED";
  const consistency=!trace.anchorFound?"missing-anchor":trace.stale?"stale-response":busy===false?"bound":busy===true?"active":"status-unknown";
  const finish=(status,errorClass=null,action="none")=>({schemaVersion:1,status,errorClass,consistency,verificationStatus,tools,
    recovery:{action,automatic:false,replay:false}});
  const error=(errorClass=cls(run?.errorClass)||"unknown",status="failed")=>finish(status,errorClass,actions[errorClass]);
  if(!run)return finish("no-run");
  if(run.status==="cancelled")return finish("cancelled",null,"inspect-workspace");
  if(permissionPending===true)return finish("blocked","permission","review-pending-approval");
  if(busy===true)return finish("active");
  if(!trace.anchorFound){
    if(run.status==="failed")return error();
    if(run.status==="interrupted")return trace.stale?finish("stale-response","interrupted","refresh-run-status"):error("interrupted","interrupted");
    if(trace.stale)return finish("stale-response",null,"refresh-run-status");
    return finish("uncertain",cls(run.errorClass),"inspect-run-history");
  }
  if(trace.stale)return finish("stale-response",null,"refresh-run-status");
  if(busy!==false)return finish("uncertain",cls(run.errorClass),"refresh-run-status");
  if(latest?.error){
    const type=classifyAuraFailure(latest.error);
    return error(type==="unknown"?cls(run.errorClass)||"unknown":type,type==="interrupted"?"interrupted":"failed");
  }
  if(latest?.finish==="length")return error("context");
  if(tools.pending>0||latest?.finish==="tool-calls"||latest?.finish==="tool_calls"){
    return error("tool","incomplete-tools");
  }
  if(run.status==="failed")return error();
  if(latest?.summary===true)return finish("uncertain",null,"inspect-context");
  if(!latest?.time?.completed||latest.finish!=="stop"){
    if(tools.failed>0)return error("tool","incomplete-tools");
    return run.status==="interrupted"?error("interrupted","interrupted"):finish("uncertain",cls(run.errorClass),"inspect-run-history");
  }
  if(run.status==="uncertain"||run.status==="interrupted")return finish("uncertain",cls(run.errorClass),"inspect-run-history");
  if(verificationStatus==="FAILED")return finish("verification-failed","tool","review-verification");
  if(verificationStatus==="PASSED")return finish("verified");
  return finish("unverified-complete",null,"review-verification");
}
