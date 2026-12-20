import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {adaptPaastaAccountFooter,transformPaastaAccountFooter} from "./apply-paasta-native-account-footer.mjs";
const input={
 sidebar:"fn contents(){\n        .children(crate::plugin_host::sidebar_items(s, p))\n}\n/// Native sidebar header row (macOS/Linux side tabs)",
 regions:"fn start_usage_authentication(s: &mut App, tx: &mut Tx) {\nlet auth_ready = page == PaastaPage::Usage && s.kernel.slots.get(&PAASTA_USAGE_CONTROLLER).is_some();",
 kernel:"        crate::shell::view::regions::PAASTA_USAGE_CONTROLLER,"
};
function verify(out){
 assert(out.sidebar.indexOf("sidebar_items(s, p)")<out.sidebar.indexOf(".then(|| paasta_account_footer"));
 assert.match(out.sidebar,/paasta_wallet_amount\(toman: u64\)/);
 assert.match(out.sidebar,/paasta_account_snapshot\(s\).is_some\(\) \|\| !paasta::paasta_usage_auth_ready\(s\)/);
 assert.match(out.sidebar,/paasta::open_paasta_page\(s, tx, paasta::PaastaPage::Usage\);[\s\S]*paasta::start_usage_authentication\(s, tx\)/);
 assert.match(out.sidebar,/\.disabled\(!ready\)/);
 assert.match(out.sidebar,/try_get\(&PAASTA_SIDEBAR_ACCOUNT\)/);
 assert.match(out.kernel,/crate::shell::view::sidebar::PAASTA_SIDEBAR_ACCOUNT,/);
 assert.match(out.regions,/\.is_some_and\(Option::is_some\)/);
 assert.doesNotMatch(out.sidebar,/https?:\/\/|\.fetch\(|\.post\(/);
}
test("native footer is below history, only an explicit click may use the existing capability",()=>{
 const out=transformPaastaAccountFooter(input);verify(out);
 assert.throws(()=>transformPaastaAccountFooter(out),/anchor mismatch/);
 assert.throws(()=>transformPaastaAccountFooter({...input,kernel:"missing"}),/anchor mismatch/);
});
const stage=process.env.PAASTA_ACCOUNT_FOOTER_FIXTURE,rustfmt=process.env.PAASTA_NATIVE_PAGES_RUSTFMT;
test("exact isolated Windows source anchors, no mutation and parsed Rust",{skip:!stage},async()=>{
 const paths={sidebar:"shell/view/sidebar.rs",regions:"shell/view/regions.rs",kernel:"kernel.rs"};
 const read=async()=>Object.fromEntries(await Promise.all(Object.entries(paths).map(async([k,p])=>[k,await readFile(join(stage,"packages","desktop","apps","desktop","src",p),"utf8")])));
 const before=await read(),out=transformPaastaAccountFooter(before);
 assert.equal((await adaptPaastaAccountFooter(stage)).applied,false);
 assert.deepEqual(await read(),before);
 verify(out);
 assert(out.sidebar.indexOf(".key(\"sidebar-list\")")<out.sidebar.indexOf(".then(|| paasta_account_footer"));
 if(rustfmt)for(const [key,code] of Object.entries(out)){
  const r=spawnSync(rustfmt,["--edition","2024","--emit","stdout","--config","skip_children=true"],{input:code,encoding:"utf8",maxBuffer:1048576});
  assert.equal(r.status,0,key+": "+(r.error||r.stderr||""));
 }
});
