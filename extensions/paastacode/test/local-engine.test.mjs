import test from "node:test";
import assert from "node:assert/strict";
import {localEngineVersion,desktopBrokerMismatch} from "../src/local-engine.mjs";
const win={platform:"win32",arch:"x64",env:{}};
const marked={paastaDesktopEngine:"2.6.6"};
test("packaged Windows defaults to its declared engine even with stale launch preference",()=>{
  assert.equal(localEngineVersion({...win,manifest:marked,env:{PAASTACODE_ENGINE:"legacy"}}),"2.6.6");
  assert.equal(localEngineVersion(win),"1.19.0");
  assert.equal(localEngineVersion({...win,env:{PAASTACODE_ENGINE:"v2"}}),"2.6.6");
});
test("unsupported manifests and platform combinations fail closed",()=>{
  for(const options of [{arch:"arm64"},{platform:"linux"},{manifest:{paastaDesktopEngine:"unknown"}},{hosted:true},{cloud:true}]){
    assert.throws(()=>localEngineVersion({...win,manifest:marked,...options}));
  }
  assert.equal(localEngineVersion({...win,hosted:true,env:{PAASTACODE_ENGINE:"v2"}}),"1.19.0");
});
test("new package upgrades old local broker but does not touch newer or hosted brokers from another install",()=>{
  const desired={root:"/new",rev:"r",engine:"2.6.6",aura:false,evolution:false,marked:true,normalize:x=>x,isNewer:(a,b)=>a>b,version:"2"};
  const old={runtimeRoot:"/old",engineVersion:"1.19.0",revision:"r",version:"1"};
  assert.equal(desktopBrokerMismatch(old,desired),true);
  assert.equal(desktopBrokerMismatch({...old,hosted:true},desired),false);
  assert.equal(desktopBrokerMismatch({...old,version:"3"},desired),false);
  assert.equal(desktopBrokerMismatch(old,{...desired,marked:false}),false);
  assert.equal(desktopBrokerMismatch({...old,runtimeRoot:"/new",engineVersion:"2.6.6"},desired),false);
});
