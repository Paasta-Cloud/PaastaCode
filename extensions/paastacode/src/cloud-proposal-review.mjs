import {randomUUID,createHash} from "node:crypto";

const actions=Object.freeze({
  "cloud.deploy":{target:/^[a-z0-9][a-z0-9-]{0,62}$/,provider:"paasta",manual:false},
  "github.publish":{target:/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9._-]{1,100}$/i,provider:"github",manual:true},
  "compose.deploy":{target:/^[a-z0-9][a-z0-9-]{0,62}$/,provider:"paasta",manual:false},
  "database.provision":{target:/^[a-z0-9][a-z0-9-]{0,62}$/,provider:"paasta",manual:true},
  "domain.register":{target:/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,provider:"paasta",manual:true}
});
const token=/^[A-Za-z0-9_-]{1,120}$/;
const blank=(v,keys)=>v!==null&&typeof v==="object"&&!Array.isArray(v)
  &&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null)
  &&Object.keys(v).every(key=>keys.includes(key));
const validScope=v=>blank(v,["account","tenant","workspace"])&&["account","tenant","workspace"].every(k=>Object.hasOwn(v,k)&&token.test(v[k])&&typeof v[k]==="string");
const sameScope=(a,b)=>a.account===b.account&&a.tenant===b.tenant&&a.workspace===b.workspace;
const hash=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const ttl=5*60_000, maxQuotes=64;
function costFor(action,target,scope,raw,now,provider){
  if(!blank(raw,["provider","action","target","scope","checkedAt","priceToman","basis"])||
     raw.provider!==provider||raw.action!==action||raw.target!==target||!validScope(raw.scope)||!sameScope(raw.scope,scope)||
     !Number.isSafeInteger(raw.checkedAt)||raw.checkedAt>now||raw.checkedAt+ttl<=now||
     !Number.isSafeInteger(raw.priceToman)||raw.priceToman<0||!["monthly","hourly","one-time"].includes(raw.basis))return null;
  return {priceToman:raw.priceToman,basis:raw.basis,checkedAt:raw.checkedAt};
}

// Boundary contract: this store never calls providers and never returns executable
// arguments. Only the trusted review UI/service may call confirm or consume.
// The model may suggest action+target; server binds owner scope and official cost.
export class CloudProposalReview{
  #entries=new Map();
  #now;
  constructor({now=Date.now}={}){this.#now=now;}
  #sweep(now){for(const [id,row] of this.#entries)if(row.expiresAt<=now)this.#entries.delete(id);}
  propose(input,{scope,verifiedCost}={}){
    const now=this.#now();this.#sweep(now);
    const action=input?.action,target=input?.target,rule=Object.hasOwn(actions,action)?actions[action]:null;
    if(!blank(input,["action","target"])||!validScope(scope)||!rule||typeof target!=="string"||target.length>253||
       !rule.target.test(target)||/[\s\x00-\x1f]/u.test(target)||target.split("/").some(part=>part==="."||part===".."))
      throw Error("Invalid proposal action, target or account scope.");
    const cost=costFor(action,target,scope,verifiedCost,now,rule.provider),id=randomUUID();
    const status=!cost?"blocked-cost":rule.manual||cost.priceToman>0?"manual-review":"review";
    const expiresAt=Math.min(now+ttl,cost?cost.checkedAt+ttl:now+ttl);
    const digest=hash([id,action,target,scope.account,scope.tenant,scope.workspace,cost,expiresAt]);
    const row={id,action,target,status,digest,cost,expiresAt,scope:{...scope}};
    if(this.#entries.size>=maxQuotes)throw Error("Too many pending proposals.");
    this.#entries.set(id,row);
    const {scope:_scope,...card}=row;
    return structuredClone(card);
  }
  confirm({id,digest,decision},scope){
    const now=this.#now();this.#sweep(now);
    const row=this.#entries.get(id);
    if(!validScope(scope)||!row||!sameScope(row.scope,scope)||row.digest!==digest||row.status!=="review"||decision!=="approve")
      throw Error("Proposal cannot be approved here.");
    row.status="approved";
    return this.audit(id,scope);
  }
  consume({id,digest},scope){
    const now=this.#now();this.#sweep(now);
    const row=this.#entries.get(id);
    if(!validScope(scope)||!row||!sameScope(row.scope,scope)||row.digest!==digest||row.status!=="approved")
      throw Error("Proposal is unavailable or not approved.");
    row.status="consumed";
    return this.audit(id,scope);
  }
  audit(id,scope){
    const row=this.#entries.get(id);
    if(!validScope(scope)||!row||row.expiresAt<=this.#now()||!sameScope(row.scope,scope))return null;
    return {id:row.id,action:row.action,status:row.status,expiresAt:row.expiresAt,hasVerifiedCost:!!row.cost};
  }
}
