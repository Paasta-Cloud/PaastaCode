import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {adaptPaastaNativeSettingsBrand,transformPaastaNativeSettingsBrand} from "./apply-paasta-native-settings-brand.mjs";
const stage=process.env.PAASTA_SETTINGS_BRAND_FIXTURE,rustfmt=process.env.PAASTA_NATIVE_PAGES_RUSTFMT;
test("untrusted or drifted source is refused before changes",async()=>{
 await assert.rejects(adaptPaastaNativeSettingsBrand("relative"),/Absolute branded checkout/);
 assert.throws(()=>transformPaastaNativeSettingsBrand({host:"drift"}),/anchor mismatch/);
});
test("brand scoping, original font mapping, legal notices and exact stage dry-run",{skip:!stage},async()=>{
 const root=join(stage,"packages","desktop");
 const list={host:"features/settings/src/host.rs",app:"apps/desktop/src/dialogs/settings/mod.rs",
 appearance:"features/settings/src/pages/appearance.rs",about:"features/settings/src/pages/about.rs",
 models:"features/settings/src/pages/models.rs",providers:"features/settings/src/pages/providers.rs",pages:"features/settings/src/pages/mod.rs",
 fa:"crates/opencode-i18n/locales/official/fa.json"};
 const read=async()=>Object.fromEntries(await Promise.all(Object.entries(list).map(async([k,p])=>[k,await readFile(join(root,p),"utf8")])));
 const before=await read(),out=transformPaastaNativeSettingsBrand(before);
 assert.equal((await adaptPaastaNativeSettingsBrand(stage)).applied,false);
 assert.deepEqual(await read(),before);
 for(const key of ["models","providers"])assert.match(out[key],/if let Some\(access\) = s\.paasta_settings_account\(\) \{ return super::paasta_access_page/);
 assert.match(out.host,/fn paasta_settings_account\(&self\) -> Option<PaastaSettingsAccount> \{ None \}/);
 assert.match(out.app,/if !crate::paasta_brand::enabled\(\) \{ return None;/);
 assert.match(out.pages,/No Paasta account is connected\. No fallback provider will be enabled/);
 assert.match(out.app,/open_paasta_page\(self,tx,PaastaPage::Usage\)/);
 assert.match(out.about,/paasta_settings_mark\(p\)\.unwrap_or\(wordmark\)/);
 assert.match(out.appearance,/original_mono_alias\(s, &typed\)/);
 assert.match(out.appearance,/if s\.paasta_settings_account\(\)\.is_some\(\) && \(typed\.eq_ignore_ascii_case\("Paasta Mono"\)/);
 assert.match(out.appearance,/const CODE_DEFAULT: &str = "OpenMono";/);
 assert.match(out.appearance,/const TERMINAL_DEFAULT: &str = "OpenMono";/);
 for(const line of before.about.split(/\r?\n/).filter(x=>/license|trademark|typeset|copyright|notices/i.test(x)))assert(out.about.includes(line));
 const previous=JSON.parse(before.fa),current=JSON.parse(out.fa);
 for(const key of Object.keys(previous).filter(k=>k.startsWith("settings.about.")))assert.equal(current[key],previous[key]);
 assert.notEqual(current["settings.extensions.tab.plugins"],previous["settings.extensions.tab.plugins"]);
 if(rustfmt)for(const [k,code] of Object.entries(out).filter(([k])=>k!=="fa")){
  const r=spawnSync(rustfmt,["--edition","2024","--emit","stdout","--config","skip_children=true"],{input:code,encoding:"utf8",maxBuffer:1048576});
  assert.equal(r.status,0,k+": "+(r.error||r.stderr||""));
 }
});
