import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {inspectPaastaGestureProbe} from "./apply-paasta-native-gesture-probe.mjs";
import {createPaastaGestureFixtureReceiver} from "./paasta-native-gesture-fixture-receiver.mjs";
const stage=process.env.PAASTA_NATIVE_GESTURE_STAGE;
const fmt=process.env.PAASTA_NATIVE_GESTURE_FMT;
const nonce="J".repeat(43), text="سلام\nWindows offline fixture";
const fields={sessionID:"ses_OfflineFixture",messageID:"msg_native_fixture",modelID:"z-ai/glm-5.3-flash",
 textDigest:createHash("sha256").update(text,"utf8").digest("hex")};
const frame=(body=fields,key=nonce)=>Buffer.from("PAASTA-RUNE-COMPOSER-FIXTURE/1 "+JSON.stringify({...body,nonce:key})+"\n");

test("exact scratch fixture evidence is bounded and one-shot; malformed keys, real-looking text and extra fields cannot pass",()=>{
 assert.throws(()=>createPaastaGestureFixtureReceiver({nonce}),/Dedicated synthetic/);
 const one=()=>createPaastaGestureFixtureReceiver({nonce,approved:true});
 const ok=one();const good=ok.accept(frame());assert.deepEqual(good,
  {classification:"synthetic-native-button-evidence",productionDispatch:false,...fields});
 assert.equal(ok.accept(frame()),null);
 for(const wrong of [
  frame(fields,"B".repeat(43)),
  frame({...fields,modelID:"a-real-other-model"}),
  frame({...fields,textDigest:createHash("sha256").update("arbitrary draft content").digest("hex")}),
  frame({...fields,realText:"this must never appear"}),
  Buffer.from("PAASTA-RUNE-COMPOSER-FIXTURE/1 "+". ".repeat(200)+"\n"),
 ]) assert.equal(one().accept(wrong),null);
});
test("exact installed-source dry run: fixture wiring exists only in real click and keyboard/outbox path has no probe", {skip:!stage},async()=>{
 const p=await inspectPaastaGestureProbe(stage);
 const {source,old,probe}=p;
 assert.equal(p.result.production,false);
 assert.equal(p.result.applied,false);
 await assert.rejects(inspectPaastaGestureProbe(stage,{apply:true}),/Scratch-only/);
 assert.match(source.cargo,/paasta-native-composer-fixture = \["paasta-native-brand", "stories"\]/);
 assert.match(source.lib,/if !paasta_gesture_probe::allowed_launch\(\) \{ return; \}/);
 assert.match(source.host,/fn composer_handle_direct_press_probe[^\n]+false/);
 const callback=source.view.split(".on_submit(")[1].split("prompt_pad_frame")[0];
 assert.equal(callback,old.view.split(".on_submit(")[1].split("prompt_pad_frame")[0]);
 assert(!callback.includes("composer_handle_direct_press_probe"));
 assert.match(source.view,/b\.on_press[\s\S]{1,250}composer_handle_direct_press_probe/);
 assert.match(source.inbox,/if cfg!\(feature = "paasta-native-composer-fixture"\) \{ return; \}/);
 assert.doesNotMatch(source.inbox,/direct_click|composer_handle_direct_press_probe/);
 assert.match(probe,/s\.composer\.text != TEXT/);
 assert.match(probe,/Source::Fixture/);
 assert.match(probe,/scoped_profile\(\)/);
 for(const flag of ["--no-local-server","--no-plugins","paasta-native-composer-consent"]) assert(probe.includes(flag));
 assert.doesNotMatch(probe,/\.send\(|fetch\(|https?:|EnableSubscription|submit_mode/);
});
test("patched native callback and Rust probes parse with pinned rustfmt without a GUI build",{skip:!stage||!fmt},async()=>{
 const p=await inspectPaastaGestureProbe(stage);
 for(const [key,value] of Object.entries({...p.source,probe:p.probe,consent:p.consent})){
  if(key==="cargo")continue;
  const r=spawnSync(fmt,["--edition","2024","--emit","stdout","--config","skip_children=true"],{input:value,encoding:"utf8",maxBuffer:2**21});
  assert.equal(r.status,0,key+": "+(r.error||r.stderr||""));
 }
});
