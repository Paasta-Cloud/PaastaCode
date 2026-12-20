import {buildOpenCodeV2ProbeConfig,openCodeV2RelayTokenEnv} from "./opencode-v2-config.mjs";

const error=code=>Object.assign(new Error("OpenCode v2 provider compatibility check failed"),{code});
const record=value=>value!==null&&typeof value==="object"&&!Array.isArray(value);
const distinct=value=>Array.isArray(value)&&value.every(x=>typeof x==="string")&&new Set(value).size===value.length;
const same=(a,b)=>distinct(a)&&distinct(b)&&a.length===b.length&&a.every(x=>b.includes(x));
const ownKeys=(value,allowed)=>record(value)&&Object.keys(value).every(key=>allowed.includes(key));
const inputKinds=["text","image","pdf"];
const providerIds=["paasta","paasta-responses"];

// Caller derives allowedModels from a trusted account-specific capability catalog,
// not project config. A relay created and retained by the application is mandatory.
export function buildOpenCodeV2ProviderConfig(generatedV1,{relay,allowedModels,textOnly=false,verifiedChatImages=new Set(),workspaceRead=false}={}){
  if(!record(relay)||typeof relay.apiKey!=="string"||!/^[a-zA-Z0-9_-]{24,256}$/.test(relay.apiKey))
    throw error("v2_invalid_application_relay");
  if(!record(allowedModels)||Object.keys(allowedModels).length===0||
     Object.keys(allowedModels).some(id=>!providerIds.includes(id)))
    throw error("v2_invalid_catalog_allowlist");

  const translated=buildOpenCodeV2ProbeConfig({...generatedV1,agent:{}},{relayBaseURL:relay.baseURL});
  const inventory=Object.entries(translated.config.providers);
  if(!same(inventory.map(([id])=>id),Object.keys(allowedModels)))throw error("v2_provider_not_in_catalog");
  const expected=new Map();
  for(const [providerID,provider] of inventory){
    const live=allowedModels[providerID];
    if(!record(live)||!same(Object.keys(provider.models),Object.keys(live)))
      throw error("v2_models_not_in_catalog");
    for(const [id,native] of Object.entries(provider.models)){
      const raw=generatedV1.provider[providerID].models[id];
      const rule=live[id],inputs=Array.isArray(raw.modalities?.input)?[...new Set(raw.modalities.input)]:null;
      const outputs=raw.modalities?.output;
      const efforts=(native.variants??[]).map(v=>v.settings.reasoningEffort);
      if(!ownKeys(rule,["input","output","tools","context","maxOutput","efforts"])||
         !same(inputs,rule.input)||!rule.input.includes("text")||rule.input.some(kind=>!inputKinds.includes(kind))||
         !same(outputs,rule.output)||!same(rule.output,["text"])||
         rule.tools!==true||raw.toolcall!==rule.tools||raw.attachment!==rule.input.some(kind=>kind!=="text")||
         native.limit.context!==rule.context||native.limit.output!==rule.maxOutput||!same(efforts,rule.efforts)||
         rule.maxOutput>rule.context)
        throw error("v2_model_capability_mismatch");
      if(providerID==="paasta-responses"&&(!Object.hasOwn(allowedModels.paasta,id)||!efforts.length||
         Object.values(raw.variants??{}).some(v=>v.store!==false)))
        throw error("v2_invalid_responses_route");
      native.capabilities={...native.capabilities,tools:textOnly?(workspaceRead&&providerID==="paasta"):rule.tools,input:textOnly?(providerID==="paasta"&&verifiedChatImages.has(id)&&rule.input.includes("image")?["text","image"]:["text"]):[...rule.input],output:[...rule.output]};
      if(textOnly&&!native.variants?.length)native.variants=[];
      const expectedRow={providerID,id,tools:native.capabilities.tools,input:[...native.capabilities.input],output:[...native.capabilities.output],
        context:rule.context,maxOutput:rule.maxOutput,variants:(native.variants??[]).map(v=>v.id)};
      expected.set(providerID+"/"+id,expectedRow);
    }
  }

  const config={
    providers:translated.config.providers,
    model:translated.config.model,
    agents:{title:{model:translated.config.agents.title.model}},
    policies:translated.config.policies.filter(rule=>rule.action==="provider.use"),
  };

  function catalogMatches(rows){
    if(!Array.isArray(rows)||rows.length!==expected.size)return false;
    const seen=new Set();
    for(const row of rows){
      const key=row?.providerID+"/"+row?.id, target=expected.get(key);
      if(!target||seen.has(key)||row.modelID!==target.id||row.enabled!==true||
         row.capabilities?.tools!==target.tools||!same(row.capabilities?.input,target.input)||
         !same(row.capabilities?.output,target.output)||row.limit?.context!==target.context||
         row.limit?.output!==target.maxOutput||
         !same(Array.isArray(row.variants)?row.variants.map(value=>value?.id):[],target.variants))return false;
      seen.add(key);
    }
    return true;
  }

  async function waitForCatalog(request,{timeout=8000,interval=125,signal}={}){
    if(typeof request!=="function"||!Number.isSafeInteger(timeout)||timeout<1||timeout>30000||
       !Number.isSafeInteger(interval)||interval<1||interval>1000)throw error("v2_bad_catalog_readiness_options");
    const until=performance.now()+timeout;
    do{
      signal?.throwIfAborted();
      try{
        const result=await request("/api/model",{timeout:Math.max(50,Math.ceil(until-performance.now()))});
        if(performance.now()<=until&&result?.status===200&&catalogMatches(result.data?.data)){
          signal?.throwIfAborted();
          return {ready:true,models:expected.size};
        }
      }catch{signal?.throwIfAborted();}
      const remaining=until-performance.now();
      if(remaining>0){
        const {setTimeout}=await import("node:timers/promises");
        await setTimeout(Math.min(interval,remaining),undefined,{signal});
      }
    }while(performance.now()<until);
    throw error("v2_catalog_not_ready");
  }

  // The token is injected only into the child process. Do not copy it to a
  // config file, console, UI or diagnostics; /api/model remains internal.
  function resolveModel({providerID,id,variant}={}){
    const row=expected.get(providerID+"/"+id);
    if(!row||row.providerID!==providerID||row.id!==id||
       (variant!==undefined&&(typeof variant!=="string"||!row.variants.includes(variant))))
      throw error("v2_model_scope_not_allowed");
    return {providerID,id,...(variant!==undefined?{variant}:{})};
  }

  return {config,engineEnv:{[openCodeV2RelayTokenEnv]:relay.apiKey},waitForCatalog,catalogMatches,resolveModel};
}

// Invoke only with the canonical return value from Paasta's providerConfig(),
// never a project/renderer config. The declaration is intentionally narrower
// than Paasta's billing/catalog capabilities. Its policy denies tool execution
// independently of the model's capabilities.
export function buildOpenCodeV2TextProviderConfig(generatedV1,{relay,verifiedChatImages=new Set(),workspaceRead=false}={}){
  if(!record(generatedV1?.provider)||!distinct(generatedV1.enabled_providers)||
     !same(generatedV1.enabled_providers,Object.keys(generatedV1.provider))||
     generatedV1.enabled_providers.some(id=>!providerIds.includes(id)))
    throw error("v2_invalid_canonical_catalog");
  const allowedModels=Object.fromEntries(generatedV1.enabled_providers.map(providerID=>{
    const models=generatedV1.provider[providerID]?.models;
    if(!record(models)||!Object.keys(models).length)throw error("v2_invalid_canonical_catalog");
    return [providerID,Object.fromEntries(Object.entries(models).map(([id,row])=>{
      if(!record(row)||!Array.isArray(row.modalities?.input)||!Array.isArray(row.modalities?.output)||
         !record(row.limit)||(row.variants!==undefined&&!record(row.variants)))
        throw error("v2_invalid_canonical_catalog");
      return [id,{input:[...new Set(row.modalities.input)],output:[...row.modalities.output],tools:row.toolcall,
        context:row.limit.context,maxOutput:row.limit.output,
        efforts:Object.values(row.variants??{}).map(variant=>variant?.reasoningEffort)}];
    }))];
  }));
  const built=buildOpenCodeV2ProviderConfig(generatedV1,{relay,allowedModels,textOnly:true,verifiedChatImages,workspaceRead});
  const denied=["tool.use","mcp.use","skill.use","plugin.use","integration.connect"]
    .map(action=>({action,resource:"*",effect:"deny"}));
  const permissions=[{action:"*",resource:"*",effect:"deny"},{action:"external_directory",resource:"*",effect:"deny"}];
  return {...built,config:{...built.config,permissions,
    agents:{title:{...built.config.agents.title,permissions}},
    policies:[...built.config.policies,...denied],update:"disable",share:"disabled",snapshots:false,
    compaction:{auto:false},experimental:{todo:false}}};
}
