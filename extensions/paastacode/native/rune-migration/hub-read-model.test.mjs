import test from "node:test";
import assert from "node:assert/strict";
import hub from "./hub-read-model.cjs";
const {createHubReadModel}=hub;

test("offline default has no fixtures, capability claims or transport state",()=>{
 const app=createHubReadModel();
 for(const x of [app.studio(),app.teams()]){
   assert.equal(x.state,"offline");
   assert.equal(x.version,1);
   assert.deepEqual(x.rows,[]);
   assert.deepEqual(x.capabilities,{generate:false,quote:false,startTeam:false,approve:false,retry:false,account:false});
 }
});

test("staged fixtures remain synthetic and separated by surface and filter",()=>{
 const app=createHubReadModel({mode:"staged"});
 assert.deepEqual(app.studio().rows.map(x=>x.kind),["image","video"]);
 assert.deepEqual(app.studio({kind:"video"}).rows.map(x=>x.id),["fixture-video"]);
 assert.deepEqual(app.teams({phase:"review"}).rows.map(x=>x.id),["fixture-review"]);
 assert.equal(app.teams().rows[0].members[0].role,"lead");
 assert(app.teams().rows.every(x=>x.labelKey.startsWith("paasta.hub.teams.fixture.")));
 assert.equal(app.teams().state,"fixture");
});

test("reject mode escalation and unknown filter values, ignore excess account-like input",()=>{
 assert.throws(()=>createHubReadModel({mode:"live"}),RangeError);
 const a=createHubReadModel({mode:"staged",token:"private-not-projected"});
 assert.throws(()=>a.studio({kind:"https://example.test/"}),RangeError);
 assert.throws(()=>a.teams({phase:"ownerId"}),RangeError);
 const v=a.teams({phase:"all",secret:"private-not-projected"});
 assert(!JSON.stringify(v).includes("private-not-projected"));
 assert(!JSON.stringify(v).includes("http"));
});

test("payload is deterministic JSON with nested immutable records",()=>{
 const a=createHubReadModel({mode:"staged"}), view=a.teams();
 assert.deepEqual(JSON.parse(JSON.stringify(view)),a.teams());
 assert.throws(()=>view.rows[0].members.push({}),TypeError);
 assert.throws(()=>{view.rows[0].members[0].role="other";},TypeError);
 assert.throws(()=>{view.capabilities.startTeam=true;},TypeError);
});
