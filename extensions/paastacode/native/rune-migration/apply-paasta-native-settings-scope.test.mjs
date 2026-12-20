import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {adaptPaastaNativeSettingsScope,transformPaastaNativeSettingsScope} from "./apply-paasta-native-settings-scope.mjs";
const stage=process.env.PAASTA_SETTINGS_SCOPE_FIXTURE,rustfmt=process.env.PAASTA_NATIVE_PAGES_RUSTFMT;
test("untrusted path and existing Browser locale override refused",async()=>{
 await assert.rejects(adaptPaastaNativeSettingsScope("relative"),/Absolute branded checkout/);
 assert.throws(()=>transformPaastaNativeSettingsScope({browserFa:'{"settings.title":"old"}'}),/already has an override/);
});
test("exact native stage: Persian Browser title and Paasta scope before upstream availability/reads",{skip:!stage},async()=>{
 const root=join(stage,"packages","desktop");
 const list={browserFa:"plugins/browser/locales/fa.json",pages:"features/settings/src/pages/mod.rs",go:"features/settings/src/pages/go_usage.rs"};
 const read=async()=>Object.fromEntries(await Promise.all(Object.entries(list).map(async([k,p])=>[k,await readFile(join(root,p),"utf8")])));
 const before=await read(),out=transformPaastaNativeSettingsScope(before);
 assert.equal((await adaptPaastaNativeSettingsScope(stage)).applied,false);
 assert.deepEqual(await read(),before);
 assert.match(JSON.parse(out.browserFa)["settings.title"],/^\p{Script=Arabic}+$/u);
 assert.deepEqual(Object.fromEntries(Object.entries(JSON.parse(out.browserFa)).filter(([k])=>k!=="settings.title")),JSON.parse(before.browserFa));
 const init=await readFile(join(root,"plugins/browser/init.js"),"utf8");
 assert.match(init,/id: "browser",[\s\S]{1,90}title: I18n.T\("settings.title"\)/);
 const view=out.pages.slice(out.pages.indexOf("pub fn view<H: SettingsHost + PopupHost"));
 assert(view.indexOf("if paasta_models_provider_page(s, &page)")<view.indexOf("unavailable_page_meta(s, &page)"));
 assert.match(out.pages,/if !paasta_account_only && page\.per_server\(\)/);
 assert.match(out.pages,/Page::Providers \| Page::Models if paasta_account_only => \{\}[\s\S]*host\.sync_catalogs\(None\)/);
 assert.match(out.pages,/if host\.settings_open\(\) && !paasta_account_only/);
 assert.match(out.go,/fn load_for[\s\S]{1,140}if host\.paasta_settings_account\(\).is_some\(\) \{ return; \}/);
 const providers=await readFile(join(root,"features/settings/src/pages/providers.rs"),"utf8");
 assert.match(providers,/if let Some\(access\) = s\.paasta_settings_account\(\) \{ return super::paasta_access_page/);
 if(rustfmt)for(const [k,code] of Object.entries(out).filter(([k])=>k!=="browserFa")){
  const r=spawnSync(rustfmt,["--edition","2024","--emit","stdout","--config","skip_children=true"],{input:code,encoding:"utf8",maxBuffer:1048576});
  assert.equal(r.status,0,k+": "+(r.error||r.stderr||""));
 }
});
