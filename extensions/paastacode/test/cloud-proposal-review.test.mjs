import test from "node:test";
import assert from "node:assert/strict";
import {CloudProposalReview} from "../src/cloud-proposal-review.mjs";
const scope={account:"alice",tenant:"tenant",workspace:"workspace"};
const action="cloud.deploy",target="repeat-safe-fixture";
const quoted=(ms,overrides={})=>({provider:"paasta",action,target,scope,checkedAt:ms,priceToman:0,basis:"monthly",...overrides});
test("owned proposal expires, approves once and consumes once without returning execution arguments",()=>{
 let ms=1000;const reviews=new CloudProposalReview({now:()=>ms});
 const card=reviews.propose({action,target},{scope,verifiedCost:quoted(ms)});
 assert.equal(card.status,"review");
 const approve={id:card.id,digest:card.digest,decision:"approve"};
 assert.throws(()=>reviews.confirm(approve,{...scope,workspace:"other"}));
 assert.throws(()=>reviews.confirm({...approve,digest:"changed"},scope));
 assert.equal(reviews.confirm(approve,scope).status,"approved");
 assert.throws(()=>reviews.confirm(approve,scope));
 const audit=reviews.consume(approve,scope);assert.equal(audit.status,"consumed");
 assert(!Object.hasOwn(audit,"target")&&!Object.hasOwn(audit,"scope"));
 assert.throws(()=>reviews.consume(approve,scope));
 const late=reviews.propose({action,target},{scope,verifiedCost:quoted(ms)});
 ms+=300000;assert.throws(()=>reviews.confirm({...approve,id:late.id,digest:late.digest},scope));
});
test("unknown/mismatched costs fail closed; charges and finance/security actions are manual",()=>{
 const now=1000,reviews=new CloudProposalReview({now:()=>now});
 assert.equal(reviews.propose({action,target},{scope}).status,"blocked-cost");
 assert.equal(reviews.propose({action,target},{scope,verifiedCost:quoted(now,{target:"other"})}).status,"blocked-cost");
 assert.equal(reviews.propose({action,target},{scope,verifiedCost:quoted(now,{priceToman:100})}).status,"manual-review");
 for(const [name,resource,provider] of [["github.publish","org/project","github"],["database.provision","data","paasta"],["domain.register","example.com","paasta"]]){
   const card=reviews.propose({action:name,target:resource},{scope,verifiedCost:quoted(now,{action:name,target:resource,provider})});
   assert.equal(card.status,"manual-review");
   assert.throws(()=>reviews.confirm({id:card.id,digest:card.digest,decision:"approve"},scope));
 }
 assert.throws(()=>reviews.propose({action,target,token:"fixture"},{scope}));
 assert.throws(()=>reviews.propose({action:"remote.shell",target},{scope}));
});
