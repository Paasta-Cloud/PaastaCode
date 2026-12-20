import {openCodeV2Contract} from "./opencode-v2-contract.mjs";

export const legacyLocalEngine="1.19.0";

// A staged application manifest is shared by the desktop and its unpacked daemon.
// A marked desktop may only boot its pinned engine; never downgrade due to a
// missing binary or because the launching environment has a stale preference.
export function localEngineVersion({manifest={},hosted=false,cloud=false,env=process.env,platform=process.platform,arch=process.arch}={}){
  if(Object.hasOwn(manifest,"paastaDesktopEngine")){
    if(manifest.paastaDesktopEngine!==openCodeV2Contract.version||platform!==openCodeV2Contract.platform||arch!==openCodeV2Contract.architecture)
      throw new Error("This PaastaCode package has an incompatible OpenCode engine declaration.");
    if(hosted||cloud)throw new Error("This desktop package does not provide the legacy hosted broker.");
    return openCodeV2Contract.version;
  }
  return !hosted&&!cloud&&platform===openCodeV2Contract.platform&&arch===openCodeV2Contract.architecture&&env.PAASTACODE_ENGINE==="v2"
    ?openCodeV2Contract.version:legacyLocalEngine;
}

export function desktopBrokerMismatch(active,{root,rev,engine,aura,evolution,marked,normalize,isNewer,version}){
  if(!active?.runtimeRoot)return false;
  const sameRoot=normalize(active.runtimeRoot)===normalize(root);
  if(!sameRoot&&(!marked||active.hosted||active.version&&isNewer(active.version,version)))return false;
  return !sameRoot||(active.engineVersion||legacyLocalEngine)!==engine||active.revision!==rev||
    Boolean(active.auraCanary)!==aura||Boolean(active.evolutionCanary)!==evolution;
}
