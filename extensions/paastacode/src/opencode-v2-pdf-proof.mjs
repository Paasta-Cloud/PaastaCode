// An opaque, expiring attestation for the exact typed PDF route. No production
// issuer is wired by default. Local engine compatibility is not provider proof.
const permissions=new WeakMap();
const action="responses.input_file:application/pdf";
const maxAgeMs=5*60*1000;
const model=/^[a-z0-9][a-z0-9:_.\/-]{0,199}$/i;
const identity=/^[a-z0-9_-]{8,160}$/i;
const unavailable=()=>Object.assign(new Error("v2_pdf_route_unverified"),{status:415,code:"v2_pdf_route_unverified"});
function scopeOf(scope){
 if(!scope||typeof scope!=="object"||scope.providerID!=="paasta-responses"||
   !["subscription","payg"].includes(scope.accountMode)||
   typeof scope.modelID!=="string"||!model.test(scope.modelID)||
   typeof scope.accountBinding!=="string"||!identity.test(scope.accountBinding)||
   typeof scope.catalogGeneration!=="string"||!identity.test(scope.catalogGeneration))throw unavailable();
 return Object.freeze({providerID:scope.providerID,modelID:scope.modelID,accountMode:scope.accountMode,
   accountBinding:scope.accountBinding,catalogGeneration:scope.catalogGeneration});
}
const equals=(a,b)=>Object.keys(a).every(k=>a[k]===b[k]);

export function createOpenCodeV2PdfProofGate({validateReceipt,environment="provider",clock=Date.now}={}){
 if(typeof validateReceipt!=="function"||typeof clock!=="function"||
   !["provider","isolated-fixture"].includes(environment))throw new TypeError("PDF proof gate requires a broker-owned receipt verifier");
 return Object.freeze({
   async prove(choice,receipt){
     const bound=scopeOf(choice);
     // The injected verifier is an internal authority, never a request body or
     // a callback sourced from a project. It must verify the official Paasta
     // endpoint and exact active subscription/wallet key without exposing it.
     const checked=await validateReceipt({receipt,scope:bound,mode:environment,attachment:action});
     const now=clock();
     if(!checked||checked.environment!==environment||!checked.scope||!equals(bound,checked.scope)||
       checked.path!=="/responses"||checked.attachment!==action||checked.httpStatus!==200||
       checked.streamCompleted!==true||checked.syntheticPdfOnly!==true||
       checked.outputProvesPdfRead!==true||!Number.isSafeInteger(checked.checkedAt)||
       !Number.isSafeInteger(now)||checked.checkedAt>now||now-checked.checkedAt>=maxAgeMs)throw unavailable();
     const permit=Object.freeze(Object.create(null));
     permissions.set(permit,{bound,checkedAt:checked.checkedAt,environment,clock});
     return permit;
   },
 });
}
export function hasOpenCodeV2PdfRouteProof(permit,choice,{isolatedFixture=false}={}){
 const item=permissions.get(permit);
 if(!item||item.environment!==(isolatedFixture?"isolated-fixture":"provider"))return false;
 try{
   const now=item.clock();
   return Number.isSafeInteger(now)&&now>=item.checkedAt&&now-item.checkedAt<maxAgeMs&&equals(item.bound,scopeOf(choice));
 }catch{return false;}
}

