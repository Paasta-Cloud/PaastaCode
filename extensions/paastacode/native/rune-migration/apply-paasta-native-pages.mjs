import {lstat,readFile,realpath,writeFile} from "node:fs/promises";
import {basename,isAbsolute,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";

import {registerPaastaNativePageSlots} from "./apply-paasta-native-pages-slot-fix.mjs";

const paths={
  kernel:"kernel.rs",
  shell:"shell/view/mod.rs",regions:"shell/view/regions.rs",nav:"shell/navigation/list.rs",
  sidebar:"shell/view/sidebar.rs",titlebar:"shell/view/titlebar.rs",
  automations:"surfaces/automations/mod.rs",poll:"surfaces/automations/source.rs",
};
function one(source,anchor,replacement){
 const lf=source.replace(/\r\n/g,"\n");
 if(lf.split(anchor).length!==2)throw Error("Pinned Rune page anchor mismatch: "+anchor.slice(0,100));
 const output=lf.replace(anchor,replacement);
 return source.includes("\r\n")?output.replace(/\n/g,"\r\n"):output;
}

const region=String.raw`
// Paasta utility surfaces reuse the ordinary main panel, not the plugin dialog layer.
// Keep their transient selection per App window and out of restored session routes.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Default)]
pub(crate) enum PaastaPage {
    #[default]
    None,
    Studio,
    Teams,
    Usage,
}
static PAASTA_PAGE: opencode_kernel::Slot<PaastaPage> = opencode_kernel::Slot::new();
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum PaastaUsageAction { StartAuthentication }
pub(crate) type PaastaUsageController = fn(&mut App, PaastaUsageAction, &mut Tx);
static PAASTA_USAGE_CONTROLLER: opencode_kernel::Slot<Option<PaastaUsageController>> = opencode_kernel::Slot::new();

// The native application may install a trusted account controller for this window later.
#[allow(dead_code)]
pub(crate) fn set_paasta_usage_controller(s: &mut App, controller: Option<PaastaUsageController>) {
    *s.kernel.slots.get_mut(&PAASTA_USAGE_CONTROLLER) = controller;
}

fn start_usage_authentication(s: &mut App, tx: &mut Tx) {
    if paasta_page(s) != PaastaPage::Usage { return; }
    let controller = *s.kernel.slots.get(&PAASTA_USAGE_CONTROLLER);
    if let Some(dispatch) = controller {
        dispatch(s, PaastaUsageAction::StartAuthentication, tx);
    }
}

pub(crate) fn paasta_page(s: &App) -> PaastaPage {
    if crate::paasta_brand::enabled() && *s.route == Route::Automations && !s.settings_open() {
        *s.kernel.slots.get(&PAASTA_PAGE)
    } else {
        PaastaPage::None
    }
}
pub(crate) fn clear_paasta_page(s: &mut App) {
    *s.kernel.slots.get_mut(&PAASTA_PAGE) = PaastaPage::None;
}
pub(crate) fn open_paasta_page(s: &mut App, tx: &mut Tx, page: PaastaPage) {
    if crate::paasta_brand::enabled() && page != PaastaPage::None {
        crate::automations::open(s, tx);
        *s.kernel.slots.get_mut(&PAASTA_PAGE) = page;
    }
}

pub(in crate::shell::view) fn paasta_utility_or_automations(s: &App, p: &Pal, size: [f32; 2]) -> El {
    let page = paasta_page(s);
    if page == PaastaPage::None {
        return automations_region(s, p, size);
    }
    let auth_ready = page == PaastaPage::Usage && s.kernel.slots.get(&PAASTA_USAGE_CONTROLLER).is_some();
    let inputs = (shell_region_stamp(p), page, size.map(f32::to_bits), auth_ready);
    rune::region_with("paasta-utility-panel", inputs, || {
        let fa = opencode_i18n::locale().id() == "fa";
        let (key, title, lead, message) = match (page, fa) {
            (PaastaPage::Studio, true) => ("paasta-studio-page", "استودیو رسانه",
                "تصویر و ویدیو", "فهرست مدل و ساخت رسانه هنوز در این نسخه متصل نیست."),
            (PaastaPage::Studio, false) => ("paasta-studio-page", "Media Studio",
                "Images and video", "The model catalogue and media generation are not connected in this build."),
            (PaastaPage::Teams, true) => ("paasta-teams-page", "تیم‌ها",
                "تیم‌ها و گزارش کار", "هیچ اجرای تیمی در این صفحه شروع یا بازیابی نمی‌شود."),
            (PaastaPage::Teams, false) => ("paasta-teams-page", "Teams",
                "Teams and reports", "This page does not start team runs or load team activity."),
            (PaastaPage::Usage, true) => ("paasta-usage-page", "اشتراک و مصرف",
                "سهمیه، اعتبار و سابقه مصرف", "داده‌های حساب هنوز متصل نیست؛ عددی نمایش داده نمی‌شود."),
            (PaastaPage::Usage, false) => ("paasta-usage-page", "Subscription and usage",
                "Allowance, credits and usage history", "Account data is not connected; no figures are displayed."),
            (PaastaPage::None, _) => unreachable!(),
        };
        let direction = if fa { Align::End } else { Align::Start };
        let line = |value: &'static str| text(value).w_full().min_w(0.0).wrap().wrap_anywhere().align(direction);
        let authentication = (page == PaastaPage::Usage).then(|| {
            let caption = match (fa, auth_ready) {
                (true, true) => "ورود در مرورگر پاستاکلود",
                (true, false) => "ورود هنوز در دسترس نیست",
                (false, true) => "Sign in in the PaastaCloud browser",
                (false, false) => "Sign-in is not available yet",
            };
            opencode_ui::widgets::button(caption, rune_kit::ButtonVariant::Neutral)
                .disabled(!auth_ready)
                .on_press(start_usage_authentication)
                .build(&crate::palette::kit(p))
                .key("paasta-usage-start-authentication")
        });
        col().key(key).role("main").label(title).w_full().h_full().min_h(0.0)
            .fill(p.bg_base).scroll(rune::ScrollSpec { stick_bottom: false })
            .items_center().py(24.0).px(if size[0] < 560.0 { 14.0 } else { 28.0 })
            .child(col().w_full().max_w(920.0).min_w(0.0).gap(16.0)
                .child(line(title).role("heading").level(1).font(TextStyle::new(25.0, 550.0)).color(p.text))
                .child(col().w_full().gap(8.0).padding(14.0)
                    .child(line(lead).role("heading").level(2).font(TextStyle::new(17.0, 520.0)).color(p.text))
                    .child(line(message).role("status").font(TextStyle::new(14.0, 430.0)).color(p.muted))
                    .children(authentication)))
    })
}

`;
const oldEntry=(id,icon,label)=>`            .child(action_btn(p, "nav-paasta-${id}", &ic::${icon}, ${label}, false)
                .on_press(move |s: &mut App, tx: &mut Tx| run_paasta_hub(s, tx, "paasta-hub.${id}", ${label})))`;
const listEntries=String.raw`            .children(crate::paasta_brand::enabled().then(|| [
                action_btn(p, "nav-paasta-studio", &ic::MONITOR, studio_label, page == PaastaPage::Studio)
                    .on_press(|s: &mut App, tx: &mut Tx| open_paasta_page(s, tx, PaastaPage::Studio)),
                action_btn(p, "nav-paasta-teams", &ic::BRANCH, teams_label, page == PaastaPage::Teams)
                    .on_press(|s: &mut App, tx: &mut Tx| open_paasta_page(s, tx, PaastaPage::Teams)),
                action_btn(p, "nav-paasta-usage", &ic::MONITOR, usage_label, page == PaastaPage::Usage)
                    .on_press(|s: &mut App, tx: &mut Tx| open_paasta_page(s, tx, PaastaPage::Usage)),
                action_btn(p, "nav-paasta-settings", &ic::MONITOR, settings_label, settings_open)
                    .on_press(|s: &mut App, tx: &mut Tx| {
                        if !s.settings_open() {
                            s.open_settings_page(crate::settings::pages::Page::General, tx);
                        }
                    })
            ]).into_iter().flatten())`;
const oldActive="let auto_active = *s.route == Route::Automations && !s.settings_open();";
const oldOpen="let automations_open = *route == Route::Automations && !settings_open;";
const regionRef="crate::view::regions";
const none=regionRef+"::PaastaPage::None";
const hasNoPage=regionRef+"::paasta_page(s) == "+none;
const autoNoPage=" && "+hasNoPage;
export function transformPaastaNativePages(src){
 const out={...src};
 out.shell=one(src.shell,"mod regions;","pub(crate) mod regions;");
 out.shell=one(out.shell,"    automations_region, draft_region,","    paasta_utility_or_automations, draft_region,");
 out.shell=one(out.shell,"Route::Automations => automations_region(s, p, [panel_sz.0, panel_sz.1]),","Route::Automations => paasta_utility_or_automations(s, p, [panel_sz.0, panel_sz.1]),");
 out.regions=one(src.regions,"/// Top-level `Route::Automations` cached region.",region+"/// Top-level `Route::Automations` cached region.");
 out.nav=one(src.nav,oldActive,`use ${regionRef}::{PaastaPage, open_paasta_page, paasta_page};\n    let page = paasta_page(s);\n    let settings_open = s.settings_open();\n    let auto_active = *s.route == Route::Automations && !settings_open && page == PaastaPage::None;`);
 out.nav=one(out.nav,"        auto_active,\n    );","        auto_active,\n        page,\n        settings_open,\n    );");
 out.nav=one(out.nav,'        let new_btn = action_btn(p, "nav-new",','        let usage_label = if fa { "اشتراک و مصرف" } else { "Subscription and usage" };\n        let settings_label = t!("sidebar.settings");\n        let new_btn = action_btn(p, "nav-new",');
 out.nav=one(out.nav,oldEntry("studio","MONITOR","studio_label")+"\n"+oldEntry("teams","BRANCH","teams_label"),listEntries);
 const helper=/\nfn run_paasta_hub\([\s\S]*?\n}\r?\n(?=\r?\nfn action_btn\()/;
 const match=out.nav.match(helper);
 if(!match)throw Error("Pinned Rune old sidebar dispatch not found");
 out.nav=out.nav.replace(helper,"\n");
 out.sidebar=one(src.sidebar,oldOpen,oldOpen.slice(0,-1)+autoNoPage+";");
 out.titlebar=one(src.titlebar,"let auto_open = *route == Route::Automations && !settings_open;","let auto_open = *route == Route::Automations && !settings_open"+autoNoPage+";");
 out.automations=one(src.automations,"    if *s.route == Route::Automations {","    if *s.route == Route::Automations && "+hasNoPage+" {");
 for(const name of ["toggle","open"]){
   const start=`pub fn ${name}(s: &mut App, tx: &mut Tx) {\n    s.close_settings();`;
   if(name==="toggle")out.automations=one(out.automations,start,start+"\n    let from_paasta = !("+hasNoPage+");\n    "+regionRef+"::clear_paasta_page(s);").replace("if *s.route == Route::Automations && "+hasNoPage+" {","if *s.route == Route::Automations && !from_paasta {");
   else out.automations=one(out.automations,start,start+"\n    "+regionRef+"::clear_paasta_page(s);");
 }
 out.poll=one(src.poll,"let open = *s.route == Route::Automations && !s.settings_open();","let open = *s.route == Route::Automations && !s.settings_open()"+autoNoPage+";");
 out.poll=one(out.poll,"let shared_dir = if *s.route == Route::Automations {","let shared_dir = if *s.route == Route::Automations"+autoNoPage+" {");
 Object.assign(out,registerPaastaNativePageSlots(src.kernel,out.regions));
 return out;
}

export async function adaptPaastaNativePages(checkout,{apply=false}={}){
 if(typeof checkout!=="string"||!isAbsolute(checkout))throw Error("Absolute branded checkout required.");
 const root=await realpath(checkout);
 if(!/^paasta-rune-branded-[A-Za-z0-9-]+$/.test(basename(root)))throw Error("Refusing non-branded isolated checkout.");
 const files={}, input={};
 for(const [key,rel] of Object.entries(paths)){
   const path=join(root,"packages","desktop","apps","desktop","src",rel);
   const stat=await lstat(path);
   if(await realpath(path)!==path||!stat.isFile()||stat.isSymbolicLink())throw Error("Unexpected native page source path.");
   files[key]=path; input[key]=await readFile(path,"utf8");
 }
 const output=transformPaastaNativePages(input); // Verify every anchor before writing.
 if(apply)for(const key of Object.keys(files))await writeFile(files[key],output[key]);
 return {ok:true,applied:apply,files:Object.values(paths)};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [checkout,flag,...rest]=process.argv.slice(2);
 if(!checkout||rest.length||(flag!==undefined&&flag!=="--apply"))throw Error("usage: node apply-paasta-native-pages.mjs <isolated branded checkout> [--apply]");
 console.log(JSON.stringify(await adaptPaastaNativePages(checkout,{apply:flag==="--apply"})));
}
