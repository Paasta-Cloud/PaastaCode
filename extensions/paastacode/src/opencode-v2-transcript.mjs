// Read-only compatibility experiment. Verify wire rows with native 2.6.4 before
// connecting. Not for workflow completion, billing, evidence, replay or prompts.
// Tagged source: packages/schema/src/session-message.ts.
import {qaVisionStatusCodes} from "./qa-vision-status.mjs";

import {normalizePreviewCheckResult} from "./preview-check-result.mjs";

const rowID=/^msg_[A-Za-z0-9_-]{1,128}$/;
const sessionID=/^ses_[A-Za-z0-9_-]{1,128}$/;
const label=/^[A-Za-z0-9_.:/-]{1,160}$/;
const record = x => x!==null && typeof x==='object' && !Array.isArray(x);
const safeID=(x,pattern)=>typeof x==='string' && pattern.test(x);
const moment=x=>Number.isSafeInteger(x)&&x>=0;
const unavailable=()=>Object.assign(new Error('Unsupported or invalid OpenCode 2 transcript row'),{status:501,code:'opencode_v2_transcript_unsupported'});

const notice=text=>({type:'text',text,projectionOnly:true});
const historyNotices=Object.freeze({
  synthetic:"زمینهٔ داخلی گفتگو در نسخهٔ جدید محفوظ است.",
  system:"تنظیم داخلی گفتگو در این نقطه تغییر کرده است.",
  skill:"یک مهارت در این مرحله استفاده شده است.",
  shell:"یک اجرای ترمینال در تاریخچه ثبت شده است. فرمان و خروجی خام نمایش داده نمی‌شوند.",
  compaction:"زمینهٔ گفتگو در این مرحله خلاصه شده است.",
  "agent-switched":"حالت دستیار در این نقطه تغییر کرده است.",
  "location-switched":"فضای کار در این نقطه تغییر کرده است.",
});
const archivedError=()=>({name:"ArchivedTurnError",data:{message:"دلیل دقیق خطا در تاریخچهٔ گفتگو ثبت نشده است. برای بررسی، گزارش فنی همین گفتگو را ببین."}});
function displayNativeProviderError(value){
 if(!record(value)||!record(value.response)||typeof value.response.body!=="string"||value.response.body.length>16384)return archivedError();
 let body;try{body=JSON.parse(value.response.body);}catch{return archivedError();}
 if(!record(body)||!record(body.error))return archivedError();
 const code=body.error.code;
 if(value.type==="provider.invalid-request"&&value.status===400&&code==="engine_dispatch_not_authorized")
   return {name:"LocalDispatchError",data:{statusCode:400,code}};
 if(value.type==="provider.invalid-request"&&value.status===404&&code==="provider_model_unavailable")
   return {name:"VerifiedProviderError",data:{statusCode:404,code}};
 // A typed error from the provider is not evidence that the whole service is down.
 if(typeof value.type==="string"&&/^provider\.[a-z-]{1,48}$/.test(value.type)&&[502,503,504].includes(value.status)&&code==="provider_unavailable")
   return {name:"VerifiedProviderError",data:{statusCode:value.status,code}};
 return archivedError();
}
const safeMIME=new Set(['image/png','image/jpeg','image/webp','image/gif','application/pdf','text/plain']);
function displayAttachment(file){
  // MIME is never inferred from paths; the legacy UI receives a closed inline
  // data URL only. Do not fetch media: refs, URI provenance or any remote URL.
  if(!record(file)||!safeMIME.has(file.mime)||file.uri!==undefined||
      !['inline','uri'].includes(file.source?.type)||
      typeof file.data!=='string'||!file.data.length||file.data.length>8*1024*1024||
      file.data.length%4!==0||!/^[a-zA-Z0-9+/]+={0,2}$/.test(file.data))throw unavailable();
  const bytes=Buffer.from(file.data,'base64');
  if(bytes.toString('base64')!==file.data)throw unavailable();
  const isMime = file.mime==='image/png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):
    file.mime==='image/jpeg'?bytes.subarray(0,3).equals(Buffer.from([255,216,255])):
    file.mime==='image/webp'?bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP':
    file.mime==='image/gif'?/^(GIF87a|GIF89a)$/.test(bytes.toString('ascii',0,6)):
    file.mime==='application/pdf'?bytes.toString('ascii',0,5)==='%PDF-':!bytes.includes(0);
  if(!isMime)throw unavailable();
  const name=typeof file.name==='string'?file.name.split(/[\\/]/).at(-1):'';
  const filename=name && name.length<=160 && !/[\x00-\x1f\x7f]/.test(name)?name:'attachment';
  return {type:'file',filename,mime:file.mime,url:'data:'+file.mime+';base64,'+file.data};
}

// The wire status is useful to display, but does not prove execution, changes,
// success of a test, or a billing state. Never copy input, output, or replay data.
function completedToolDisplay(part){
  const state=part.state,time=part.time;
  if(!safeID(part.id,label)||!safeID(part.name,label)||state?.status!=='completed'||
      !record(state.input)||!Array.isArray(state.content)||state.content.length===0||
      state.content.length>10000||!state.content.every(record)||
      !moment(time?.created)||!moment(time?.completed)||time.completed<time.created||
      Object.hasOwn(state,'error')||part.executed===false)throw unavailable();
  return {type:'tool',id:part.id,callID:part.id,tool:part.name,projectionOnly:true,state:{
    status:'completed',input:{},output:'',redacted:true,time:{start:time.created,end:time.completed},
  }};
}


const qaVisualTool='paasta_scope_qa_visual_review',previewCheckTool='paasta_scope_preview_check';
const qaCodes=new Set(qaVisionStatusCodes);
const qaKinds=new Set(['overflow','clipping','overlap','misalignment','spacing','contrast','legibility','interaction_visibility','visual_inconsistency','blank_viewport']);
const qaRegions=new Set(['whole','top_left','top_center','top_right','middle_left','center','middle_right','bottom_left','bottom_center','bottom_right']);
const qaSeverities=new Set(['minor','moderate','major']);
function qaAssessment(state){
  if(!Array.isArray(state.content)||state.content.length!==1||state.content[0]?.type!=='text'||
      typeof state.content[0].text!=='string'||state.content[0].text.length>4096)return null;
  let result;try{result=JSON.parse(state.content[0].text);}catch{return null;}
  if(!record(result)||!qaCodes.has(result.code))return null;
  if(result.code!=='qa-vision-ok')return Object.keys(result).every(key=>key==='code')?{code:result.code}:null;
  if(Object.keys(result).some(key=>!['code','model','observations','staticPreview'].includes(key))||
    result.staticPreview!==undefined&&result.staticPreview!==true||
    !Array.isArray(result.observations)||result.observations.length>6)return null;
  const observations=[];
  for(const item of result.observations){
    if(!record(item)||Object.keys(item).length!==3||
       !qaKinds.has(item.kind)||!qaRegions.has(item.region)||!qaSeverities.has(item.severity))return null;
    observations.push({kind:item.kind,region:item.region,severity:item.severity});
  }
  return {code:result.code,observations,...(result.staticPreview===true?{staticPreview:true}:{})};
}
function qaToolDisplay(part){
  const state=part.state,time=part.time;
  if(!safeID(part.id,label)||!record(state)||!moment(time?.created))throw unavailable();
  let status='unverified',qaVision={code:'qa-vision-unrecorded'};
  if(state.status==='pending'||state.status==='running'){
    status=state.status;qaVision={code:'qa-vision-'+status};
  }else if(state.status==='error'){
    status='error';qaVision={code:'qa-vision-interrupted'};
  }else if(state.status==='completed'&&moment(time.completed)&&time.completed>=time.created&&
      // Scoped MCP results on native 2.6.4 may say executed:false even after a ran/completed interval.
      record(state.input)&&Object.keys(state.input).length===0&&!Object.hasOwn(state,'error')&&
      typeof part.executed==='boolean'&&moment(time.ran)&&time.ran>=time.created&&time.ran<=time.completed){
    qaVision=qaAssessment(state)??qaVision;
    status=qaVision.code==='qa-vision-ok'?'completed':qaVision.code==='qa-vision-timeout'||qaVision.code.startsWith('qa-vision-provider-')?'error':'unverified';
  }
  return {type:'tool',id:part.id,callID:part.id,tool:qaVisualTool,projectionOnly:true,state:{
    status,input:{},output:'',redacted:true,metadata:{qaVision},time:{start:time.created,
      ...(moment(time.completed)&&time.completed>=time.created?{end:time.completed}:{}),
    },
  }};
}

function previewCheckDisplay(part){
  const state=part.state,time=part.time;
  if(!safeID(part.id,label)||!record(state)||!moment(time?.created))throw unavailable();
  let status=["pending","running","error"].includes(state.status)?state.status:"unverified";
  let previewCheck={code:"preview-check-unavailable"};
  if(state.status==="completed"&&record(state.input)&&!Object.keys(state.input).length&&typeof part.executed==="boolean"&&
    moment(time.completed)&&moment(time.ran)&&time.ran>=time.created&&time.ran<=time.completed&&
    Array.isArray(state.content)&&state.content.length===1&&state.content[0]?.type==="text"&&
    typeof state.content[0].text==="string"&&state.content[0].text.length<=1024){
    try{previewCheck=normalizePreviewCheckResult(JSON.parse(state.content[0].text));}catch{}
    if(previewCheck.code==="preview-check-ok")status="completed";
  }
  return {type:"tool",id:part.id,callID:part.id,tool:previewCheckTool,projectionOnly:true,state:{
    status,input:{},output:"",redacted:true,metadata:{previewCheck},time:{start:time.created,
      ...(moment(time.completed)&&time.completed>=time.created?{end:time.completed}:{})}}};
}

const backendPreviewTool="paasta_scope_backend_preview";
function isBackendPreviewPart(part){
  const input=part?.state?.input;
  return part?.name===backendPreviewTool||part?.name==="paasta_scope_workspace_action"&&record(input)&&
    Object.keys(input).length===1&&input.action==="backend_preview";
}
const backendPreviewCodes=new Set(["backend-preview-visible","backend-preview-unavailable","backend-preview-denied",
  "backend-preview-cancelled","backend-preview-not-ready","backend-preview-tab-unavailable","backend-preview-busy","backend-preview-scope-changed"]);
function backendPreviewDisplay(part){
  const state=part.state,time=part.time;
  if(!safeID(part.id,label)||!record(state)||!moment(time?.created))throw unavailable();
  let status=["pending","running","error"].includes(state.status)?state.status:"unverified";
  let code="backend-preview-unavailable";
  if(state.status==="completed"&&record(state.input)&&(part.name===backendPreviewTool?!Object.keys(state.input).length:isBackendPreviewPart(part))&&typeof part.executed==="boolean"&&
    moment(time.completed)&&moment(time.ran)&&time.ran>=time.created&&time.ran<=time.completed&&
    Array.isArray(state.content)&&state.content.length===1&&state.content[0]?.type==="text"&&
    typeof state.content[0].text==="string"&&state.content[0].text.length<=256){
    try{
      const payload=JSON.parse(state.content[0].text);
      if(record(payload)&&Object.hasOwn(payload,"code")&&backendPreviewCodes.has(payload.code)&&Object.keys(payload).length===1)code=payload.code;
    }catch{}
    status=code==="backend-preview-visible"?"completed":code==="backend-preview-not-ready"||code==="backend-preview-tab-unavailable"?"error":"unverified";
  }
  return {type:"tool",id:part.id,callID:part.id,tool:backendPreviewTool,projectionOnly:true,state:{
    status,input:{},output:"",redacted:true,metadata:{backendPreview:{code}},time:{start:time.created,
      ...(moment(time.completed)&&time.completed>=time.created?{end:time.completed}:{})}}};
}

const worksheetReadTool="paasta_scope_workspace_read";
function workspaceReadDisplay(part){
  const state=part.state,time=part.time;
  if(!safeID(part.id,label)||!record(state)||!moment(time?.created))throw unavailable();
  let status=["pending","running","error"].includes(state.status)?state.status:"unverified";
  let workspaceRead={};
  const {path,start,end}=record(state.input)?state.input:{};
  if(state.status==="completed"&&typeof part.executed==="boolean"&&record(state.input)&&Object.keys(state.input).length===3&&
    typeof path==="string"&&path.length>0&&path.length<=240&&Number.isInteger(start)&&Number.isInteger(end)&&
    start>=1&&end>=start&&end<=10000000&&end-start<32&&moment(time.ran)&&moment(time.completed)&&time.ran>=time.created&&time.completed>=time.ran&&
    !Object.hasOwn(state,"error")&&Array.isArray(state.content)&&state.content.length===1&&state.content[0]?.type==="text"&&
    typeof state.content[0].text==="string"&&state.content[0].text.length<=16384){
    let result;try{result=JSON.parse(state.content[0].text);}catch{}
    if(record(result)&&Object.keys(result).length===3&&path===result.path&&typeof result.truncated==="boolean"&&
      Array.isArray(result.lines)&&result.lines.length<=end-start+1&&result.lines.every((row,i)=>
        record(row)&&Object.keys(row).length===2&&Number.isInteger(row.line)&&row.line>=start&&row.line<=end&&
        (i===0||row.line>result.lines[i-1].line)&&typeof row.text==="string")){
      status="completed";workspaceRead={start,end,lineCount:result.lines.length,truncated:result.truncated};
    }
  }
  return {type:"tool",id:part.id,callID:part.id,tool:worksheetReadTool,projectionOnly:true,state:{
    status,input:{},output:"",redacted:true,metadata:{workspaceRead},time:{start:time.created,
      ...(moment(time.completed)&&time.completed>=time.created?{end:time.completed}:{})}}};
}
const syntaxTool="paasta_scope_syntax_check";
function syntaxToolDisplay(part){
  const state=part.state,time=part.time;
  if(!safeID(part.id,label)||!record(state)||!moment(time?.created))throw unavailable();
  let status=["pending","running","error"].includes(state.status)?state.status:"unverified",syntaxCheck={};
  if(state.status==="completed"&&typeof part.executed==="boolean"&&record(state.input)&&!Object.keys(state.input).length&&
    moment(time.ran)&&moment(time.completed)&&time.ran>=time.created&&time.completed>=time.ran&&
    !Object.hasOwn(state,"error")&&Array.isArray(state.content)&&state.content.length===1&&state.content[0]?.type==="text"&&
    typeof state.content[0].text==="string"&&state.content[0].text.length<=256){
    let result;try{result=JSON.parse(state.content[0].text);}catch{}
    if(record(result)&&typeof result.valid==="boolean"&&result.exitCode===(result.valid?0:1)&&
      Object.keys(result).every(key=>key==="valid"||key==="exitCode"||key==="line")&&
      (!Object.hasOwn(result,"line")||(!result.valid&&Number.isInteger(result.line)&&result.line>=1&&result.line<=196608))){
      const {valid,exitCode,line}=result;
      status=valid?"completed":"error";
      syntaxCheck={valid,exitCode,...(line===undefined?{}:{line})};
    }
  }
  return {type:"tool",id:part.id,callID:part.id,tool:syntaxTool,projectionOnly:true,state:{
    status,input:{},output:"",redacted:true,metadata:{syntaxCheck},time:{start:time.created,
      ...(moment(time.completed)&&time.completed>=time.created?{end:time.completed}:{})}}};
}
const developerChecksTool="paasta_scope_developer_checks";
const manifestChecks=Object.freeze({
  package:[["dependencies","devDependencies","scripts"],["declaresNodeEngine","workspaceConfigured"]],
  typescript:[["compilerOptionCount"],["strict","noEmit","extendsConfigured"]]
});
function checkedFacts(raw,key){
  if(!record(raw))return null;
  if(raw.available===false)return Object.keys(raw).length===2&&["missing","unavailable","not-strict-json","not-json-object"].includes(raw.reason)?{available:false,reason:raw.reason}:null;
  if(raw.available!==true)return null;
  if(key==="node")return Object.keys(raw).length===2&&typeof raw.version==="string"&&/^v\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(raw.version)?{available:true,version:raw.version}:null;
  const [counts,flags]=manifestChecks[key];
  if(Object.keys(raw).length!==1+counts.length+flags.length||
    !counts.every(name=>Number.isSafeInteger(raw[name])&&raw[name]>=0&&raw[name]<=196608)||
    !flags.every(name=>typeof raw[name]==="boolean"))return null;
  return {available:true,...Object.fromEntries([...counts,...flags].map(name=>[name,raw[name]]))};
}
function developerChecksDisplay(part){
  const state=part.state,time=part.time;
  if(!safeID(part.id,label)||!record(state)||!moment(time?.created))throw unavailable();
  let status=["pending","running","error"].includes(state.status)?state.status:"unverified",developerChecks={};
  if(state.status==="completed"&&typeof part.executed==="boolean"&&record(state.input)&&!Object.keys(state.input).length&&
    moment(time.ran)&&moment(time.completed)&&time.ran>=time.created&&time.completed>=time.ran&&
    !Object.hasOwn(state,"error")&&Array.isArray(state.content)&&state.content.length===1&&state.content[0]?.type==="text"&&
    typeof state.content[0].text==="string"&&state.content[0].text.length<=2048){
    let result;try{result=JSON.parse(state.content[0].text);}catch{}
    if(record(result)&&Object.keys(result).length===3){
      const node=checkedFacts(result.node,"node"),pkg=checkedFacts(result.package,"package"),typescript=checkedFacts(result.typescript,"typescript");
      if(node&&pkg&&typescript){developerChecks={node,package:pkg,typescript};if(node.available||pkg.available||typescript.available)status="completed";}
    }
  }
  return {type:"tool",id:part.id,callID:part.id,tool:developerChecksTool,projectionOnly:true,state:{
    status,input:{},output:"",redacted:true,metadata:{developerChecks},time:{start:time.created,
      ...(moment(time.completed)&&time.completed>=time.created?{end:time.completed}:{})}}};
}
const inventoryTool="paasta_scope_workspace_inventory",inspectionTool="paasta_scope_project_inspection";
const projectOperations=new Set(["read_ranges","find_text","source_imports","source_outline","file_overview","dependency_inventory","diagnose_build_log"]);
function workspaceSummaryDisplay(part){
  const state=part.state,time=part.time,isInventory=part.name===inventoryTool;
  if(!safeID(part.id,label)||!record(state)||!moment(time?.created))throw unavailable();
  let status=["pending","running","error"].includes(state.status)?state.status:"unverified",summary={};
  if(state.status==="completed"&&typeof part.executed==="boolean"&&record(state.input)&&!Object.keys(state.input).length&&
    moment(time.ran)&&moment(time.completed)&&time.ran>=time.created&&time.completed>=time.ran&&
    !Object.hasOwn(state,"error")&&Array.isArray(state.content)&&state.content.length===1&&state.content[0]?.type==="text"&&
    typeof state.content[0].text==="string"&&Buffer.byteLength(state.content[0].text)<=16*1024){
    let result;try{result=JSON.parse(state.content[0].text);}catch{}
    const relative=path=>typeof path==="string"&&path.length>0&&path.length<=512&&/^[^/\x00-\x1f\x7f:\\]+(?:\/[^/\x00-\x1f\x7f:\\]+)*$/u.test(path)&&
      path.split("/").every(x=>x!=="."&&x!=="..");
    // New inspection receipts identify a failed row by its requested path.
    // Keep historical error-only receipts; project approved rows to counts.
    const inspectionError=row=>{
      const size=Object.keys(row).length;
      if(typeof row.error!=="string"||!/^[a-z-]{1,35}$/u.test(row.error))return false;
      if(size===1)return true;
      return size===2&&Object.hasOwn(row,"path")&&relative(row.path)&&
        /^[\p{L}\p{N}_][\p{L}\p{N}_.\/-]{0,179}$/u.test(row.path)&&
        row.path.split("/").every(x=>!x.startsWith(".")&&!x.endsWith("."));
    };
    if(isInventory&&record(result)&&Object.keys(result).length===2&&typeof result.limited==="boolean"&&
      Array.isArray(result.entries)&&result.entries.length<=24&&result.entries.every(x=>record(x)&&Object.keys(x).length===2&&
        relative(x.path)&&["file","directory"].includes(x.kind))){
      status="completed";
      summary={files:result.entries.filter(r=>r.kind==="file").length,directories:result.entries.filter(r=>r.kind==="directory").length,limited:result.limited};
    }else if(!isInventory&&record(result)&&Object.keys(result).length===2&&projectOperations.has(result.operation)&&
      Array.isArray(result.results)&&result.results.length>0&&result.results.length<=4&&
      result.results.every(x=>record(x)&&(Object.hasOwn(x,"error")?inspectionError(x):relative(x.path)))){
      const failed=result.results.filter(x=>Object.hasOwn(x,"error")).length;
      status=failed===result.results.length?"error":"completed";
      summary={operation:result.operation,checked:result.results.length-failed,failed};
    }
  }
  return {type:"tool",id:part.id,callID:part.id,tool:part.name,projectionOnly:true,state:{
    status,input:{},output:"",redacted:true,metadata:{workspaceSummary:summary},time:{start:time.created,
      ...(moment(time.completed)&&time.completed>=time.created?{end:time.completed}:{})}}};
}
const localControlNames=new Set(["paasta_scope_browser_layout","paasta_scope_desktop_show"]);
function localControlDisplay(part){
  const state=part.state,time=part.time,isLayout=part.name==="paasta_scope_browser_layout";
  if(!safeID(part.id,label)||!record(state)||!moment(time?.created))throw unavailable();
  let status=["pending","running","error"].includes(state.status)?state.status:"unverified",localControl={};
  if(state.status==="completed"&&record(state.input)&&!Object.keys(state.input).length&&typeof part.executed==="boolean"&&
     moment(time.completed)&&moment(time.ran)&&time.ran>=time.created&&time.ran<=time.completed&&
     Array.isArray(state.content)&&state.content.length===1&&state.content[0]?.type==="text"&&typeof state.content[0].text==="string"&&state.content[0].text.length<=1000){
    let result;try{result=JSON.parse(state.content[0].text);}catch{}
    const metric=(v,min)=>Number.isInteger(v)&&v>=min&&v<=1_000_000;
    if(isLayout&&result?.code==="browser-layout-ok"&&metric(result.viewport?.width,1)&&metric(result.viewport?.height,1)&&metric(result.horizontalOverflowPx,0)){
      status="completed";localControl={width:result.viewport.width,height:result.viewport.height,overflow:result.horizontalOverflowPx};
    }else if(!isLayout&&result?.code==="desktop-own-window-ok"&&result.visible===true){status="completed";}
  }
  return {type:"tool",id:part.id,callID:part.id,tool:part.name,projectionOnly:true,state:{status,input:{},output:"",redacted:true,metadata:{localControl},
    time:{start:time.created,...(moment(time.completed)&&time.completed>=time.created?{end:time.completed}:{})}}};
}

const workspaceActionTool="paasta_scope_workspace_action";
const actionKinds=new Set(["backend_status","browser_layout","inventory","discover","developer_checks"]);
const actionCodes=new Set(["backend-preview-no-active","backend-preview-healthy","backend-preview-degraded","backend-preview-cancelled",
 "browser-layout-ok","browser-layout-no-preview","browser-layout-not-approved","browser-layout-desktop-required","browser-layout-busy","browser-layout-unavailable"]);
function workspaceActionDisplay(part){
 const {state,time}=part;
 if(!safeID(part.id,label)||!record(state)||!moment(time?.created))throw unavailable();
 const action=record(state.input)&&Object.keys(state.input).length===1&&actionKinds.has(state.input.action)?state.input.action:null;
 let status=["pending","running","error"].includes(state.status)?state.status:"unverified";
 let code=null;
 if(action&&state.status==="completed"&&typeof part.executed==="boolean"&&moment(time.ran)&&time.ran>=time.created&&moment(time.completed)&&time.completed>=time.ran&&
    state.content?.length===1&&state.content[0]?.type==="text"&&typeof state.content[0].text==="string"&&state.content[0].text.length<=8192){
   let receipt;try{receipt=JSON.parse(state.content[0].text);}catch{}
   if(record(receipt)&&Object.keys(receipt).length===1&&receipt.code==="workspace-action-skipped"){code=receipt.code;}
   else if(record(receipt)&&actionCodes.has(receipt.code)&&((action==="backend_status"&&receipt.code.startsWith("backend-preview-"))||
        (action==="browser_layout"&&receipt.code.startsWith("browser-layout-")))){code=receipt.code;status="completed";}
 }
 return {type:"tool",id:part.id,callID:part.id,tool:workspaceActionTool,projectionOnly:true,state:{status,input:{},output:"",redacted:true,
    metadata:{workspaceAction:{action,code}},time:{start:time.created,...(moment(time.completed)&&time.completed>=time.created?{end:time.completed}:{})}}};
}

function skippedScopedTool(part){
 const {name,state,time,id}=part;
 if(name===workspaceActionTool||!/^paasta_scope_[a-z_]{1,60}$/.test(name??"")||!safeID(id,label)||
   state?.status!=="completed"||typeof part.executed!=="boolean"||!moment(time?.created)||
   !moment(time?.ran)||!moment(time?.completed)||time.ran<time.created||time.ran>time.completed||!Array.isArray(state.content)||
   state.content.length!==1||state.content[0]?.type!=="text"||state.content[0].text!=='{"code":"workspace-action-skipped"}')return null;
 return {type:"tool",id,callID:id,tool:name,projectionOnly:true,state:{status:"unverified",input:{},output:"",redacted:true,
    metadata:{scopedSkipped:true},time:{start:time.created,end:time.completed}}};
}
export function projectOpenCodeV2ReadOnlyTranscript(rows,{sessionId}={}) {
  if(!safeID(sessionId,sessionID)||!Array.isArray(rows)||rows.length>10000)throw unavailable();
  const ids=new Set(),qaTurns=new Set(),turnFor=[];
  let turn=-1,assistantFailed=false;
  for(const [index,row] of rows.entries()){
    if(row?.type==='user')turn=index;
    turnFor.push(turn);
    const content=row?.payload?.content??row?.content;
    if(row?.type==='assistant'&&row.sessionID===sessionId&&Array.isArray(content)&&content.length<=10000&&
       content.some(part=>part?.type==='tool'&&([qaVisualTool,previewCheckTool].includes(part.name)||isBackendPreviewPart(part))))qaTurns.add(turn);
  }
  return rows.map((row,index)=>{
    if(!record(row)||row.sessionID!==sessionId||!safeID(row.id,rowID)||ids.has(row.id))throw unavailable();
    ids.add(row.id);
    // v2 HTTP may store variant fields in payload; do not allow conflicting variants.
    if(row.payload!==undefined&&!record(row.payload))throw unavailable();
    const value=row.payload??row;
    if(value!==row&&['text','files','agents','skills','content','agent','model','finish','error'].some(key=>Object.hasOwn(row,key)))throw unavailable();
    if(value.time&&row.time&&value.time!==row.time)throw unavailable();
    const time=row.time??value.time;
    if(!moment(time?.created))throw unavailable();
    const info={id:row.id,role:row.type,sessionID:sessionId,time:{created:time.created}};
    if(row.type==='user'){
      assistantFailed=false;
      if(typeof value.text!=='string')throw unavailable();
      const parts=[{type:'text',text:value.text}];
      if(Array.isArray(value.files)){
        for(const file of value.files.slice(0,20)){
          try{parts.push(displayAttachment(file));}
          catch{parts.push(notice("پیوست قبلی در این نما قابل پیش‌نمایش نیست."));}
        }
        if(value.files.length>20)parts.push(notice("پیوست‌های بیشتری در تاریخچه محفوظ‌اند."));
      }else if(value.files!==undefined)parts.push(notice("پیوست قبلی در این نما قابل پیش‌نمایش نیست."));
      if((Array.isArray(value.agents)&&value.agents.length)||(Array.isArray(value.skills)&&value.skills.length))
        parts.push(notice("این پیام به یک دستیار یا مهارت اشاره دارد."));
      return {info,parts};
    }
    if(row.type==='turn-ended'){
      const hadError=assistantFailed;assistantFailed=false;
      if(hadError)return null;
      const projection={...info,role:'assistant',projectionOnly:true};
      if(value.outcome==='failed')return {info:{...projection,error:archivedError()},parts:[]};
      return {info:projection,parts:[notice("این نوبت از گفتگو متوقف شد.")]};
    }
    if(Object.hasOwn(historyNotices,row.type))return {info:{...info,role:'assistant',projectionOnly:true},parts:[notice(historyNotices[row.type])]};
    if(row.type!=='assistant'||!Array.isArray(value.content)||value.content.length>10000 )throw unavailable();
    if(safeID(value.agent,label))info.agent=value.agent;
    if(value.error!==undefined){info.error=displayNativeProviderError(value.error);assistantFailed=true;}
    if(time.completed!==undefined){
      if(!moment(time.completed)||time.completed<time.created)throw unavailable();
      info.time.completed=time.completed;
    }
    if(value.finish!==undefined){
      if(!safeID(value.finish,label))throw unavailable();
      info.finish=value.finish;
    }
    const toolIDs=new Set();
    const parts=value.content.flatMap(part=>{
      if(!record(part))throw unavailable();
      if(part.type==='tool'){
        try{
          const tool=skippedScopedTool(part)??(part.name===qaVisualTool?qaToolDisplay(part):part.name===previewCheckTool?previewCheckDisplay(part):isBackendPreviewPart(part)?backendPreviewDisplay(part):part.name===workspaceActionTool?workspaceActionDisplay(part):part.name===worksheetReadTool?workspaceReadDisplay(part):part.name===syntaxTool?syntaxToolDisplay(part):part.name===developerChecksTool?developerChecksDisplay(part):part.name===inventoryTool||part.name===inspectionTool?workspaceSummaryDisplay(part):localControlNames.has(part.name)?localControlDisplay(part):completedToolDisplay(part));
          if(toolIDs.has(tool.id))return notice("این فراخوانی ابزار دوباره در تاریخچه ثبت شده است.");
          toolIDs.add(tool.id);
          return tool;
        }catch{
          return notice(part.state?.status==='error'?"این فراخوانی ابزار با خطا پایان یافته است.":"جزئیات این فراخوانی ابزار در این نما در دسترس نیست.");
        }
      }
      if(!['text','reasoning'].includes(part.type)||typeof part.text!=='string')throw unavailable();
      if(part.type==='reasoning'&&qaTurns.has(turnFor[index]))return [];
      return {type:part.type,text:part.text};
    });
    if(info.finish==='stop'&&moment(info.time.completed)&&!info.error&&
        !parts.some(p=>p.type==='text'&&!p.projectionOnly&&p.text.trim())){
      info.error={name:'NoVisibleOutput',data:{message:'مدل پاسخ را تمام کرد، اما متن نهاییِ قابل نمایش برنگرداند. این پیام به‌تنهایی به معنای قطع اتصال یا شکست ابزار نیست.'}};
    }
    return {info,parts};
  }).filter(Boolean);
}
