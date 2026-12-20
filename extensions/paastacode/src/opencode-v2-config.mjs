// Experimental only: generated v1 Paasta config -> OpenCode 2.6.4 catalogue probe.
// Native format: https://opencode.ai/docs/migrate-v1/ and /docs/providers/.
// This is deliberately not an engine switch, production sandbox, or plug-in port.
export const openCodeV2RelayTokenEnv = 'PAASTA_OPENCODE_V2_RELAY_TOKEN';
const nativePackages = Object.freeze({
  paasta: ['@ai-sdk/openai-compatible', '@opencode/ai/providers/openai-compatible'],
  'paasta-responses': ['@ai-sdk/openai', '@opencode/ai/providers/openai-compatible/responses'],
});
const efforts = new Set(['none','minimal','low','medium','high','xhigh','max']);
const idPattern = /^[a-z0-9][a-z0-9._:/-]{0,199}$/i;
const simpleAgentIds = ['build','paasta-plan','paasta-team'];
const deny = (action, resource='*') => ({ action, resource, effect:'deny' });
const invalid = code => Object.assign(new Error('Invalid experimental OpenCode v2 probe config'), { code });
const record = value => value !== null && typeof value === 'object' &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const plainText = (value, max) => typeof value === 'string' && value.length <= max &&
  !/\{(?:env|file):/i.test(value) && !value.includes('\0');

function loopback(value){
  // Deliberately do not accept alternative IP encodings, paths, auth, or a redirectable public origin.
  if(typeof value !== 'string' || !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/?$/.test(value))throw invalid('v2_relay_not_loopback');
  let endpoint;
  try { endpoint = new URL(value); } catch { throw invalid('v2_relay_not_loopback'); }
  if(!endpoint.port)throw invalid('v2_relay_invalid_port');
  return endpoint.origin;
}

function model(id, legacy, transport){
  if(!idPattern.test(id) || id.split('/').some(part=>['','.','..','__proto__','prototype','constructor'].includes(part)) ||
      !record(legacy) || !record(legacy.limit) || legacy.toolcall !== true ||
      !Number.isSafeInteger(legacy.limit.context) || legacy.limit.context <= 0 ||
      !Number.isSafeInteger(legacy.limit.output) || legacy.limit.output <= 0)throw invalid('v2_invalid_model');
  const variants = [];
  if(legacy.variants !== undefined && !record(legacy.variants))throw invalid('v2_invalid_variant');
  for(const [key,value] of Object.entries(legacy.variants??{})){
    if(!record(value) || !efforts.has(value.reasoningEffort) || key !== 'paasta-effort-'+value.reasoningEffort ||
       (value.store !== undefined && (value.store !== false || transport !== 'paasta-responses')))throw invalid('v2_invalid_variant');
    // Preserve Paasta IDs for enumeration. Native on-wire effort still needs a
    // separate fixture; this catalogue probe is not evidence that the route works.
    variants.push({id:key,settings:{reasoningEffort:value.reasoningEffort},
      ...(transport === 'paasta-responses'?{body:{store:false}}:{})});
  }
  return {
    modelID:id,
    name:plainText(legacy.name,180) && legacy.name.trim()?legacy.name:id,
    // Tools/media stay off in this probe even if advertised by legacy model
    // capabilities. v2 otherwise assumes image and JSON tool support by default.
    capabilities:{tools:false,input:['text'],output:['text'],...(variants.length?{reasoning:{supported:true}}:{})},
    limit:{context:legacy.limit.context,output:legacy.limit.output},
    ...(variants.length?{variants}:{}),
  };
}

export function buildOpenCodeV2ProbeConfig(legacy,{relayBaseURL}={}){
  const origin=loopback(relayBaseURL);
  if(!record(legacy) || !record(legacy.provider) || !Array.isArray(legacy.enabled_providers) ||
     !record(legacy.agent) || !legacy.enabled_providers.includes('paasta'))throw invalid('v2_config_not_generated');
  const ids = [...new Set(legacy.enabled_providers)];
  if(ids.some(id=>!Object.hasOwn(nativePackages,id)) || Object.keys(legacy.provider).some(id=>!ids.includes(id)))
    throw invalid('v2_provider_not_paasta');
  const providers=Object.fromEntries(ids.map(id=>{
    const old=legacy.provider[id];
    if(!record(old) || old.npm!==nativePackages[id][0] || !record(old.models) || !Object.keys(old.models).length)
      throw invalid('v2_provider_not_generated');
    return [id,{
      name:id==='paasta'?'Paasta':'Paasta Responses',
      package:nativePackages[id][1],env:[openCodeV2RelayTokenEnv],
      settings:{baseURL:origin,apiKey:'{env:'+openCodeV2RelayTokenEnv+'}',encoding:'none'},
      ...(id==='paasta-responses'?{body:{store:false}}:{}),
      models:Object.fromEntries(Object.entries(old.models).map(([name,value])=>[name,model(name,value,id)])),
    }];
  }));
  function enabledModel(ref){
    if(typeof ref !== 'string')return false;
    const i=ref.indexOf('/');
    return i>0&&Object.hasOwn(providers,ref.slice(0,i))&&Object.hasOwn(providers[ref.slice(0,i)].models,ref.slice(i+1));
  }
  if(!enabledModel(legacy.model) || !enabledModel(legacy.small_model))throw invalid('v2_model_not_enabled');
  const permissions=[deny('*'),deny('external_directory')];
  const agents={title:{model:legacy.small_model,permissions}};
  for(const id of simpleAgentIds){
    if(!Object.hasOwn(legacy.agent,id))continue;
    const agent=legacy.agent[id];
    if(!record(agent) || !plainText(agent.prompt,24000) || !agent.prompt.trim())throw invalid('v2_agent_instructions_invalid');
    agents[id]={system:agent.prompt,permissions,
      ...(agent.mode==='primary'?{mode:'primary'}:{}),...(agent.hidden===true?{hidden:true}:{}),
      ...(Number.isSafeInteger(agent.steps)&&agent.steps>0?{steps:agent.steps}:{}),
      ...(plainText(agent.description,1000)?{description:agent.description}:{})};
  }
  const config={
    providers,model:legacy.model,agents,permissions,
    policies:[
      deny('provider.use'),...ids.map(id=>({action:'provider.use',resource:id,effect:'allow'})),
      deny('tool.use'),deny('mcp.use'),deny('skill.use'),deny('plugin.use'),deny('integration.connect'),
    ],
    update:'disable',share:'disabled',snapshots:false,compaction:{auto:false},experimental:{todo:false},
  };
  return {
    config,
    // Surface missing enforcement rather than silently presenting probe settings as production parity.
    gaps:Object.freeze([
      'native-tool-permission-and-approval-parity-unverified',
      'provider-request-and-billing-relay-parity-unverified',
      'instruction-discovery-boundaries-unverified',
      'response-and-prompt-transport-parity-unverified',
      'mcp-bridges-disabled-pending-v2-validation',
      'v1-aura-plugin-requires-v2-port',
      'attachments-todos-skills-disabled-in-probe',
    ]),
  };
}
