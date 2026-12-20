import {modelOptions,paidCodingModel,prioritizeDomesticModels} from "../web/model-policy.js";
export {modelOptions,paidCodingModel,domesticModelIds,domesticModelPriority,codingModelLabel} from "../web/model-policy.js";
// Editorial order from https://opencode.ai/go, checked 2026-10-13; paid entries only.
// This is a preference list, never a model catalogue or a price source.
export const goModels = [
  "Kimi K3", "Kimi K2.7 Code", "Space Bunny", "MiniMax M3",
  "Claude Haiku 5.5", "GPT 6 Luna", "Qwen3.7 Plus", "GLM-5.3-Flash",
  "MiMo-V2.6-Flash", "DeepSeek V4.1 Flash", "Muse Spark 1.3",
];
const normalize = value => String(value || "").split("/").at(-1).replace(/:free$/, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const priorities = goModels.map(normalize);
function rank(model) {
  return priorities.findIndex(name => [model.id, model.name].some(value => normalize(value) === name));
}
// A reasoning flag is not an effort capability. Use the exact parameter advertised by Paasta.
const wireEfforts=["none","minimal","low","medium","high","xhigh","max"];
const standardChatEfforts=["low","medium","high"];
export function reasoningPolicy(model){
  if(!Array.isArray(model?.supported_parameters)||!model.supported_parameters.includes("reasoning_effort"))return {efforts:[],transport:null};
  const declared=model.reasoning_efforts,exact=Array.isArray(declared);
  const responses=exact&&Array.isArray(model.supported_endpoints)&&model.supported_endpoints.includes("responses");
  const candidates=exact?wireEfforts:standardChatEfforts;
  return {efforts:exact?candidates.filter(level=>declared.includes(level)):candidates.slice(),transport:responses?"responses":"chat"};
}
export function codingModels(models) {
  return prioritizeDomesticModels(models.filter(model => paidCodingModel(model))
    .map(model => {const reasoning=reasoningPolicy(model);return {...model,reasoningEfforts:reasoning.efforts,reasoningTransport:reasoning.transport,paastacodePreferred:rank(model)!==-1};})
    .sort((a, b) => (rank(a) === -1 ? priorities.length : rank(a)) - (rank(b) === -1 ? priorities.length : rank(b))));
}
export function workflowModels(models){
  return modelOptions(codingModels(models)).workflowModels;
}
