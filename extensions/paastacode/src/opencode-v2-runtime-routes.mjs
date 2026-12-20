import {openCodeV2Contract} from "./opencode-v2-contract.mjs";
// Closed compatibility surface for the native OpenCode 2 text-only lane.
// The private transport and its global native configuration must deny all tools.
import {isAbsolute,normalize} from "node:path";
import {createOpenCodeV2SessionAdapter} from "./opencode-v2-session-adapter.mjs";
import {projectOpenCodeV2ReadOnlyTranscript} from "./opencode-v2-transcript.mjs";

const route=/^\/session\/(ses_[A-Za-z0-9_-]{1,128})(?:\/(prompt_async|message))?$/;
const modelLabel=/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,159}$/;
const plain=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const keys=(value,allowed)=>plain(value)&&Object.keys(value).every(key=>allowed.includes(key));
const bad=(status,code)=>Object.assign(new Error(code),{status,code});
const unsupported=()=>bad(501,"opencode_v2_text_only");
const invalid=()=>bad(400,"opencode_v2_invalid_request");
const unavailable=()=>bad(502,"opencode_v2_invalid_response");
const denied=()=>bad(403,"opencode_v2_dispatch_not_authorized");
const exact=(res,status)=>{if(res?.status===status)return res.data; if([400,401,403,404,409].includes(res?.status))throw bad(res.status,"opencode_v2_native_request_denied");throw unavailable();};
const permissionRules=(workspaceRead,workspaceInventory,workspaceQa,workspaceExtra)=>[{action:"*",resource:"*",effect:"deny"},{action:"external_directory",resource:"*",effect:"deny"},...(workspaceRead?[{action:"paasta_scope_workspace_read",resource:"*",effect:"allow"}]:[]),...(workspaceInventory?[{action:"paasta_scope_workspace_inventory",resource:"*",effect:"allow"}]:[]),...(workspaceQa?[{action:"paasta_scope_qa_visual_review",resource:"*",effect:"allow"}]:[]),...workspaceExtra.map(action=>({action,resource:"*",effect:"allow"}))];
const boundPath=value=>process.platform==="win32"?normalize(value).toLowerCase():normalize(value);
const idOK=(id,rx)=>typeof id==="string"&&rx.test(id);
function validatePermission(value){
  if(!Array.isArray(value)||value.length>256||value.some(rule=>!keys(rule,["permission","pattern","action"])||
    typeof rule.permission!=="string"||!rule.permission.length||rule.permission.length>512||
    typeof rule.pattern!=="string"||!rule.pattern.length||rule.pattern.length>4096||
    !["allow","ask","deny"].includes(rule.action)))throw invalid();
}
function projection(rows,scope){return projectOpenCodeV2ReadOnlyTranscript(rows,scope);}

export function createOpenCodeV2RuntimeRoutes({request,workspace,nativeWorkspace=workspace,ownsSession,recordSession,beforeDispatch,resolveModel,
  cancelDispatch,resolveAttachments,workspaceRead=false,workspaceInventory=false,workspaceQa=false,workspaceExtra=[],isolatedExclusive=true}={}){
  if(!Array.isArray(workspaceExtra)||workspaceExtra.some(value=>value==="paasta_scope_preview_check"?workspaceQa!==true:!["paasta_scope_workspace_action","paasta_scope_capability_discovery","paasta_scope_public_web_search","paasta_scope_backend_status","paasta_scope_git_metadata","paasta_scope_backend_preview","paasta_scope_project_data_transform","paasta_scope_project_inspection","paasta_scope_developer_checks","paasta_scope_ask_user","paasta_scope_dicode_calculator","paasta_scope_project_notes","paasta_scope_vibefarsi_theme","paasta_scope_bundled_skill","paasta_scope_syntax_check","paasta_scope_browser_layout","paasta_scope_desktop_show"].includes(value))||typeof request!=="function"||typeof beforeDispatch!=="function"||
     typeof workspace!=="string"||!isAbsolute(workspace)||
     resolveModel!==undefined&&typeof resolveModel!=="function"||
     cancelDispatch!==undefined&&typeof cancelDispatch!=="function")throw new TypeError("Invalid text lane transport");
  const session=createOpenCodeV2SessionAdapter({
    request:(path,options)=>path==="/api/session"&&options?.method==="POST"?
      request(path,{...options,body:{...options.body,permissions:permissionRules(workspaceRead,workspaceInventory,workspaceQa,workspaceExtra)}}):request(path,options),
    workspace,nativeWorkspace,ownsSession,recordSession,isolatedExclusive,projectMessages:projection,
  });
  let queue=Promise.resolve();
  const serialize=work=>{const task=queue.then(work);queue=task.catch(()=>{});return task;};
  async function run(path,{method="GET",body,timeout}={}){
    if(method==="GET"&&body!==undefined)throw invalid();
    if(method==="GET"&&path==="/global/health"){
      const info=exact(await request("/api/info",{method,timeout}),200);
      if(info?.version!==openCodeV2Contract.version)throw unavailable();
      return {healthy:true,version:info.version};
    }
    if(method==="GET"&&path==="/path"){
      const location=exact(await request("/api/location",{method,timeout}),200);
      if(typeof location?.directory!=="string"||!isAbsolute(location.directory)||boundPath(location.directory)!==boundPath(nativeWorkspace))throw unavailable();
      return {directory:workspace,worktree:workspace};
    }
    // This text-only route set never admits MCP registration, permission replies
    // or questions. Do not proxy these legacy controls to native endpoints.
    if(method==="GET"&&path==="/mcp")return {};
    if(method==="GET"&&(path==="/permission"||path==="/question"))return [];
    if(method==="POST"&&path==="/session"){
      const input=body===undefined?{}:body;
      if(!keys(input,["title","parentID","permission"]))throw unsupported();
      if(Object.hasOwn(input,"permission"))validatePermission(input.permission);
      const {permission,...rest}=input;
      return session.call(path,{method,body:rest,timeout});
    }
    const match=typeof path==="string"&&path.match(route);
    if(match&&method==="PATCH"&&!match[2]){
      if(!keys(body,["title","permission"]))throw unsupported();
      if(Object.hasOwn(body,"permission")){
        validatePermission(body.permission);
        if(Object.hasOwn(body,"title")&&typeof body.title!=="string")throw invalid();
        const id=match[1];
        await session.call(path,{timeout});
        exact(await request("/api/session/"+id,{method,body:{permissions:permissionRules(workspaceRead,workspaceInventory,workspaceQa,workspaceExtra),
          ...(Object.hasOwn(body,"title")?{title:body.title}:{})},timeout}),204);
        return session.call(path,{timeout});
      }
    }
    if(match&&method==="POST"&&match[2]==="prompt_async"){
      const id=match[1];
      if(!keys(body,["agent","model","variant","parts"])||body.agent!=="build"||
         !keys(body.model,["providerID","modelID"])||!idOK(body.model.providerID,modelLabel)||
         !idOK(body.model.modelID,modelLabel)||!Array.isArray(body.parts)||!body.parts.length||body.parts.length>100||
         body.parts.some(p=>p?.type==="file"?!resolveAttachments||!keys(p,["type","mime","filename","url"]):!keys(p,["type","text","synthetic"])||p.type!=="text"||typeof p.text!=="string"||p.synthetic!==undefined&&p.synthetic!==true))throw unsupported();
      const text=body.parts.filter(p=>p.type==="text").map(p=>p.text).join("\n\n");
      if(!body.parts.some(p=>p.type==="text"&&p.synthetic!==true&&p.text.trim())||!text.trim()||Buffer.byteLength(text)>256*1024)throw unsupported();
      if(body.variant!==undefined&&(typeof body.variant!=="string"||!/^paasta-effort-(minimal|low|medium|high|xhigh|max)$/.test(body.variant)||!resolveModel))throw unsupported();
      await session.call("/session/"+id,{timeout});
      const {providerID,modelID}=body.model;
      const transcript=await session.call("/session/"+id+"/message?limit=40",{timeout});
      const history=[];let size=0;
      for(let index=transcript.length-1;index>=0;index--){
        const row=transcript[index],role=row?.info?.role;
        if(!["user","assistant"].includes(role)||row.info.projectionOnly||row.info.summary)continue;
        const content=row.parts.filter(p=>p?.type==="text"&&!p.projectionOnly&&!p.synthetic&&typeof p.text==="string").map(p=>p.text).join("\n");
        if(!content)continue;
        size+=Buffer.byteLength(content);
        if(size>96*1024)break;
        history.unshift({role,content});
      }
      const selection={sessionId:id,providerID,modelID,variant:body.variant,text,history};
      const files=body.parts.filter(p=>p.type==="file");
      if(files.length)selection.files=await resolveAttachments(selection,files);
      const model=resolveModel?await resolveModel(selection):{providerID,id:modelID};
      if(!keys(model,["providerID","id","variant"])||model.providerID!==providerID||model.id!==modelID||
         model.variant!==body.variant)throw denied();
      if(await beforeDispatch(selection)!==true)throw denied();
      try{
        if(await ownsSession(id)!==true)throw denied();
        exact(await request("/api/session/"+id+"/model",{method,body:{model},timeout}),204);
        if(await ownsSession(id)!==true)throw denied();
        const wire=await request("/api/session/"+id+"/prompt",{method,body:{text,...(selection.files?.length?{files:selection.files}:{}),resume:true},timeout});
        if(wire.status===400&&wire.data?.field==="files")throw bad(400,"تصویر خراب است یا موتور نتوانست آن را بخواند.");
        const result=exact(wire,200)?.data;
        if(!plain(result)||result.sessionID!==id||result.type!=="user"||
           !idOK(result.id,/^msg_[A-Za-z0-9_-]{1,128}$/)||result.payload?.text!==text)throw unavailable();
        return null;
      }catch(error){
        try{await cancelDispatch?.(id);}catch{/* Best effort: never retry a dispatched prompt. */}
        throw error;
      }
    }
    if(typeof path==="string"&&(path==="/session"||path.startsWith("/session/")))return session.call(path,{method,body,timeout});
    throw unsupported();
  }
  return Object.freeze({call:(path,options)=>serialize(()=>run(path,options))});
}
