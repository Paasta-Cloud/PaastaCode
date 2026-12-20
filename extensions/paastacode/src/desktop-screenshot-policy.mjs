// Check the *current* engine turn, not the UI dropdown or a previous workflow model.
// This module binds only screenshots; it never opens/navigates/scans a browser.
const sessionId=/^ses_[A-Za-z0-9]{1,120}$/;
const messageId=/^msg_[A-Za-z0-9]{1,120}$/;
const callId=/^[A-Za-z0-9_-]{1,180}$/;
const providers=new Set(["paasta","paasta-responses"]);
const active=new Set(["busy","retry"]);
const obj=value=>value!==null&&typeof value==="object"&&!Array.isArray(value);
const own=(o,k)=>obj(o)&&Object.hasOwn(o,k)?o[k]:undefined;
const fallback=reason=>({
  ok:false,code:"screenshot-text-fallback",reason,imageSent:false,
  message:"Screenshot not sent. Use layout for geometry on an approved local preview, or outline for visible headings and controls. Follow the desktop approval flow for the current tab.",
});

export async function activeScreenshotBinding({runtime,models,engineModels,engineReasoningModels,fundingMode}={}){
  if(!runtime?.url||!Array.isArray(models))return {fallback:fallback("unknown-model")};
  try{
    const status=await runtime.call("/session/status",{timeout:3500});
    if(!obj(status)||Object.entries(status).some(([id,value])=>
      !sessionId.test(id)||!["idle","busy","retry"].includes(value?.type)))return {fallback:fallback("unbound-session")};
    const sessions=Object.entries(status).filter(([,value])=>active.has(value.type));
    if(sessions.length!==1)return {fallback:fallback("unbound-session")};
    const session=sessions[0][0];
    const messages=await runtime.call("/session/"+session+"/message?limit=1",{timeout:3500});
    const message=Array.isArray(messages)?messages.at(-1):null,info=message?.info;
    if(info?.role!=="assistant"||info.sessionID!==session||!messageId.test(info.id||"")||info.summary===true||
      info.error||info.time?.completed||!providers.has(info.providerID)||typeof info.modelID!=="string")
      return {fallback:fallback("unbound-session")};
    const candidates=Array.isArray(message.parts)?message.parts.filter(part=>
      part?.type==="tool"&&part.tool==="paasta_workspace_desktop"&&part.state?.status==="running"&&part.state.input?.action==="screenshot"):[];
    if(candidates.length!==1)return {fallback:fallback("unbound-tool")};
    const [part]=candidates;
    if(part.sessionID!==session||part.messageID!==info.id||!callId.test(part.callID||""))
      return {fallback:fallback("unbound-tool")};
    const binding={session,message:info.id,call:part.callID,provider:info.providerID,model:info.modelID};
    const advertised=models.find(candidate=>candidate?.id===info.modelID);
    if(fundingMode==="subscription"){
      if(advertised?.input_modalities_source!=="paasta-subscription")
        return {fallback:fallback("unverified-subscription-catalogue")};
      if(!advertised.input_modalities?.includes("image"))
        return {fallback:fallback("subscription-image-not-supported"),evidenceBinding:binding};
    }
    const fitted=own(info.providerID==="paasta"?engineModels:engineReasoningModels,info.modelID);
    if(!Array.isArray(advertised?.input_modalities)||!Array.isArray(fitted?.modalities?.input))
      return {fallback:fallback("unknown-model")};
    if(!advertised.input_modalities.includes("image")||!fitted.modalities.input.includes("image")||fitted.attachment!==true)
      return {fallback:fallback("image-not-supported")};
    return {binding};
  }catch{return {fallback:fallback("unverified-execution")};}
}
export const screenshotBindingMatches=(before,after)=>!!before&&!!after&&
  ["session","message","call","provider","model"].every(key=>before[key]===after[key]);
export const screenshotUnavailable=reason=>fallback(reason);
