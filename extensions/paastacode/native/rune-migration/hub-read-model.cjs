"use strict";
// Rune can use this JSON-shaped projection without importing Electron/browser services.
const studioFixtures=Object.freeze([
  Object.freeze({id:"fixture-image",labelKey:"paasta.hub.studio.fixture.image",kind:"image",status:"draft"}),
  Object.freeze({id:"fixture-video",labelKey:"paasta.hub.studio.fixture.video",kind:"video",status:"review"})
]);
const member=(role,phase)=>Object.freeze({role,phase});
const run=(id,phase,members)=>Object.freeze({id:"fixture-"+id,labelKey:"paasta.hub.teams.fixture."+id,phase,
  members:Object.freeze(members)});
const teamFixtures=Object.freeze([
  run("planning","active",[member("lead","active"),member("planner","active"),member("writer","queued")]),
  run("review","review",[member("lead","review"),member("writer","complete"),member("reviewer","review")]),
  run("complete","complete",[member("lead","complete"),member("reviewer","complete")])
]);
const scopes=Object.freeze({offline:"offline",staged:"staged"});
const none=Object.freeze({
  generate:false, quote:false, startTeam:false, approve:false, retry:false, account:false
});
const choose=(value,allowed)=>{
  if(value===undefined)return "all";
  if(allowed.includes(value))return value;
  throw new RangeError("Invalid Hub view filter");
};
function createHubReadModel({mode="offline"}={}){
  if(mode!==scopes.offline&&mode!==scopes.staged)throw new RangeError("Invalid Hub read-model mode");
  const staged=mode===scopes.staged;
  const envelope=(surface,filter,source)=>Object.freeze({
    version:1,surface,mode,capabilities:none,filter,
    state:staged?"fixture":"offline",
    rows:Object.freeze(staged?source.filter(row=>filter==="all"||row.kind===filter||row.phase===filter):[])
  });
  return Object.freeze({
    studio({kind}={}){return envelope("studio",choose(kind,["all","image","video"]),studioFixtures);},
    teams({phase}={}){return envelope("teams",choose(phase,["all","active","review","complete"]),teamFixtures);}
  });
}
module.exports={createHubReadModel};
