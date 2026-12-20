import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {readFile,mkdtemp,writeFile,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {adaptPaastaNativeSubscriptionOffer,transformPaastaNativeSubscriptionOffer} from "./apply-paasta-native-subscription-offer.mjs";
const stage=process.env.PAASTA_SUBSCRIPTION_OFFER_FIXTURE,rustfmt=process.env.PAASTA_NATIVE_PAGES_RUSTFMT,rustc=process.env.PAASTA_NATIVE_PAGES_RUSTC;
const fixtures=async()=>Object.fromEntries(await Promise.all(Object.entries({worker:"paasta_panel_stdio.rs",control:"paasta_panel.rs",regions:"shell/view/regions.rs"}).map(async([k,p])=>[k,await readFile(join(stage,"packages","desktop","apps","desktop","src",p),"utf8")])));
test("untrusted path and drifted source refuse before writing",async()=>{
 await assert.rejects(adaptPaastaNativeSubscriptionOffer("relative"),/Absolute branded checkout/);
 assert.throws(()=>transformPaastaNativeSubscriptionOffer({worker:"drift"}),/anchor mismatch/);
});
test("exact native stage preserves a separate read-only status action and never auto enables",{skip:!stage},async()=>{
 const before=await fixtures(),out=transformPaastaNativeSubscriptionOffer(before);
 assert.equal((await adaptPaastaNativeSubscriptionOffer(stage)).applied,false);
 assert.deepEqual(await fixtures(),before);
 assert.match(out.worker,/subscriptionOffer/);
 assert.match(out.worker,/sameAccountVerified/);
 assert.match(out.worker,/eligible/);
 assert.match(out.worker,/Action::Poll \| Action::ActivationStatus/);
 assert.match(out.control,/phase == 4 && !attempted &&/);
 assert.match(out.control,/p\.enable_attempted = true/);
 assert.match(out.control,/send\(p, Action::ActivationStatus, Instant::now\(\)\)/);
 assert.equal(out.control.match(/send\(p, Action::EnableSubscription/g)?.length,1);
 assert.match(out.control,/p\.enable_ack_awaited && p\.reply_by[\s\S]*p\.phase = 7/);
 assert.match(out.control,/if !p\.pipe\.ready\(\) \|\| p\.reply_by\.is_some\(\) \|\| p\.login_by\.is_some\(\) \|\| p\.enable_ack_awaited/);
 assert.match(out.regions,/\.on_press\(crate::paasta_panel::enable_existing_subscription\)/);
 assert.match(out.regions,/Check subscription status/);
 assert.doesNotMatch(out.control,/Wallet|https?:|\.fetch/);
 if(rustfmt)for(const [k,code] of Object.entries(out)){
  const r=spawnSync(rustfmt,["--edition","2024","--emit","stdout","--config","skip_children=true"],{input:code,encoding:"utf8",maxBuffer:1048576});
  assert.equal(r.status,0,k+": "+(r.error||r.stderr||""));
 }
});
test("standalone Rust timing gates: phase alone, stale and oversize proof, unknown handoff cannot retry",{skip:!stage||!rustc},async()=>{
 const raw=transformPaastaNativeSubscriptionOffer(await fixtures()).control;
 const fns=raw.slice(raw.indexOf("const OFFER_MAX_MS"),raw.indexOf("pub(crate) fn controls"));
 const dir=await mkdtemp(join(tmpdir(),"paasta-offer-pure-"));
 const file=join(dir,"gate.rs"),exe=join(dir,process.platform==="win32"?"gate.exe":"gate");
 const fixture=`use std::time::{Duration,Instant};\n${fns}
 #[test] fn checks(){
   let now=Instant::now();
   for proof in [None, Some(99), Some(100), Some(45101)] {
      assert_eq!(fresh_offer_duration(proof,100),None);
   }
   assert_eq!(fresh_offer_duration(Some(45100),100),Some(Duration::from_secs(45)));
   assert!(!activation_button_allowed(4,false,None,now));
   assert!(!activation_button_allowed(4,false,Some(now),now));
   assert!(!activation_button_allowed(8,false,now.checked_add(Duration::from_secs(1)),now));
   assert!(!activation_button_allowed(4,true,now.checked_add(Duration::from_secs(1)),now));
   assert!(activation_button_allowed(4,false,now.checked_add(Duration::from_secs(1)),now));
 }`;
 try {
  await writeFile(file, fixture, {flag:"wx"});
  const built=spawnSync(rustc,["--edition=2024","--test",file,"-o",exe],{encoding:"utf8"});
  assert.equal(built.status,0,built.error||built.stderr);
  const proof=spawnSync(exe,[],{encoding:"utf8"});
  assert.equal(proof.status,0,proof.error||proof.stderr);
  assert.match(proof.stdout,/1 passed/);
 } finally {
  // Created by this test, only known contained filenames.
  await rm(exe,{force:true}); await rm(file,{force:true});
 }
});
