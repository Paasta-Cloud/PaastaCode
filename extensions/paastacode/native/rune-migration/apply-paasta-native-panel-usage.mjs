import {lstat,readFile,realpath,writeFile} from "node:fs/promises";
import {basename,isAbsolute,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
const paths={worker:"paasta_panel_stdio.rs",control:"paasta_panel.rs",regions:"shell/view/regions.rs",sidebar:"shell/view/sidebar.rs"};
const opt='#[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]';
function one(source,anchor,replacement){
 const lf=source.replace(/\r\n/g,"\n");
 if(lf.split(anchor).length!==2)throw Error("Paasta read-only usage anchor mismatch: "+anchor.slice(0,100));
 const output=lf.replace(anchor,replacement);
 return source.includes("\r\n")?output.replace(/\n/g,"\r\n"):output;
}
export function attachPaastaPanelUsage(src){
 const out={...src};
 out.worker=one(src.worker,"const BOUND: usize = 512;","const BOUND: usize = 1024;");
 out.worker=one(out.worker,"    RefreshAccount,\n    Cancel,","    RefreshAccount,\n    RefreshUsage,\n    Cancel,");
 out.worker=one(out.worker,'            Self::RefreshAccount => "snapshot",','            Self::RefreshAccount => "snapshot",\n            Self::RefreshUsage => "usage",');
 out.worker=one(out.worker,"pub(crate) struct Reply {",[
   "pub(crate) struct Usage {",
   "    pub five_hour: bool,",
   "    pub burst: Option<(f64, f64)>,",
   "    pub week: Option<(f64, f64)>,",
   "}",
   "fn usage_projection(value: &serde_json::Value) -> Option<Usage> {",
   '    if value["dispatchEnabled"].as_bool() != Some(false) || value["walletFallback"].as_bool() != Some(false) { return None; }',
   "    let window = |v: &serde_json::Value| -> Option<(f64, f64)> {",
   '        if v["unit"].as_str() != Some("credits") { return None; }',
   '        let left = v["remaining"].as_f64()?;',
   '        let total = v["total"].as_f64()?;',
   "        (left.is_finite() && total.is_finite() && 0.0 <= left && left <= total && total <= 1_000_000_000.0).then_some((left,total))",
   "    };",
   '    let meta = &value["quotaMeta"];',
   '    let five_hour = meta["verifiedFiveHour"].as_bool()==Some(true) && meta["burstSeconds"].as_u64()==Some(18_000);',
   '    Some(Usage { five_hour, burst: window(&value["quota"]["burst"]), week: window(&value["quota"]["week"]) })',
   "}",
   "pub(crate) struct Reply {",
 ].join("\n"));
 out.worker=one(out.worker,"    pub account: Option<Account>,","    pub account: Option<Account>,\n    pub usage: Option<Usage>,");
 out.worker=one(out.worker,"            account,\n        };",[
   "            account,",
   '            usage: if matches!(action, Action::RefreshUsage) && status=="usage-ready" {',
   '                usage_projection(&value["usage"])',
   "            } else { None },",
   "        };",
 ].join("\n"));
 out.control=one(src.control,"fn control(s: &mut App, _: regions::PaastaUsageAction, tx: &mut Tx) {",[
   "pub(crate) fn controls(s: &App) -> u8 {",
   "    s.kernel.slots.try_get(&PANEL).and_then(Option::as_ref).map_or(0, |p| {",
   "        if !p.pipe.ready() || p.reply_by.is_some() || p.login_by.is_some() { return 0; }",
   "        match p.phase { 4 => 3, 2 | 5 => 1, _ => 0 }",
   "    })",
   "}",
   "pub(crate) fn refresh_snapshot(s: &mut App, tx: &mut Tx) {",
   "    if controls(s) & 1 == 0 { return; }",
   "    if let Some(p) = s.kernel.slots.try_get_mut(&PANEL).and_then(Option::as_mut) {",
   "        if send(p, Action::RefreshAccount, Instant::now()) {",
   "            tx.instant(); tx.wake_after(Duration::from_secs(30));",
   "        }",
   "    }",
   "}",
   "pub(crate) fn enable_existing_subscription(s: &mut App, tx: &mut Tx) {",
   "    if regions::paasta_page(s) != regions::PaastaPage::Usage || controls(s) & 2 == 0 { return; }",
   "    if let Some(p) = s.kernel.slots.try_get_mut(&PANEL).and_then(Option::as_mut) {",
   "        if send(p, Action::EnableSubscription, Instant::now()) {",
   "            p.phase = 6;",
   "            tx.instant(); tx.wake_after(Duration::from_secs(30));",
   "        }",
   "    }",
   "}",
   "fn control(s: &mut App, _: regions::PaastaUsageAction, tx: &mut Tx) {",
 ].join("\n"));
 out.control=one(out.control,"    let mut footer = None;","    let mut footer = None;\n    let mut credit = None;");
 out.control=one(out.control,"                footer = Some(snapshot);\n            }\n            Action::RefreshAccount => { footer = Some(None); }",[
   "                if snapshot.is_some() && p.phase == 2 { send(p, Action::RefreshUsage, now); }",
   "                footer = Some(snapshot);",
   "            }",
   "            Action::RefreshAccount => { footer = Some(None); }",
   "            Action::RefreshUsage => {",
   "                credit = Some(reply.usage.as_ref().map(|view| sidebar::PaastaSidebarCredit {",
   "                    burst_seconds: view.five_hour.then_some(18_000),",
   "                    burst: view.burst.map(|(remaining,total)| sidebar::PaastaCreditWindow { remaining,total }),",
   "                    week: view.week.map(|(remaining,total)| sidebar::PaastaCreditWindow { remaining,total }),",
   "                }));",
   "            }",
 ].join("\n"));
 out.control=one(out.control,"            Action::EnableSubscription | Action::Cancel => {}",[
   '            Action::EnableSubscription if reply.status == "subscription-configured" => {',
   "                p.phase = 5;",
   "                send(p, Action::RefreshAccount, now);",
   "            }",
   "            Action::EnableSubscription => { p.phase = 4; }",
   "            Action::Cancel => {}",
 ].join("\n"));
 out.control=one(out.control,"    if dead { *s.kernel.slots.get_mut(&PANEL) = None; }",[
   "    if let Some(view) = credit {",
   "        sidebar::set_paasta_sidebar_credit(s, view);",
   "        changed = true;",
   "    }",
   "    if dead { *s.kernel.slots.get_mut(&PANEL) = None; }",
 ].join("\n"));
 out.regions=one(src.regions,"    let inputs = (shell_region_stamp(p), page, size.map(f32::to_bits), auth_ready, panel_phase);",[
   "    "+opt,
   "    let panel_controls = if page == PaastaPage::Usage { crate::paasta_panel::controls(s) } else { 0 };",
   '    #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]',
   "    let panel_controls = 0u8;",
   "    let inputs = (shell_region_stamp(p), page, size.map(f32::to_bits), auth_ready, panel_phase, panel_controls);",
 ].join("\n"));
 out.regions=one(out.regions,'            (PaastaPage::Usage, 5, false) => "Sign-in verified; account details are not yet available.",',[
   '            (PaastaPage::Usage, 5, false) => "Sign-in verified; account details are not yet available.",',
   '            (PaastaPage::Usage, 6, true) => "در حال تنظیم دسترسی اشتراک فعلی؛ خرید یا شارژ انجام نمی‌شود.",',
   '            (PaastaPage::Usage, 6, false) => "Configuring access to the existing subscription; no purchase or top-up.",',
 ].join("\n"));
 out.regions=one(out.regions,"        col().key(key).role(\"main\").label(title).dir(direction).w_full().h_full().min_h(0.0)",[
   "        "+opt,
   "        let panel_actions = (page == PaastaPage::Usage && panel_controls != 0).then(|| {",
   '            let refresh = if fa { "تازه‌سازی اطلاعات حساب" } else { "Refresh account details" };',
   '            let enable = if fa { "اتصال اشتراک فعلی" } else { "Connect existing subscription" };',
   '            col().w_full().gap(8.0).children((panel_controls & 2 != 0).then(||',
   '                opencode_ui::widgets::button(enable, rune_kit::ButtonVariant::Neutral)',
   '                    .on_press(crate::paasta_panel::enable_existing_subscription).build(&crate::palette::kit(p))',
   '                    .key("paasta-enable-existing-subscription")))',
   '                .children((panel_controls & 1 != 0).then(||',
   '                opencode_ui::widgets::button(refresh, rune_kit::ButtonVariant::Neutral)',
   '                    .on_press(crate::paasta_panel::refresh_snapshot).build(&crate::palette::kit(p))',
   '                    .key("paasta-refresh-account-details")))',
   "        });",
   '        #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]',
   "        let panel_actions: Option<El> = None;",
   '        col().key(key).role("main").label(title).dir(direction).w_full().h_full().min_h(0.0)',
 ].join("\n"));
 out.regions=one(out.regions,"                    .children(authentication)))","                    .children(authentication)\n                    .children(panel_actions)))");
 out.sidebar=one(src.sidebar,"(s.kernel.slots.version(&PAASTA_SIDEBAR_ACCOUNT), crate::view::regions::paasta_usage_auth_ready(s)) } else { (0, false) }",
    "(s.kernel.slots.version(&PAASTA_SIDEBAR_ACCOUNT), crate::view::regions::paasta_usage_auth_ready(s), s.kernel.slots.version(&PAASTA_SIDEBAR_CREDIT)) } else { (0, false, 0) }");
 return out;
}
export async function adaptPaastaPanelUsage(checkout,{apply=false}={}){
 if(typeof checkout!=="string"||!isAbsolute(checkout))throw Error("Absolute branded checkout required.");
 const root=await realpath(checkout);
 if(!/^paasta-rune-branded-[A-Za-z0-9-]+$/.test(basename(root)))throw Error("Refusing non-branded isolated checkout.");
 const files={},input={};
 for(const [key,rel] of Object.entries(paths)){
   const path=join(root,"packages","desktop","apps","desktop","src",rel);
   const st=await lstat(path);
   if(await realpath(path)!==path||!st.isFile()||st.isSymbolicLink())throw Error("Unexpected native panel usage path.");
   files[key]=path;input[key]=await readFile(path,"utf8");
 }
 const output=attachPaastaPanelUsage(input);
 if(apply)for(const key of Object.keys(files))await writeFile(files[key],output[key]);
 return {ok:true,applied:apply,files:Object.values(paths)};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [checkout,flag,...rest]=process.argv.slice(2);
 if(!checkout||rest.length||(flag!==undefined&&flag!=="--apply"))throw Error("usage: node apply-paasta-native-panel-usage.mjs <isolated stage> [--apply]");
 console.log(JSON.stringify(await adaptPaastaPanelUsage(checkout,{apply:flag==="--apply"})));
}
