import {lstat,readFile,realpath,writeFile} from "node:fs/promises";
import {basename,isAbsolute,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
const paths={
 host:"features/settings/src/host.rs",app:"apps/desktop/src/dialogs/settings/mod.rs",
 appearance:"features/settings/src/pages/appearance.rs",about:"features/settings/src/pages/about.rs",
 models:"features/settings/src/pages/models.rs",providers:"features/settings/src/pages/providers.rs",pages:"features/settings/src/pages/mod.rs",
 fa:"crates/opencode-i18n/locales/official/fa.json",
};
function one(source,anchor,replacement){
 const lf=source.replace(/\r\n/g,"\n");
 if(lf.split(anchor).length!==2)throw Error("Paasta settings brand anchor mismatch: "+anchor.slice(0,100));
 const output=lf.replace(anchor,replacement);
 return source.includes("\r\n")?output.replace(/\n/g,"\r\n"):output;
}
function json(src,changes,{existingOnly=false}={}){
 const obj=JSON.parse(src);
 for(const [k,v] of Object.entries(changes)){
  if(existingOnly&&!Object.hasOwn(obj,k))throw Error("Expected locale key missing: "+k);
  // Preserve translation context/plural variables; a placeholder typo must not corrupt runtime copy.
  const markers=x=>[...String(x).matchAll(/{{\s*([^}]+)\s*}}/g)].map(m=>m[1].trim()).sort().join();
  if(Object.hasOwn(obj,k)&&markers(obj[k])!==markers(v))throw Error("Locale placeholder mismatch: "+k);
  obj[k]=v;
 }
 const rendered=JSON.stringify(obj,null,2)+"\n";
 return src.includes("\r\n")?rendered.replace(/\n/g,"\r\n"):rendered;
}
const projects={
 "settings.projects.title":"پروژه‌ها",
 "settings.projects.description":"فهرست پروژه‌های این رایانه یا سرور انتخاب‌شده و تنظیمات هر پروژه.",
 "settings.projects.empty.title":"هنوز پروژه‌ای اضافه نشده",
 "settings.projects.empty.description":"برای شروع پوشهٔ یک پروژه را اضافه کنید.",
 "settings.extensions.description":"افزونه‌ها، مهارت‌ها و اتصال‌های MCP سرور انتخاب‌شده را مدیریت کنید.",
 "settings.extensions.tab.plugins":"افزونه‌ها",
 "settings.models.title":"مدل‌ها",
 "settings.providers.title":"ارائه‌دهندگان",
};
const accountPage=String.raw`
// Paasta's branded Settings never advertises stock accounts or a provider as an automatic fallback.
pub(super) fn paasta_access_page<H: crate::host::SettingsHost + 'static>(
    s: &H, p: &Pal, key: &'static str, models: bool, access: crate::host::PaastaSettingsAccount,
) -> rune::El {
    use crate::host::PaastaSettingsAccount::*;
    let fa = opencode_i18n::locale().id() == "fa";
    let t = |farsi: &'static str, english: &'static str| if fa { farsi } else { english };
    let title = if models { t("مدل‌ها","Models") } else { t("ارائه‌دهندگان","Providers") };
    let description = t("اتصال حساب پاستا برای مدل‌های این برنامه", "Paasta account access for this app’s models");
    let status = match access {
        Disconnected => t("حساب پاستا هنوز متصل نیست. هیچ ارائه‌دهندهٔ جایگزینی فعال نمی‌شود.",
            "No Paasta account is connected. No fallback provider will be enabled."),
        Pending => t("ورود پاستا را در مرورگر کامل کنید.", "Finish signing in to Paasta in your browser."),
        Verified => t("حساب پاستا تأیید شده است. مدل‌های قابل استفاده را در انتخاب‌گر مدل بررسی کنید.",
            "The Paasta account is verified. See the model picker for models actually available."),
    };
    let nav = opencode_ui::widgets::button(t("اشتراک و مصرف","Subscription and usage"), rune_kit::ButtonVariant::Neutral)
        .on_press(|s: &mut H, tx: &mut rune::Tx| s.open_paasta_settings_usage(tx))
        .build(&opencode_ui::palette::kit(p)).key("settings-paasta-open-usage");
    let direction = if fa { rune::Direction::Rtl } else { rune::Direction::Ltr };
    let body = rune::col().w_full().min_w(0.0).dir(direction).gap(12.0)
        .child(rune::text(status).role("status").dir(direction).align(rune::Align::Start).w_full().wrap().color(p.muted))
        .child(nav);
    let _ = s;
    page(p, key, header(p, title, description), body)
}

`;
const host=String.raw`#[derive(Clone, Copy, PartialEq, Eq)]
pub enum PaastaSettingsAccount { Disconnected, Pending, Verified }

`;
const fonts=String.raw`fn shown_mono_default(s: &dyn SettingsHost, fallback: &'static str) -> &'static str {
    if s.paasta_settings_account().is_none() { return fallback; }
    if opencode_i18n::locale().id() == "fa" { "پاستا مونو" } else { "Paasta Mono" }
}

// Alias for presentation and input only. These values still resolve to the original bundled
// OpenMono selection; font binaries, stored family names and notices are never renamed.
fn original_mono_alias<'a>(s: &dyn SettingsHost, typed: &'a str) -> &'a str {
    if s.paasta_settings_account().is_some() && (typed.eq_ignore_ascii_case("Paasta Mono") || typed == "پاستا مونو") {
        CODE_DEFAULT
    } else { typed }
}

`;
export function transformPaastaNativeSettingsBrand(src){
 const out={...src};
 const hostAnchor="/// Object-safe host boundary for the Settings screen, preferences, search, and all built-in pages.";
 out.host=one(src.host,hostAnchor,host+hostAnchor);
 const traitStart="    fn settings(&self) -> &Settings;";
 out.host=one(out.host,traitStart,traitStart+"\n    fn paasta_settings_account(&self) -> Option<PaastaSettingsAccount> { None }\n    fn open_paasta_settings_usage(&mut self, _tx: &mut Tx) {}\n    fn paasta_settings_mark(&self, _p: &Pal) -> Option<El> { None }");
 const appImpl=String.raw`impl SettingsHost for App {
    fn paasta_settings_account(&self) -> Option<opencode_feature_settings::host::PaastaSettingsAccount> {
        use opencode_feature_settings::host::PaastaSettingsAccount::*;
        if !crate::paasta_brand::enabled() { return None; }
        #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
        let phase = crate::paasta_panel::phase(self);
        #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]
        let phase = 0u8;
        Some(match phase { 1 => Pending, 2 | 4 | 5 => Verified, _ => Disconnected })
    }
    fn open_paasta_settings_usage(&mut self, tx: &mut Tx) {
        use crate::view::regions::{PaastaPage,open_paasta_page};
        open_paasta_page(self,tx,PaastaPage::Usage);
    }
    fn paasta_settings_mark(&self, p: &crate::palette::Pal) -> Option<El> {
        crate::paasta_brand::enabled().then(|| crate::paasta_brand::mark_row(p,178.0,0.0))
    }
`;
 out.app=one(src.app,"impl SettingsHost for App {",appImpl);
 const view="pub fn view<H: SettingsHost + PopupHost + 'static>(s: &H, p: &Pal) -> El {";
 out.models=one(src.models,view,view+'\n    if let Some(access) = s.paasta_settings_account() { return super::paasta_access_page(s,p,"settings-paasta-models",true,access); }');
 out.providers=one(src.providers,view,view+'\n    if let Some(access) = s.paasta_settings_account() { return super::paasta_access_page(s,p,"settings-paasta-providers",false,access); }');
 out.pages=one(src.pages,"pub fn page(p: &Pal, key: &str, header: El, body: El) -> El {",
  accountPage+"pub fn page(p: &Pal, key: &str, header: El, body: El) -> El {");
 out.appearance=one(src.appearance,'const TERMINAL_DEFAULT: &str = "OpenMono";','const TERMINAL_DEFAULT: &str = "OpenMono";\n'+fonts);
 out.appearance=one(out.appearance,"resolve_bundled_font(&CODE_FONTS, &typed);","resolve_bundled_font(&CODE_FONTS, original_mono_alias(s, &typed));");
 if((out.appearance.match(/terminal_target\(&typed\);/g)||[]).length!==2)throw Error("Unexpected terminal font commit anchors");
 out.appearance=out.appearance.replaceAll("terminal_target(&typed);","terminal_target(original_mono_alias(s, &typed));");
 out.appearance=one(out.appearance,"CODE_DEFAULT, &f.code","shown_mono_default(s, CODE_DEFAULT), &f.code");
 out.appearance=one(out.appearance,"                    TERMINAL_DEFAULT,\n                    &f.terminal,","                    shown_mono_default(s, TERMINAL_DEFAULT),\n                    &f.terminal,");
 out.appearance=one(out.appearance,"    let face = |family: Family| {","    let current_theme_name = if s.paasta_settings_account().is_some() && current_theme == opencode_ui::themes::DEFAULT {\n        if opencode_i18n::locale().id() == \"fa\" { \"پوستهٔ پیش‌فرض\" } else { \"Default theme\" }\n    } else { current_theme_name };\n    let face = |family: Family| {");
 out.about=one(src.about,"        .child(wordmark)","        .child(s.paasta_settings_mark(p).unwrap_or(wordmark))");
 out.fa=json(src.fa,projects,{existingOnly:true});

 return out;
}

export async function adaptPaastaNativeSettingsBrand(checkout,{apply=false}={}){
 if(typeof checkout!=="string"||!isAbsolute(checkout))throw Error("Absolute branded checkout required.");
 const root=await realpath(checkout);
 if(!/^paasta-rune-branded-[A-Za-z0-9-]+$/.test(basename(root)))throw Error("Refusing non-branded isolated checkout.");
 const files={},input={};
 for(const [key,rel] of Object.entries(paths)){
   const path=join(root,"packages","desktop",rel);
   const st=await lstat(path);
   if(await realpath(path)!==path||!st.isFile()||st.isSymbolicLink())throw Error("Unexpected native Settings source path.");
   files[key]=path;input[key]=await readFile(path,"utf8");
 }
 const output=transformPaastaNativeSettingsBrand(input);
 if(apply)for(const key of Object.keys(files))await writeFile(files[key],output[key]);
 return {ok:true,applied:apply,files:Object.values(paths)};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [checkout,flag,...rest]=process.argv.slice(2);
 if(!checkout||rest.length||(flag!==undefined&&flag!=="--apply"))throw Error("usage: node apply-paasta-native-settings-brand.mjs <isolated branded checkout> [--apply]");
 console.log(JSON.stringify(await adaptPaastaNativeSettingsBrand(checkout,{apply:flag==="--apply"})));
}
