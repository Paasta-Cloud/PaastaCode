// Text-only OpenCode 2 trial config. The broker must run native V2 in a disposable,
// empty project and keep the real checkout out of the engine environment and API.
import {buildOpenCodeV2ProviderConfig} from "./opencode-v2-provider.mjs";

const deny=(action,resource="*")=>({action,resource,effect:"deny"});
const scopes=[
 "tool.use","mcp.use","skill.use","plugin.use","integration.connect","websearch.use",
 "experimental.tool.auto","experimental.permission.save","experimental.server.pair",
];
const forbidden=()=>[deny("*"),deny("external_directory")];
export const openCodeV2TextTrialSessionTitle="PaastaCode conversation";

// Requires a broker-owned relay and account-authoritative inventory, then
// intentionally downgrades what this engine may do, without modifying billing.
export function buildOpenCodeV2TextTrialConfig(generatedV1,options){
 const input=buildOpenCodeV2ProviderConfig(generatedV1,options);
 const {providers,model,policies}=input.config;
 const expected=new Map();
 for(const [providerID,provider] of Object.entries(providers)){
   for(const [id,native] of Object.entries(provider.models)){
     native.capabilities={...native.capabilities,tools:false,input:["text"],output:["text"]};
     native.variants??=[];
     expected.set(providerID+"/"+id,native);
   }
 }
 const config={
  providers,model,default_agent:"build",permissions:forbidden(),
  // Fixed instructions only. Never copy legacy project agents or injected prompts here.
  agents:{build:{system:"You are PaastaCode in text-only chat. You can reason over the text supplied by the user. No filesystem, tools, network or attachments are available.",mode:"primary",permissions:forbidden()}},
  policies:[...policies,...scopes.map(scope=>deny(scope))],
  update:"disable",share:"disabled",snapshots:false,compaction:{auto:false},warming:false,automations:false,
  formatter:false,lsp:false,websearch:false,plugins:[],instructions:[],skills:[],commands:{},references:{},
  mcp:{servers:{}},experimental:{todo:false,machine_relays:false,subagent_depth:0,image_generate:false,video_generate:false},
 };
 const values=(actual,expected)=>Array.isArray(actual)&&actual.length===expected.length&&
  new Set(actual).size===actual.length&&actual.every(item=>expected.includes(item));
 function catalogMatches(rows){
   if(!Array.isArray(rows)||rows.length!==expected.size)return false;
   const seen=new Set();
   return rows.every(row=>{
     const key=row?.providerID+"/"+row?.id,native=expected.get(key);
     if(!native||seen.has(key))return false;
     seen.add(key);
     return row.modelID===row.id&&row.enabled===true&&row.capabilities?.tools===false&&
       values(row.capabilities.input,["text"])&&values(row.capabilities.output,["text"])&&
       row.limit?.context===native.limit.context&&row.limit?.output===native.limit.output&&
       values((row.variants??[]).map(variant=>variant?.id), (native.variants??[]).map(variant=>variant.id));
   });
 }
 async function waitForCatalog(request,{signal,timeout=8000}={}){
   if(typeof request!=="function"||!Number.isSafeInteger(timeout)||timeout<1||timeout>30000)throw new TypeError("Invalid catalogue probe");
   const until=performance.now()+timeout;
   do {
     signal?.throwIfAborted();
     try {
       const result=await request("/api/model",{timeout:Math.max(50,Math.ceil(until-performance.now()))});
       if(performance.now()<=until&&result?.status===200&&catalogMatches(result.data?.data)){
         signal?.throwIfAborted();return {ready:true,models:expected.size};
       }
     } catch {signal?.throwIfAborted();}
     const left=until-performance.now(),{setTimeout}=await import("node:timers/promises");
     if(left>0)await setTimeout(Math.min(left,125),undefined,{signal});
   } while(performance.now()<until);
   throw Object.assign(new Error("Native text-only catalogue did not converge"),{code:"v2_text_trial_catalog_not_ready"});
 }
 return {config,engineEnv:input.engineEnv,catalogMatches,waitForCatalog};
}

