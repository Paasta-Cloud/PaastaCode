import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {adaptPaastaNativeCreditFooter,transformPaastaNativeCreditFooter} from "./apply-paasta-native-credit-footer.mjs";
const stage=process.env.PAASTA_CREDIT_FOOTER_FIXTURE,rustfmt=process.env.PAASTA_NATIVE_PAGES_RUSTFMT;
test("untrusted and changed native source refused before changes",async()=>{
 await assert.rejects(adaptPaastaNativeCreditFooter("relative"),/Absolute branded checkout/);
 assert.throws(()=>transformPaastaNativeCreditFooter({sidebar:"drift"}),/anchor mismatch/);
});
test("5-hour label requires verified exact length, credit separate and weekly collapsed",{skip:!stage},async()=>{
 const root=join(stage,"packages","desktop","apps","desktop","src");
 const read=async()=>({sidebar:await readFile(join(root,"shell/view/sidebar.rs"),"utf8"),kernel:await readFile(join(root,"kernel.rs"),"utf8")});
 const before=await read(),out=transformPaastaNativeCreditFooter(before);
 assert.equal((await adaptPaastaNativeCreditFooter(stage)).applied,false);
 assert.deepEqual(await read(),before);
 assert.match(out.sidebar,/credit\.burst_seconds == Some\(18_000\)/);
 assert.match(out.sidebar,/filter\(\|v\| \*v == 18_000\)/);
 assert.match(out.sidebar,/window\.map_or_else\(/);
 assert.match(out.sidebar,/credit: Option<PaastaSidebarCredit>/);
 assert.match(out.sidebar,/expanded\.then\(\|\| quota_line/);
 assert.match(out.sidebar,/if account\.is_none\(\) \{ set_paasta_sidebar_credit\(s, None\); \}/);
 assert(out.sidebar.indexOf(".then(|| paasta_sidebar_credit_view")<out.sidebar.indexOf(".then(|| paasta_account_footer"));
 assert.match(out.kernel,/crate::shell::view::sidebar::PAASTA_SIDEBAR_CREDIT,/);
 if(rustfmt)for(const [k,code] of Object.entries(out)){
  const r=spawnSync(rustfmt,["--edition","2024","--emit","stdout","--config","skip_children=true"],{input:code,encoding:"utf8",maxBuffer:1048576});
  assert.equal(r.status,0,k+": "+(r.error||r.stderr||""));
 }
});
