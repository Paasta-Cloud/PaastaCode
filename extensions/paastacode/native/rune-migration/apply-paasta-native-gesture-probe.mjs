import {lstat,readFile,realpath,writeFile} from "node:fs/promises";
import {basename,isAbsolute,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
const files={
 cargo:"apps/desktop/Cargo.toml",
 lib:"apps/desktop/src/lib.rs",app:"apps/desktop/src/shell/view/composer.rs",
 inbox:"apps/desktop/src/session/inbox/send.rs",scene:"apps/desktop/src/stories/scenes.rs",
 host:"crates/session-view/src/composer/mod.rs",view:"crates/session-view/src/composer/view.rs",
};
const enabled='#[cfg(all(feature = "paasta-native-composer-fixture", not(target_arch = "wasm32")))]';
function one(text,old,replacement){
 const lf=text.replace(/\r\n/g,"\n");
 if(lf.split(old).length!==2)throw Error("Pinned composer fixture anchor mismatch: "+old.slice(0,100));
 const result=lf.replace(old,replacement);
 return text.includes("\r\n")?result.replace(/\n/g,"\r\n"):result;
}

export function prepareNativeGestureProbe(src){
 const out={...src};
 out.cargo=one(src.cargo,'paasta-native-brand = ["rune/woff2", "rune/png"]',
   'paasta-native-brand = ["rune/woff2", "rune/png"]\npaasta-native-composer-fixture = ["paasta-native-brand", "stories"]');
 out.lib=one(src.lib,"mod paasta_panel_stdio;","mod paasta_panel_stdio;\n"+enabled+"\nmod paasta_gesture_probe;\n"+enabled+"\nmod paasta_fixture_consent;");
 out.lib=one(out.lib,"pub fn run_native() {\n    // Short-lived Windows self-trampoline",
   "pub fn run_native() {\n    "+enabled+"\n    if !paasta_gesture_probe::allowed_launch() { return; }\n    // Short-lived Windows self-trampoline");
 out.host=one(src.host,"    fn composer_send(&mut self, tx: &mut Tx);",
   "    fn composer_handle_direct_press_probe(&mut self, _shifted: bool, _tx: &mut Tx) -> bool { false }\n    fn composer_send(&mut self, tx: &mut Tx);");
 out.view=one(src.view,"                    if s.composer_shift_held() {\n                        s.composer_send_in_place(tx);",
   "                    let shifted = s.composer_shift_held();\n                    if s.composer_handle_direct_press_probe(shifted, tx) { return; }\n                    if shifted {\n                        s.composer_send_in_place(tx);");
 out.app=one(src.app,"    fn composer_send(&mut self, tx: &mut Tx) {",
   "    "+enabled+"\n    fn composer_handle_direct_press_probe(&mut self, shifted: bool, _tx: &mut Tx) -> bool {\n        crate::paasta_gesture_probe::direct_click(self, shifted)\n    }\n    fn composer_send(&mut self, tx: &mut Tx) {");
 out.inbox=one(src.inbox,"    pub(crate) fn submit_mode_from(&mut self, mode: SubmitMode, origin: PromptOrigin<'_>, tx: &mut Tx) {",
   "    pub(crate) fn submit_mode_from(&mut self, mode: SubmitMode, origin: PromptOrigin<'_>, tx: &mut Tx) {\n        // In the scratch-only dial, keys, deferred sends, dictation and other paths never write.\n        if cfg!(feature = \"paasta-native-composer-fixture\") { return; }");
 out.scene=one(src.scene,"rune_register::slice!(pub(crate) SCENE_LIST: Scene);",
   "rune_register::slice!(pub(crate) SCENE_LIST: Scene);\n\n"+enabled+"\nrune_register::register!(SCENE_LIST: Scene = [(\"paasta-native-composer-consent\", crate::paasta_gesture_probe::scene)]);");
 return out;
}

export async function inspectPaastaGestureProbe(checkout,{apply=false}={}){
 if(typeof checkout!=="string"||!isAbsolute(checkout))throw Error("Absolute isolated checkout required.");
 const root=await realpath(checkout);
 if(!/^paasta-rune-branded-[A-Za-z0-9-]+$/.test(basename(root)))throw Error("Refusing non-branded isolated checkout.");
 if(apply&&!/^paasta-rune-branded-composer-fixture-[a-f0-9]{32}$/.test(basename(root)))
   throw Error("Scratch-only nonce-named checkout required to apply; never mount product stage.");
 const old={},locations={};
 for(const [key,rel] of Object.entries(files)){
   const path=join(root,"packages","desktop",rel), st=await lstat(path);
   if(await realpath(path)!==path||!st.isFile()||st.isSymbolicLink())throw Error("Unexpected exact fixture source.");
   old[key]=await readFile(path,"utf8");locations[key]=path;
 }
 const source=prepareNativeGestureProbe(old);
 const probe=(await readFile(new URL("./paasta-native-composer-gesture-probe.rs",import.meta.url),"utf8"));
 const consent=(await readFile(new URL("./paasta-native-composer-consent.rs",import.meta.url),"utf8"));
 if(apply){
   const app=join(root,"packages","desktop","apps","desktop","src");
   await writeFile(join(app,"paasta_gesture_probe.rs"),probe,{flag:"wx"});
   await writeFile(join(app,"paasta_fixture_consent.rs"),consent,{flag:"wx"});
   for(const [key,path] of Object.entries(locations))await writeFile(path,source[key]);
 }
 return {source,probe,consent,old,result:{ok:true,applied:apply,changed:Object.keys(source),production:false}};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [checkout,flag,...rest]=process.argv.slice(2);
 if(!checkout||rest.length||(flag!==undefined&&flag!=="--apply"))throw Error("usage: node apply-paasta-native-gesture-probe.mjs <isolated stage> [--apply]");
 console.log(JSON.stringify((await inspectPaastaGestureProbe(checkout,{apply:flag==="--apply"})).result));
}
