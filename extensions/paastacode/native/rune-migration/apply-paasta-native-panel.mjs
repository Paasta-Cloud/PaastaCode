import {lstat,readFile,realpath,writeFile} from "node:fs/promises";
import {basename,isAbsolute,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {transformPaastaAccountFooter} from "./apply-paasta-native-account-footer.mjs";
const parts={lib:"lib.rs",tick:"tick.rs",sidebar:"shell/view/sidebar.rs",regions:"shell/view/regions.rs",kernel:"kernel.rs"};
const opt='#[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]';
function one(source,anchor,replacement){
 const lf=source.replace(/\r\n/g,"\n");
 if(lf.split(anchor).length!==2)throw Error("Paasta native panel anchor mismatch: "+anchor.slice(0,110));
 const next=lf.replace(anchor,replacement);
 return source.includes("\r\n")?next.replace(/\n/g,"\r\n"):next;
}
export function attachNativePanel(src){
 const out={...src,...transformPaastaAccountFooter(src)};
 out.worker=one(src.worker,
   "fn run(actions: Receiver<Action>, replies: SyncSender<Reply>, ready: &AtomicBool) {",
   "fn run(actions: Receiver<Action>, replies: SyncSender<Reply>, ready: &AtomicBool, wake: &dyn Fn()) {");
 out.worker=one(out.worker,"    ready.store(true, Ordering::Release);","    ready.store(true, Ordering::Release);\n    wake();");
 out.worker=one(out.worker,"        if replies.try_send(reply).is_err() || matches!(action, Action::Cancel) {\n            break;\n        }",
   "        if replies.try_send(reply).is_err() { break; }\n        wake();\n        if matches!(action, Action::Cancel) { break; }");
 out.worker=one(out.worker,"pub(crate) fn start() -> Option<NativePanel> {",
   "pub(crate) fn start(wake: rune::Waker) -> Option<NativePanel> {");
 out.worker=one(out.worker,"            run(rx, reply_tx, &worker_ready);\n            worker_ready.store(false, Ordering::Release);",
   "            run(rx, reply_tx, &worker_ready, wake.as_ref());\n            worker_ready.store(false, Ordering::Release);\n            wake();");
 out.lib=one(src.lib,"mod paasta_brand;","mod paasta_brand;\n"+opt+"\nmod paasta_panel;\n"+opt+"\nmod paasta_panel_stdio;");
 out.kernel=one(out.kernel,"        crate::shell::view::sidebar::PAASTA_SIDEBAR_ACCOUNT,",
   "        crate::shell::view::sidebar::PAASTA_SIDEBAR_ACCOUNT,");
 out.kernel=one(out.kernel,"    reg_slots!(\n",
   "    "+opt+"\n    b.register_slot(&crate::paasta_panel::PANEL);\n    reg_slots!(\n");
 out.tick=one(src.tick,"    *s.waker = Some(waker.clone());\n    storage::on_ready(waker.clone());",
   "    *s.waker = Some(waker.clone());\n    "+opt+"\n    crate::paasta_panel::setup(s, waker.clone());\n    storage::on_ready(waker.clone());");
 out.tick=one(out.tick,"    if app_changed || second_ticked {",
   "    let mut native_panel_changed = false;\n    "+opt+"\n    { native_panel_changed = crate::paasta_panel::poll(s, tx); }\n    if app_changed || second_ticked || native_panel_changed {");
 out.sidebar=one(out.sidebar,"(sidebar_sessions_stamp(s), s.kernel.slots.version(&crate::subagents::WORKING_JOBS)),",
  "(sidebar_sessions_stamp(s), s.kernel.slots.version(&crate::subagents::WORKING_JOBS),\n            if crate::paasta_brand::enabled() { (s.kernel.slots.version(&PAASTA_SIDEBAR_ACCOUNT), crate::view::regions::paasta_usage_auth_ready(s)) } else { (0, false) }),");
 out.regions=one(out.regions,"    let inputs = (shell_region_stamp(p), page, size.map(f32::to_bits), auth_ready);",
   "    "+opt+"\n    let panel_phase = if page == PaastaPage::Usage { crate::paasta_panel::phase(s) } else { 0 };\n"+
   '    #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]'+
   "\n    let panel_phase = 0u8;\n    let inputs = (shell_region_stamp(p), page, size.map(f32::to_bits), auth_ready, panel_phase);");
 const localized=[
   '        let message = match (page, panel_phase, fa) {',
   '            (PaastaPage::Usage, 1, true) => "ورود را در مرورگر پاستا کامل کنید.",',
   '            (PaastaPage::Usage, 1, false) => "Complete sign-in in the Paasta browser.",',
   '            (PaastaPage::Usage, 2, true) => "حساب پاستا تأیید شد. اطلاعات حساب در پایین نوار کناری نمایش داده می‌شود.",',
   '            (PaastaPage::Usage, 2, false) => "Paasta account verified. Account details are shown in the sidebar.",',
   '            (PaastaPage::Usage, 3, true) => "ورود کامل نشد. در صورت فعال بودن دکمه، دوباره تلاش کنید.",',
   '            (PaastaPage::Usage, 3, false) => "Sign-in did not complete. Try again if the button is available.",',
   '            (PaastaPage::Usage, 4, true) => "ورود تأیید شد، اما اتصال اشتراک برای مدل‌ها هنوز تنظیم نشده است.",',
   '            (PaastaPage::Usage, 4, false) => "Signed in, but subscription access for models is not configured.",',
   '            (PaastaPage::Usage, 5, true) => "ورود تأیید شد؛ جزئیات حساب هنوز در دسترس نیست.",',
   '            (PaastaPage::Usage, 5, false) => "Sign-in verified; account details are not yet available.",',
   '            _ => message,',
   '        };',
 ].join("\n");
 out.regions=one(out.regions,"        let direction = if fa { Align::End } else { Align::Start };",
   localized+"\n        let direction = if fa { Align::End } else { Align::Start };");
 return out;
}
export async function adaptNativePanel(checkout,{apply=false}={}){
 if(typeof checkout!=="string"||!isAbsolute(checkout))throw Error("Absolute branded checkout required.");
 const root=await realpath(checkout);
 if(!/^paasta-rune-branded-[A-Za-z0-9-]+$/.test(basename(root)))throw Error("Refusing non-branded isolated checkout.");
 const directory=join(root,"packages","desktop","apps","desktop","src");
 const files={},input={};
 for(const [key,rel] of Object.entries(parts)){
   const path=join(directory,rel);
   const st=await lstat(path);
   if(await realpath(path)!==path||!st.isFile()||st.isSymbolicLink())throw Error("Unexpected native panel source.");
   files[key]=path; input[key]=await readFile(path,"utf8");
 }
 input.worker=await readFile(new URL("./paasta-panel-stdio.rs",import.meta.url),"utf8");
 const controller=await readFile(new URL("./paasta-panel-controller.rs",import.meta.url),"utf8");
 const output=attachNativePanel(input);
 if(apply){
   await writeFile(join(directory,"paasta_panel.rs"),controller,{flag:"wx"});
   await writeFile(join(directory,"paasta_panel_stdio.rs"),output.worker,{flag:"wx"});
   for(const key of Object.keys(files))await writeFile(files[key],output[key]);
 }
 return {ok:true,applied:apply,files:[...Object.values(parts),"paasta_panel.rs","paasta_panel_stdio.rs"]};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [checkout,flag,...rest]=process.argv.slice(2);
 if(!checkout||rest.length||(flag!==undefined&&flag!=="--apply"))throw Error("usage: node apply-paasta-native-panel.mjs <isolated stage> [--apply]");
 console.log(JSON.stringify(await adaptNativePanel(checkout,{apply:flag==="--apply"})));
}
