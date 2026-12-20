const origin="https://console.paasta.cloud";
const acceptedInput=new Set(["text","file","image","audio","video"]);
const modelPattern=/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,159}$/;
const funding="subscription";

const result=(status,models=[])=>({status,funding,models,runeConnected:false,dispatchEnabled:false,walletFallback:false});

// Eligibility is control-plane only. The licensed engine may only dispatch through
// its existing one-turn lease, never through an account credential handed to Rune.
export async function inspectRuneProviderReadiness({account,previous,current}={}){
 if(typeof current!=="function"||current()!==true)return result("stale-context");
 if(account?.origin!==origin||typeof account.context!=="function")return result("unsupported-origin");
 const {token,aiKey}=account.credentials||{};
 if(typeof token!=="string"||!token||typeof aiKey!=="string"||!aiKey||
    typeof previous?.account?.id!=="string"||!previous.account.id||
    typeof previous.account.tenantId!=="string"||!previous.account.tenantId)return result("sign-in-required");
 const {id,tenantId}=previous.account;
 if(previous.coding?.mode!==funding||previous.coding.active!==true)return result("subscription-required");
 const still=()=>current()===true&&account.origin===origin&&account.credentials?.token===token&&account.credentials?.aiKey===aiKey;
 let next;
 try{next=await account.context();}catch{return result(still()?"context-unavailable":"stale-context");}
 if(!still()||next?.account?.id!==id||next?.account?.tenantId!==tenantId)return result("stale-context");
 if(next.coding?.mode!==funding||next.coding.active!==true)return result("subscription-required");
 if(next.subscriptionModalitiesStatus!=="verified"||!Array.isArray(next.models)||next.models.length>10000)
   return result("catalogue-unverified");
 const ambiguous=new Set(),mapped=new Map();
 for(const entry of next.models){
  const id=entry?.id;
  if(typeof id!=="string"||!modelPattern.test(id))continue;
  if(mapped.has(id)){ambiguous.add(id);continue;}
  mapped.set(id,null);
  if(entry.input_modalities_source!=="paasta-subscription"||!Array.isArray(entry.input_modalities)||entry.input_modalities.length>5||
    !entry.input_modalities.includes("text")||entry.input_modalities.some(m=>!acceptedInput.has(m)))continue;
  mapped.set(id,{id,inputModalities:[...new Set(entry.input_modalities)]});
 }
 const models=[...mapped.values()].filter(m=>m&&!ambiguous.has(m.id)).sort((a,b)=>a.id.localeCompare(b.id));
 return models.length?result("subscription-ready",models.slice(0,200)):result("catalogue-unverified");
}


// Stock Rune consumes these exact read-only model/provider envelopes. "enabled"
// is catalogue visibility, not admission, transport or an inference promise.
export function runeProviderPickerEnvelope(path,snapshot){
 if(path!=="/api/model"&&path!=="/api/provider")throw new TypeError("Unsupported Rune provider index");
 if(snapshot?.status!=="subscription-ready"||snapshot.funding!==funding||snapshot.walletFallback!==false||
   snapshot.dispatchEnabled!==false||!Array.isArray(snapshot.models))return {data:[]};
 const seen=new Set(),data=[];
 for(const raw of snapshot.models.slice(0,200)){
  const id=raw?.id;
  if(typeof id!=="string"||!modelPattern.test(id)||seen.has(id)||!Array.isArray(raw.inputModalities)||!raw.inputModalities.includes("text"))continue;
  seen.add(id);
  // No token rates, context limits, effort variants or attachment/tool support
  // are guessed here. This slice does not enable any model dispatch path.
  data.push({id,modelID:id,name:id,providerID:"paasta",enabled:true,variants:[],
   capabilities:{tools:false,input:["text"],output:["text"]}});
 }
 if(path==="/api/model")return {data};
 return {data:data.length?[{id:"paasta",name:"Paasta Cloud"}]:[]};
}

