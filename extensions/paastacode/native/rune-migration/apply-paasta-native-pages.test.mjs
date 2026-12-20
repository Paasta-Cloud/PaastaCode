import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {adaptPaastaNativePages,transformPaastaNativePages} from "./apply-paasta-native-pages.mjs";

const stage=process.env.PAASTA_NATIVE_PAGES_FIXTURE;
const paths={kernel:"kernel.rs",shell:"shell/view/mod.rs",regions:"shell/view/regions.rs",nav:"shell/navigation/list.rs",
 sidebar:"shell/view/sidebar.rs",titlebar:"shell/view/titlebar.rs",automations:"surfaces/automations/mod.rs",
 poll:"surfaces/automations/source.rs"};
const exact=async()=>Object.fromEntries(await Promise.all(Object.entries(paths).map(async([key,rel])=>[
 key,await readFile(join(stage,"packages","desktop","apps","desktop","src",rel),"utf8")])));
test("bad input refuses before editing and no dependency transport is needed",async()=>{
 assert.throws(()=>transformPaastaNativePages({shell:"changed"}),/Pinned Rune page anchor/);
 await assert.rejects(adaptPaastaNativePages("untrusted-relative"),/Absolute branded checkout/);
});
test("exact pinned shell patch is inline, fails closed, and dry run is reversible",{skip:!stage},async()=>{
 const before=await exact(), out=transformPaastaNativePages(before), result=await adaptPaastaNativePages(stage);
 assert.equal(result.applied,false);
 assert.deepEqual(await exact(),before);
 assert.match(out.shell,/Route::Automations => paasta_utility_or_automations\(/);
 assert.match(out.shell,/s\.settings_open\(\) \{ settings_region/);
 assert.match(out.shell,/Route::Session \{ id, \.\. \} => session_page\(s, p, id\)/);
 assert.match(out.nav,/nav-paasta-settings[\s\S]*open_settings_page/);
 assert.doesNotMatch(out.nav,/run_paasta_hub|paasta-hub\.studio/);
 for(const id of ["studio","teams","usage"]){
   assert.match(out.nav,new RegExp("nav-paasta-"+id));
   assert.match(out.regions,new RegExp("paasta-"+id+"-page"));
 }
 assert.match(out.regions,/role\("main"\)/);
 assert.match(out.regions,/region_with\("paasta-utility-panel"/);
 assert.match(out.regions,/PaastaUsageAction::StartAuthentication/);
 assert.match(out.kernel,/crate::shell::view::regions::PAASTA_PAGE,/);
 assert.match(out.kernel,/crate::shell::view::regions::PAASTA_USAGE_CONTROLLER,/);
 assert.match(out.regions,/\.disabled\(!auth_ready\)/);
 assert.match(out.regions,/paasta_page\(s\) != PaastaPage::Usage/);
 assert.doesNotMatch(out.regions,/\.fetch\(|\.post\(|\.show_dialog\(/);
 assert.match(out.automations,/let from_paasta[\s\S]*&& !from_paasta/);
 assert.match(out.poll,/let open = [^;]*paasta_page\(s\)/);
 assert.throws(()=>transformPaastaNativePages(out),/Pinned Rune page anchor/);
});
test("all exact transformed Rust files parse in the pinned rustfmt toolchain",{skip:!stage||!process.env.PAASTA_NATIVE_PAGES_RUSTFMT},async()=>{
 for(const [key,output] of Object.entries(transformPaastaNativePages(await exact()))){
    const checked=spawnSync(process.env.PAASTA_NATIVE_PAGES_RUSTFMT,
      ["--edition","2024","--emit","stdout","--config","skip_children=true"],{input:output,encoding:"utf8",maxBuffer:1024*1024});
    assert.equal(checked.status,0,key+": "+(checked.error||checked.stderr||""));
 }
});

