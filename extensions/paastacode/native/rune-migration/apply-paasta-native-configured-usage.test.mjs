import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {adaptPaastaNativeConfiguredUsage,transformPaastaNativeConfiguredUsage} from "./apply-paasta-native-configured-usage.mjs";
const stage=process.env.PAASTA_CONFIGURED_USAGE_FIXTURE,rustfmt=process.env.PAASTA_NATIVE_PAGES_RUSTFMT;
test("untrusted path and drifted source refuse before writing",async()=>{
 await assert.rejects(adaptPaastaNativeConfiguredUsage("relative"),/Absolute branded checkout/);
 assert.throws(()=>transformPaastaNativeConfiguredUsage({control:"drift"}),/anchor mismatch/);
});
test("exact native stage schedules usage from each positive scoped configured reply without a profile dependency or activation retry",{skip:!stage},async()=>{
 const root=join(stage,"packages","desktop","apps","desktop","src");
 const files={control:"paasta_panel.rs",regions:"shell/view/regions.rs",settings:"dialogs/settings/mod.rs"};
 const read=async()=>Object.fromEntries(await Promise.all(Object.entries(files).map(async([k,p])=>[k,await readFile(join(root,p),"utf8")])));
 const before=await read(),out=transformPaastaNativeConfiguredUsage(before);
 assert.equal((await adaptPaastaNativeConfiguredUsage(stage)).applied,false);
 assert.deepEqual(await read(),before);
 const control=out.control;
 assert.equal(control.match(/configured_usage_once\(p, now\)/g)?.length,2);
 assert.match(control,/fn configured_usage_once[^}]+p\.phase = SUBSCRIPTION_CONNECTED;\s+send\(p, Action::RefreshUsage, now\);/);
 assert.match(control,/Action::ActivationStatus => \{[^]*?"subscription-configured" => \{ configured_usage_once\(p, now\); \}/);
 const ack=control.slice(control.indexOf("Action::EnableSubscription => {"),control.indexOf("Action::Cancel => {}"));
 assert.match(ack,/p\.enable_attempted && p\.enable_ack_awaited/);
 assert.match(ack,/"subscription-configured" if handed_off => \{ configured_usage_once\(p, now\); \}/);
 assert.match(ack,/_ => \{ p\.phase = 7; \}/);
 assert.doesNotMatch(ack,/RefreshAccount|snapshot|name|balance/);
 assert.equal(control.match(/send\(p, Action::EnableSubscription/g)?.length,1);
 assert.match(out.regions,/PaastaPage::Usage, 9, false/);
 assert.match(out.settings,/2 \| 4 \| 5 \| 9 => Verified/);
 if(rustfmt)for(const [k,code] of Object.entries(out)){
  const r=spawnSync(rustfmt,["--edition","2024","--emit","stdout","--config","skip_children=true"],{input:code,encoding:"utf8",maxBuffer:1048576});
  assert.equal(r.status,0,k+": "+(r.error||r.stderr||""));
 }
});
