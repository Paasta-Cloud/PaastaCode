import {lstat,readFile,realpath,writeFile} from "node:fs/promises";
import {basename,isAbsolute,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
const paths={sidebar:"shell/view/sidebar.rs",kernel:"kernel.rs"};
function one(source,anchor,replacement){
 const lf=source.replace(/\r\n/g,"\n");
 if(lf.split(anchor).length!==2)throw Error("Paasta quota source anchor mismatch: "+anchor.slice(0,100));
 const output=lf.replace(anchor,replacement);
 return source.includes("\r\n")?output.replace(/\n/g,"\r\n"):output;
}
const quota=String.raw`
#[derive(Default, Clone, Copy)]
pub(crate) struct PaastaSidebarCredit {
    pub(crate) burst_seconds: Option<u32>,
    pub(crate) burst: Option<PaastaCreditWindow>,
    pub(crate) week: Option<PaastaCreditWindow>,
}
#[derive(Clone, Copy)]
pub(crate) struct PaastaCreditWindow { pub(crate) remaining: f64, pub(crate) total: f64 }
impl PaastaCreditWindow {
    fn valid(&self) -> bool {
        self.remaining.is_finite() && self.total.is_finite() &&
            self.remaining >= 0.0 && self.total >= self.remaining && self.total <= 1_000_000_000.0
    }
}
#[derive(Default)]
pub(crate) struct PaastaSidebarCreditState {
    credit: Option<PaastaSidebarCredit>,
    expanded: bool,
}
pub(crate) static PAASTA_SIDEBAR_CREDIT: opencode_kernel::Slot<PaastaSidebarCreditState> = opencode_kernel::Slot::new();

// Incoming credits are a current-window authenticated Subscription projection, never the wallet.
#[allow(dead_code)]
pub(crate) fn set_paasta_sidebar_credit(s: &mut App, credit: Option<PaastaSidebarCredit>) {
    if let Some(slot) = s.kernel.slots.try_get_mut(&PAASTA_SIDEBAR_CREDIT) {
        if credit.is_none() { slot.expanded = false; }
        slot.credit = credit.map(|view| PaastaSidebarCredit {
            burst_seconds: view.burst_seconds.filter(|v| *v == 18_000),
            burst: view.burst.filter(PaastaCreditWindow::valid),
            week: view.week.filter(PaastaCreditWindow::valid),
        });
    }
}
fn toggle_paasta_week_credit(s: &mut App, tx: &mut Tx) {
    if let Some(slot) = s.kernel.slots.try_get_mut(&PAASTA_SIDEBAR_CREDIT) {
        slot.expanded = !slot.expanded;
        tx.instant();
    }
}
fn format_paasta_credit(value: f64) -> String {
    if value > 0.0 && value < 0.01 { return "<0.01".to_owned(); }
    let raw = format!("{value:.2}");
    let (whole, fractional) = raw.split_once('.').unwrap_or((&raw, "00"));
    let whole = whole.parse::<u64>().map(paasta_wallet_amount).unwrap_or_else(|_| whole.to_owned());
    let fractional = fractional.trim_end_matches('0');
    if fractional.is_empty() { whole } else { format!("{whole}.{fractional}") }
}
fn paasta_sidebar_credit_view(s: &App, p: &Pal) -> El {
    let (credit, expanded) = s.kernel.slots.try_get(&PAASTA_SIDEBAR_CREDIT)
        .map_or((None, false), |st| (st.credit, st.expanded));
    let credit = paasta_account_snapshot(s).is_some().then_some(credit).flatten().unwrap_or_default();
    let fa = opencode_i18n::locale().id() == "fa";
    let d = crate::view::ui_direction();
    let local = |persian: &'static str, english: &'static str| if fa { persian } else { english };
    let choose = if credit.burst_seconds == Some(18_000) {
        local("اعتبار ۵ ساعته","5-hour credits")
    } else {
        local("اعتبار کوتاه‌مدت","Short-window credits")
    };
    let quota_line = |label: &str, window: Option<PaastaCreditWindow>| {
        let detail = window.map_or_else(|| local("در دسترس نیست","Unavailable").to_owned(), |value| {
            let remaining = format_paasta_credit(value.remaining);
            let total = format_paasta_credit(value.total);
            if fa { format!("{remaining} از {total} اعتبار") } else { format!("{remaining} of {total} credits left") }
        });
        text(format!("{label}: {detail}")).w_full().min_w(0.0).wrap().wrap_anywhere()
            .dir(d).align(Align::Start).font(TextStyle::new(12.0,480.0)).color(p.muted)
    };
    let (caption, arrow) = if expanded {
        (local("پنهان کردن اعتبار هفتگی","Hide weekly credit"), &ic::OUTLINE_CHEVRON_DOWN)
    } else {
        (local("نمایش اعتبار هفتگی","Show weekly credit"), &ic::OUTLINE_CHEVRON_RIGHT)
    };
    let toggle = row().key("paasta-credit-week-toggle").role("button").label(caption).help(caption)
        .size(26.0,26.0).radius(5.0).center().focus_inset(p).hover(p.hover).press(p.pressed)
        .child(icon(arrow, 14.0).color(p.muted).mirror_in_rtl())
        .on_press(toggle_paasta_week_credit);
    col().key("paasta-sidebar-credit").dir(d).w_full().min_w(0.0).mt(5.0).px(6.0).gap(3.0)
        .child(row().w_full().min_w(0.0).gap(4.0).center_y()
            .child(col().grow(1.0).min_w(0.0).child(quota_line(choose,credit.burst))).child(toggle))
        .children(expanded.then(|| quota_line(local("اعتبار هفتگی","Weekly credits"),credit.week).key("paasta-credit-week-row")))
}

`;
export function transformPaastaNativeCreditFooter(src){
 const out={...src};
 const anchor='        .children(crate::paasta_brand::enabled().then(|| paasta_account_footer(s, p)))';
 out.sidebar=one(src.sidebar,anchor,'        .children(crate::paasta_brand::enabled().then(|| paasta_sidebar_credit_view(s, p)))\n'+anchor);
 out.sidebar=one(out.sidebar,'fn paasta_account_footer(s: &App, p: &Pal) -> El {',quota+'fn paasta_account_footer(s: &App, p: &Pal) -> El {');
 const clear='pub(crate) fn set_paasta_sidebar_account_snapshot(s: &mut App, account: Option<PaastaSidebarAccount>) {';
 out.sidebar=one(out.sidebar,clear,clear+'\n    if account.is_none() { set_paasta_sidebar_credit(s, None); }');
 const reg="        crate::shell::view::sidebar::PAASTA_SIDEBAR_ACCOUNT,";
 out.kernel=one(src.kernel,reg,reg+"\n        crate::shell::view::sidebar::PAASTA_SIDEBAR_CREDIT,");
 return out;
}
export async function adaptPaastaNativeCreditFooter(checkout,{apply=false}={}){
 if(typeof checkout!=="string"||!isAbsolute(checkout))throw Error("Absolute branded checkout required.");
 const root=await realpath(checkout);
 if(!/^paasta-rune-branded-[A-Za-z0-9-]+$/.test(basename(root)))throw Error("Refusing non-branded isolated checkout.");
 const files={},input={};
 for(const [key,rel] of Object.entries(paths)){
   const path=join(root,"packages","desktop","apps","desktop","src",rel);
   const st=await lstat(path);
   if(await realpath(path)!==path||!st.isFile()||st.isSymbolicLink())throw Error("Unexpected native credit source path.");
   files[key]=path;input[key]=await readFile(path,"utf8");
 }
 const output=transformPaastaNativeCreditFooter(input);
 if(apply)for(const key of Object.keys(files))await writeFile(files[key],output[key]);
 return {ok:true,applied:apply,files:Object.values(paths)};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [checkout,flag,...rest]=process.argv.slice(2);
 if(!checkout||rest.length||(flag!==undefined&&flag!=="--apply"))throw Error("usage: node apply-paasta-native-credit-footer.mjs <isolated branded checkout> [--apply]");
 console.log(JSON.stringify(await adaptPaastaNativeCreditFooter(checkout,{apply:flag==="--apply"})));
}
