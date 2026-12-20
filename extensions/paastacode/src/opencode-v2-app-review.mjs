// Staged app-facing adapter. Not mounted in the production broker.
import {randomBytes} from "node:crypto";
import {createOpenCodeV2PermissionBridge} from "./opencode-v2-authorization.mjs";
import {createOpenCodeV2McpAdapter} from "./opencode-v2-mcp-adapter.mjs";

const problem=(status,code)=>Object.assign(new Error(code),{status,code});
const sessionID=/^ses_[A-Za-z0-9]{1,120}$/;
const reviewID=/^[A-Za-z0-9_-]{32}$/;
const permissionID=/^per_[A-Za-z0-9_-]{1,128}$/;
const exactAction=/^[a-z][a-z0-9_.-]{1,80}$/;
const safeResource=/^[A-Za-z0-9][A-Za-z0-9._/-]{0,255}$/;
const shape=row=>JSON.stringify([row.sessionID,row.id,row.action,row.resources]);

export function createOpenCodeV2AppReview({transport,configuredMcp,activeScope,ownsSession,reviewable,clock=Date.now}={}){
  if([activeScope,ownsSession,clock].some(fn=>typeof fn!=="function")||!Array.isArray(reviewable)||reviewable.length>64||
    reviewable.some(row=>!exactAction.test(row?.action||"")||!Array.isArray(row.resources)||!row.resources.length||
       row.resources.length>16||row.resources.some(x=>typeof x!=="string"||!safeResource.test(x)||x.split("/").some(part=>!part||part==="."||part===".."))))
    throw new TypeError("The isolated approval app needs an exact action/resource policy.");
  const mcp=createOpenCodeV2McpAdapter(transport,configuredMcp);
  const allow=new Set(reviewable.map(row=>JSON.stringify([row.action,row.resources])));
  const eligible=row=>allow.has(JSON.stringify([row.action,row.resources]));
  const scope=()=>{const v=activeScope();return typeof v==="string"&&v.length&&v.length<=256?v:null;};
  const changing=()=>problem(409,"v2_review_scope_changed");
  const unavailable=()=>problem(404,"v2_review_not_found");
  const check=(marker)=>{if(!marker||scope()!==marker)throw changing();};
  const guards=new Map(),inFlight=new Set();
  const prune=marker=>{for(const [key,value] of guards)if(value.scope!==marker||value.expires<=clock())guards.delete(key);};
  const bridge=(marker,consumeConsent)=>createOpenCodeV2PermissionBridge({
    request:(path,opts)=>{check(marker);return transport.request(path,opts);},
    ownsSession:async id=>scope()===marker&&await ownsSession(id)===true&&scope()===marker,
    consumeConsent,
  });
  return Object.freeze({async call(path,{method="GET",body}={}){
    const marker=scope();check(marker);prune(marker);
    if(method==="GET"&&path==="/mcp"&&body===undefined){
      const statuses=await mcp.status();check(marker);return statuses;
    }
    const match=typeof path==="string"&&/^\/permissions\?session=(ses_[A-Za-z0-9]{1,120})$/.exec(path);
    if(method==="GET"&&match&&body===undefined){
      const rows=await bridge(marker,()=>false).list(match[1]);
      check(marker);
      const visible=rows.filter(row=>eligible(row)&&!inFlight.has(row.sessionID+":"+row.id));
      if(visible.length>32||new Set(visible.map(row=>row.id)).size!==visible.length)throw problem(502,"v2_ambiguous_permissions");
      return visible.map(row=>{
        const key=row.sessionID+":"+row.id;
        let guard=guards.get(key);
        if(!guard||guard.shape!==shape(row)){
          if(guards.size>=128&&!guard)guards.delete(guards.keys().next().value);
          guard={scope:marker,shape:shape(row),token:randomBytes(24).toString("base64url"),expires:clock()+120_000};
          guards.set(key,guard);
        }
        // Same legacy card fields, no native metadata or descriptions.
        return {id:row.id,sessionID:row.sessionID,permission:row.action,patterns:[...row.resources],reviewVersion:guard.token};
      });
    }
    if(method!=="POST"||path!=="/permission"||!body||typeof body!=="object"||Array.isArray(body)||
       Object.keys(body).sort().join(",")!=="id,reply,reviewVersion,sessionID"||
       !sessionID.test(body.sessionID||"")||!permissionID.test(body.id||"")||
       !reviewID.test(body.reviewVersion||"")||!["once","reject"].includes(body.reply))
      throw problem(400,"v2_invalid_app_review_route");
    const key=body.sessionID+":"+body.id,accepted=guards.get(key);
    if(!accepted||accepted.token!==body.reviewVersion)throw unavailable();
    if(inFlight.has(key))throw problem(409,"v2_review_in_flight");
    inFlight.add(key);
    const handler=bridge(marker,({consent,request})=>{
      const current=guards.get(key);
      if(current!==accepted||current.expires<=clock()||scope()!==marker||current.token!==consent||!eligible(request)||current.shape!==shape(request))return false;
      guards.delete(key);return true; // Consume before forwarding. No retry on uncertain acknowledgements.
    });
    try{return await handler.reply(body.sessionID,body.id,{decision:body.reply,consent:body.reviewVersion});}
    finally{inFlight.delete(key);}
  }});
}
