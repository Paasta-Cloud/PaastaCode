import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {adaptPaastaNativeSettingsRtl,transformPaastaNativeSettingsRtl} from "./apply-paasta-native-settings-rtl.mjs";
const stage=process.env.PAASTA_SETTINGS_RTL_FIXTURE,rustfmt=process.env.PAASTA_NATIVE_PAGES_RUSTFMT;
const input={
 nav:['action_btn(p, "nav-paasta-studio", &ic::MONITOR,','action_btn(p, "nav-paasta-usage", &ic::MONITOR,',
 'action_btn(p, "nav-paasta-settings", &ic::MONITOR,','if !s.settings_open() {\n                            s.open_settings_page(crate::settings::pages::Page::General, tx);\n                        }'].join("\n"),
 regions:"        let direction = if fa { Align::End } else { Align::Start };\n        let line = |value: &'static str| text(value).w_full().min_w(0.0).wrap().wrap_anywhere().align(direction);\ncol().key(key).role(\"main\").label(title).w_full().h_full().min_h(0.0)"
};
function verify(out){
 assert.match(out.nav,/if !s\.settings_open\(\) \{[\s\S]*s\.toggle_settings\(tx\);/);
 assert.doesNotMatch(out.nav,/s\.open_settings_page\(crate::settings::pages::Page::General, tx\)/);
 assert.match(out.nav,/"nav-paasta-settings", &ic::SETTINGS_GEAR/);
 assert.match(out.nav,/"nav-paasta-studio", &ic::PHOTO/);
 assert.match(out.nav,/"nav-paasta-usage", &ic::WINDOW_ANALYTICS/);
 assert.match(out.regions,/let direction = ui_direction\(\)/);
 assert.match(out.regions,/text\(value\)\.dir\(direction\)[^\n]*align\(Align::Start\)/);
 assert.match(out.regions,/role\("main"\)\.label\(title\)\.dir\(direction\)/);
}
test("native Settings opens stock screen, and RTL paragraphs use logical start",()=>{
 const out=transformPaastaNativeSettingsRtl(input);verify(out);
 assert.throws(()=>transformPaastaNativeSettingsRtl(out),/anchor mismatch/);
});
test("exact native Windows source: stock behavior, read-only dry run and rustfmt parse",{skip:!stage},async()=>{
 const root=join(stage,"packages","desktop");
 const read=async()=>({nav:await readFile(join(root,"apps/desktop/src/shell/navigation/list.rs"),"utf8"),regions:await readFile(join(root,"apps/desktop/src/shell/view/regions.rs"),"utf8")});
 const before=await read(),out=transformPaastaNativeSettingsRtl(before);
 assert.equal((await adaptPaastaNativeSettingsRtl(stage)).applied,false);
 assert.deepEqual(await read(),before);
 verify(out);
 const home=await readFile(join(root,"apps/desktop/src/shell/view/home/projects.rs"),"utf8");
 const shell=await readFile(join(root,"apps/desktop/src/shell/view/mod.rs"),"utf8");
 assert.match(home,/"home-settings", &ic::SETTINGS_GEAR[\s\S]{1,260}if !s\.settings_open\(\) \{\s+s\.toggle_settings\(tx\)/);
 assert.match(shell,/if s\.settings_open\(\) \{ settings_region\(s, p, settings_sz\) \}/);
 if(rustfmt)for(const [k,code] of Object.entries(out)){
  const r=spawnSync(rustfmt,["--edition","2024","--emit","stdout","--config","skip_children=true"],{input:code,encoding:"utf8",maxBuffer:1048576});
  assert.equal(r.status,0,k+": "+(r.error||r.stderr||""));
 }
});

