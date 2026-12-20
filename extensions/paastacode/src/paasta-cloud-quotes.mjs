// Only the official PaastaCloud domain-search quote. No order or registration path.
// See https://paasta.cloud/docs/api/openapi.json and the bundled Paasta CLI domainQuote contract.
export const paastaCloudDomainQuoteTool=Object.freeze({
  name:"paasta.quote_domain",
  title:"PaastaCloud domain registration quote",
  description:"Read the official PaastaCloud registration price and availability for one ASCII domain. Optional duration 1–10 years (default 1). Quote only: never registers, orders, renews or bills.",
  inputSchema:{type:"object",properties:{
    domain:{type:"string",minLength:4,maxLength:253,description:"Exact ASCII fully qualified domain name, e.g. example.com; no protocol, path or trailing dot."},
    years:{type:"integer",minimum:1,maximum:10,default:1}
  },required:["domain"],additionalProperties:false},
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}
});
const own=(o,k)=>Object.hasOwn(o,k);
const plain=value=>value!==null&&typeof value==="object"&&!Array.isArray(value)&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
const label=/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const suffix=/^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/;
function validDomain(value){
  if(typeof value!=="string"||value.length<4||value.length>253||!/^[a-zA-Z0-9.-]+$/.test(value))return null;
  const domain=value.toLowerCase(),parts=domain.split(".");
  return parts.length>=2&&parts.every(part=>label.test(part))&&suffix.test(parts.at(-1))?domain:null;
}
export async function quoteDomain(request,args){
  if(typeof request!=="function"||!plain(args)||!own(args,"domain")||Object.keys(args).some(key=>key!=="domain"&&key!=="years"))
    throw Error("Provide only the domain and optional registration years.");
  const domain=validDomain(args.domain),years=own(args,"years")?args.years:1;
  if(!domain||!Number.isSafeInteger(years)||years<1||years>10)
    throw Error("Enter an ASCII domain and a registration term of 1–10 whole years.");
  const operation="register",query=new URLSearchParams({domain,operation,years:String(years)});
  let payload;
  try{payload=await request("/api/domain-registration/search?"+query,{method:"GET"});}
  catch{throw Error("PaastaCloud could not provide an official domain quote.");}
  if(!plain(payload)||!["domain","operation","years","priceToman","available"].every(key=>own(payload,key))||
    validDomain(payload.domain)!==domain||payload.operation!==operation||payload.years!==years||
    typeof payload.available!=="boolean"||!Number.isSafeInteger(payload.priceToman)||payload.priceToman<=0||
    plain(payload.prices)&&own(payload.prices,String(years))&&payload.prices[String(years)]!==payload.priceToman)
    throw Error("PaastaCloud did not return a matching official price and availability for this registration term.");
  return {domain,operation,years,priceToman:payload.priceToman,available:payload.available};
}
