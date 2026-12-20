import {lstat,readFile,realpath,writeFile} from "node:fs/promises";
import {basename,isAbsolute,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
const paths={nav:"shell/navigation/list.rs",sidebar:"shell/view/sidebar.rs",titlebar:"shell/view/titlebar.rs",
 home:"shell/view/home/projects.rs",regions:"shell/view/regions.rs",brand:"paasta_brand.rs",kernel:"kernel.rs"};
function one(source,anchor,replacement){
 const lf=source.replace(/\r\n/g,"\n");
 if(lf.split(anchor).length!==2)throw Error("PaastaCloud native source anchor mismatch: "+anchor.slice(0,100));
 const output=lf.replace(anchor,replacement);
 return source.includes("\r\n")?output.replace(/\n/g,"\r\n"):output;
}
const cloud=String.raw`
#[derive(Clone, Copy, PartialEq, Eq, Hash, Default)]
#[allow(dead_code)]
pub(crate) enum PaastaCloudAccess { #[default] AccountRequired, Unavailable, Ready }

// Publish only the already verified active window's cloud-read binding; an AI API key or user
// session alone is not proof of cloud project access. Clear this value on account/tenant switch.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Default)]
pub(crate) struct PaastaCloudSnapshot {
    pub(crate) access: PaastaCloudAccess,
    pub(crate) project_count: Option<u16>,
    pub(crate) deployment_count: Option<u16>,
}
pub(crate) static PAASTA_CLOUD_SNAPSHOT: opencode_kernel::Slot<PaastaCloudSnapshot> = opencode_kernel::Slot::new();
#[allow(dead_code)]
pub(crate) fn set_paasta_cloud_snapshot(s: &mut App, view: PaastaCloudSnapshot) {
    if let Some(slot) = s.kernel.slots.try_get_mut(&PAASTA_CLOUD_SNAPSHOT) {
        *slot = if view.access == PaastaCloudAccess::Ready {
            PaastaCloudSnapshot { project_count:view.project_count.filter(|v| *v<=100),
                deployment_count:view.deployment_count.filter(|v| *v<=100), ..view }
        } else {
            PaastaCloudSnapshot { access:view.access, ..PaastaCloudSnapshot::default() }
        };
    }
}

pub(crate) fn paasta_cloud_label() -> &'static str {
    if opencode_i18n::locale().id() == "fa" { "پاستاکلود" } else { "PaastaCloud" }
}
pub(crate) fn paasta_cloud_nav(p: &Pal, key: &'static str, active: bool, icon_only: bool) -> El {
    let label = paasta_cloud_label();
    let ink = if active { p.text } else { p.faint };
    let mark = crate::paasta_brand::logo_view(16.0).unwrap_or_else(|| icon(&ic::GLOBE,16.0).color(ink));
    let button = row().key(key).role("button").label(label).h(28.0).radius(6.0).gap(8.0)
        .dir(ui_direction()).focus_inset(p).hover(p.hover).press(p.pressed).center_y().child(mark)
        .on_press(|s: &mut App, tx: &mut Tx| open_paasta_page(s, tx, PaastaPage::Cloud));
    let button = if icon_only { button.w(36.0).justify_center().help(label) }
        else { button.w_full().min_w(0.0).px(8.0).child(text(label).font(TextStyle::new(13.0,440.0)).color(ink).truncate().shrink()) };
    if active { button.fill(p.pressed) } else { button }
}
fn paasta_cloud_page(s: &App, p: &Pal, size: [f32;2]) -> El {
    let snapshot = s.kernel.slots.try_get(&PAASTA_CLOUD_SNAPSHOT).copied().unwrap_or_default();
    let inputs = (shell_region_stamp(p), snapshot, size.map(f32::to_bits));
    rune::region_with("paasta-cloud-panel", inputs, || {
        let fa = opencode_i18n::locale().id() == "fa";
        let d = ui_direction();
        let label = paasta_cloud_label();
        let line = |value: String| text(value).dir(d).align(Align::Start).w_full().min_w(0.0).wrap().wrap_anywhere();
        let local = |persian: &'static str, english: &'static str| if fa { persian } else { english };
        let status = match snapshot.access {
            PaastaCloudAccess::AccountRequired => local("برای مشاهدهٔ منابع به اتصال پاستاکلود نیاز است.", "Connect PaastaCloud to view cloud resources."),
            PaastaCloudAccess::Unavailable => local("دادهٔ پاستاکلود در دسترس نیست.", "PaastaCloud data is unavailable."),
            PaastaCloudAccess::Ready => local("اطلاعات تأییدشده فقط خواندنی است.", "Verified information is read-only."),
        };
        let projects = match snapshot.project_count {
            Some(n) if snapshot.access == PaastaCloudAccess::Ready => format!("{}: {n}", local("پروژه‌ها","Projects")),
            _ => local("فهرست پروژه‌ها هنوز در دسترس نیست.","Project list is not available yet.").to_owned(),
        };
        let deployments = match snapshot.deployment_count {
            Some(n) if snapshot.access == PaastaCloudAccess::Ready => format!("{}: {n}", local("انتشارهای پروژهٔ انتخابی","Deployments for selected project")),
            _ => local("تاریخچهٔ انتشار هنوز در دسترس نیست.","Deployment history is not available yet.").to_owned(),
        };
        let cards = [
            ("deploy", local("انتشار، GitHub و Compose","Deploy, GitHub and Compose"),
              format!("{projects} · {deployments}\n{}", local("انتشار، GitHub و اجرای Compose از این صفحه فعال نیست.", "Deployment, GitHub and Compose actions are not enabled here."))),
            ("storage", local("داده و فضای ذخیره‌سازی","Data and storage"),
              local("پایگاه داده، دیسک و پشتیبان در این نسخه متصل نیستند.","Databases, volumes and backups are not connected in this build.").to_owned()),
            ("network", local("دامنه‌ها و شبکه","Domains and network"),
              local("دامنه، DNS و شبکهٔ توزیع در این نسخه متصل نیستند.","Domains, DNS and CDN are not connected in this build.").to_owned()),
            ("operations", local("عملیات","Operations"),
              local("لاگ، پایش و تغییر سرویس از این صفحه فعال نیست.","Logs, monitoring and service changes are not enabled here.").to_owned()),
            ("billing", local("صورتحساب و پاداش‌ها","Billing and rewards"),
              local("صورتحساب و پاداش هنوز در این صفحه در دسترس نیست.","Billing and rewards are not available in this page yet.").to_owned()),
        ];
        let card = |key, title: &'static str, summary: String| col().key(key).w_full().min_w(0.0).padding(10.0).gap(5.0)
            .child(line(title.to_owned()).role("heading").level(2).font(TextStyle::new(17.0,520.0)).color(p.text))
            .child(line(summary).font(TextStyle::new(14.0,430.0)).color(p.muted));
        let usage = opencode_ui::widgets::button(local("اشتراک و مصرف مدل‌ها","Model subscription and usage"), rune_kit::ButtonVariant::Neutral)
            .on_press(|s:&mut App, tx:&mut Tx| open_paasta_page(s,tx,PaastaPage::Usage))
            .build(&crate::palette::kit(p)).key("paasta-cloud-go-usage");
        col().key("paasta-cloud-page").role("main").label(label).dir(d).w_full().h_full().min_h(0.0)
            .fill(p.bg_base).scroll(rune::ScrollSpec { stick_bottom:false }).items_center()
            .py(24.0).px(if size[0] < 560.0 { 14.0 } else { 28.0 })
            .child(col().w_full().max_w(920.0).min_w(0.0).gap(10.0)
                .child(line(label.to_owned()).role("heading").level(1).font(TextStyle::new(25.0,550.0)).color(p.text))
                .child(line(status.to_owned()).role("status").font(TextStyle::new(14.0,430.0)).color(p.muted))
                .children(cards.into_iter().map(|(key,title,summary)| card(key,title,summary)))
                .child(card("cloud-ai",local("هوش مصنوعی","AI"),local("سهمیه و مصرف مدل‌ها را در صفحهٔ جداگانه ببینید.","Open the separate page for model allowance and usage.").to_owned()).child(usage)))
    })
}

`;
export function transformPaastaNativeCloud(src){
 const out={...src};
 out.brand=one(src.brand,"fn logo_view(size: f32) -> Option<El> {","pub(crate) fn logo_view(size: f32) -> Option<El> {");
 out.regions=one(src.regions,"    Teams,\n    Usage,\n}","    Teams,\n    Usage,\n    Cloud,\n}");
 out.regions=one(out.regions,'    let auth_ready = page == PaastaPage::Usage && paasta_usage_auth_ready(s);',
  '    if page == PaastaPage::Cloud { return paasta_cloud_page(s,p,size); }\n    let auth_ready = page == PaastaPage::Usage && paasta_usage_auth_ready(s);');
 out.regions=one(out.regions,'(PaastaPage::None, _) => unreachable!(),','(PaastaPage::None | PaastaPage::Cloud, _) => unreachable!(),');
 out.regions=one(out.regions,"/// Top-level `Route::Automations` cached region.",cloud+"/// Top-level `Route::Automations` cached region.");
 const anchor="        crate::shell::view::regions::PAASTA_USAGE_CONTROLLER,";
 out.kernel=one(src.kernel,anchor,anchor+"\n        crate::shell::view::regions::PAASTA_CLOUD_SNAPSHOT,");
 out.nav=one(src.nav,
  '            .child(automations.on_press(|s: &mut App, tx: &mut Tx| crate::automations::toggle(s, tx)))',
  '            .child(if crate::paasta_brand::enabled() {\n                crate::view::regions::paasta_cloud_nav(p, "nav-paasta-cloud", page == PaastaPage::Cloud, false)\n            } else { automations.on_press(|s: &mut App, tx: &mut Tx| crate::automations::toggle(s, tx)) })');
 out.sidebar=one(src.sidebar,"(home, automations_open, settings_open),","(home, automations_open, settings_open, crate::view::regions::paasta_page(s)),");
 out.sidebar=one(out.sidebar,".children(actions(p, home, automations_open))",".children(actions(p, home, automations_open, crate::view::regions::paasta_page(s) == crate::view::regions::PaastaPage::Cloud))");
 out.sidebar=one(out.sidebar,"fn actions(p: &Pal, home: bool, automations_open: bool) -> Vec<El> {",
  "fn actions(p: &Pal, home: bool, automations_open: bool, cloud_open: bool) -> Vec<El> {");
 out.sidebar=one(out.sidebar,"    vec![new, home, search, automations]",
  '    let utility = if crate::paasta_brand::enabled() {\n        crate::view::regions::paasta_cloud_nav(p, "vertical-tabs-paasta-cloud", cloud_open, false)\n            .matched(super::titlebar::NAV_AUTOMATIONS).matched_crop().motion(GLIDE)\n    } else { automations };\n    vec![new, home, search, utility]');
 out.titlebar=one(src.titlebar,"        auto_open,\n    );","        auto_open,\n        crate::view::regions::paasta_page(s),\n    );");
 out.titlebar=one(out.titlebar,"            .child(automations_button(p, auto_open))",
  '            .child(if crate::paasta_brand::enabled() {\n                crate::view::regions::paasta_cloud_nav(p, "titlebar-paasta-cloud", crate::view::regions::paasta_page(s) == crate::view::regions::PaastaPage::Cloud, true)\n                    .matched(NAV_AUTOMATIONS).matched_crop().motion(GLIDE)\n            } else { automations_button(p, auto_open) })');
 out.home=one(src.home,'    let automations = nav_row(p, "home-automations", &crate::automations::CLOCK, t!("automations.title"))\n        .on_press(|s: &mut App, tx: &mut Tx| crate::automations::open(s, tx));',
  '    let automations = if crate::paasta_brand::enabled() {\n        let button = crate::view::regions::paasta_cloud_nav(p, "home-paasta-cloud", false, false);\n        if stacked { button } else { button.w(128.0) }\n    } else { nav_row(p, "home-automations", &crate::automations::CLOCK, t!("automations.title"))\n        .on_press(|s: &mut App, tx: &mut Tx| crate::automations::open(s, tx)) };');
 return out;
}
export async function adaptPaastaNativeCloud(checkout,{apply=false}={}){
 if(typeof checkout!=="string"||!isAbsolute(checkout))throw Error("Absolute branded checkout required.");
 const root=await realpath(checkout);
 if(!/^paasta-rune-branded-[A-Za-z0-9-]+$/.test(basename(root)))throw Error("Refusing non-branded isolated checkout.");
 const files={},input={};
 for(const [key,rel] of Object.entries(paths)){
   const path=join(root,"packages","desktop","apps","desktop","src",rel);
   const st=await lstat(path);
   if(await realpath(path)!==path||!st.isFile()||st.isSymbolicLink())throw Error("Unexpected native cloud source path.");
   files[key]=path;input[key]=await readFile(path,"utf8");
 }
 const output=transformPaastaNativeCloud(input);
 if(apply)for(const key of Object.keys(files))await writeFile(files[key],output[key]);
 return {ok:true,applied:apply,files:Object.values(paths)};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [checkout,flag,...rest]=process.argv.slice(2);
 if(!checkout||rest.length||(flag!==undefined&&flag!=="--apply"))throw Error("usage: node apply-paasta-native-cloud-page.mjs <isolated branded checkout> [--apply]");
 console.log(JSON.stringify(await adaptPaastaNativeCloud(checkout,{apply:flag==="--apply"})));
}
