//! Top-level shell cached regions (`sidebar`, `home`, `draft`, `automations`, `settings`) and
//! main-column pinning helpers, extracted from `shell/view/mod.rs` to keep the root shell file
//! well under the file-size cap.

use super::*;

/// The sidebar as a region: a keystroke elsewhere builds none of it. Everything it shows is
/// `Tracked` state it reads, but the palette, the chrome, the language (its direction) and the
/// plugins' sidebar items and measured scrollbar gutters, which are shared with its inner regions.
pub(super) fn sidebar_region(s: &App, p: &Pal) -> El {
    let perf_spans = crate::shell::perf::active_span_handle(s);
    crate::shell::perf::spans::record_opt(
        perf_spans.as_ref(),
        crate::shell::perf::spans::VIEW_SIDEBAR,
        Some("view.sidebar"),
        || {
            let inputs = sidebar::region_inputs(s, p);
            rune::region_with("sidebar", inputs, || sidebar(s, p))
        },
    )
}

pub(super) fn pin_to_main(
    s: &App,
    node: El,
    live_resize: bool,
    measured_w: f32,
    sidebar_w: f32,
    top: Option<f32>,
    bottom: f32,
) -> El {
    if sidebar::docked_flight(s) && measured_w > 0.0 {
        let lv = s.kernel.slots.untracked(&sidebar::SIDEBAR_LIVE);
        // The window can resize while the cached sidebar never rebuilds. Seed the
        // outgoing geometry until its layout callback starts all tracks together.
        if sidebar::dock_arming(s) {
            let from = if *s.sidebar_open { 0.0 } else { sidebar_w };
            lv.bottom_dock_w.snap((measured_w - from).max(0.0));
        } else {
            lv.bottom_dock_w.set((measured_w - s.sidebar_shown_w()).max(0.0));
        }
        node.pin(None, top, Some(0.0), Some(bottom)).live_width(lv.bottom_dock_w.smooth(sidebar::SIDEBAR_SPRING))
    } else if live_resize {
        let dock_w = (measured_w - sidebar_w).max(0.0);
        let lv = s.kernel.slots.untracked(&sidebar::SIDEBAR_LIVE);
        lv.bottom_dock_w.snap(dock_w);
        node.pin(None, top, Some(0.0), Some(bottom)).w(dock_w).live_width(&lv.bottom_dock_w)
    } else {
        node.pin(Some(s.sidebar_shown_w()), top, Some(0.0), Some(bottom))
    }
}

/// Untracked inputs shared across top-level shell panel cached regions.
pub(super) fn shell_region_stamp(p: &Pal) -> impl std::hash::Hash {
    (
        (p.theme, p.generation, p.dark, p.readable, opencode_ui::readability::stamp()),
        opencode_i18n::locale().id(),
        chrome(),
        (
            session_view::scroller::device_scale().to_bits(),
            session_view::style::hover_none(),
            session_view::style::touch_controls(),
        ),
        crate::keymap::overrides::version(),
        (
            crate::servers::version(),
            crate::servers::runtime::version(),
            crate::servers::health::version(),
            crate::servers::runtime::sidecar_stamp(),
        ),
    )
}

pub(super) fn project_servers_stamp() -> impl std::hash::Hash {
    (crate::plugin_host::server_sources::version(), opencode_kit::model::project_sandboxes_version())
}

/// Top-level Home cached region (tracks all `Tracked` / `StateSlots` reads automatically).
pub(super) fn home_region(s: &App, p: &Pal, panel_sz: [f32; 2], win_sz: [f32; 2]) -> El {
    let inputs = (
        home::shared_stamp(s, p),
        [panel_sz[0].to_bits(), panel_sz[1].to_bits(), win_sz[0].to_bits(), win_sz[1].to_bits()],
        s.effective_zoom().to_bits(),
        session_view::scroller::gutter("home") > 0.0,
    );
    rune::region_with("home-region", inputs, || {
        col().key("home-region").grow(1.0).w_full().min_h(0.0).child(home(s, p, panel_sz, win_sz))
    })
}

/// Top-level `Route::Draft` cached region.
pub(super) fn draft_region(s: &App, p: &Pal, panel_sz: (f32, f32)) -> El {
    let inputs = (
        draft::composer_stamp(s, p),
        [panel_sz.0.to_bits(), panel_sz.1.to_bits()],
        crate::plugin_host::ui::slots::slot_surfaces_version(s, opencode_plugin_spec::SlotName::NewSessionComposerAfter),
        crate::plugin_host::ui::slots::slot_surfaces_version(s, opencode_plugin_spec::SlotName::ComposerBefore),
    );
    let page = rune::region_with("draft", inputs, || draft_page(s, p, panel_sz));
    if *s.diag.debug {
        col()
            .key("draft-debug-wrap")
            .paint_order(-1)
            .transition(rune::Transition::none())
            .grow(1.0)
            .w_full()
            .min_h(0.0)
            .child(page)
            .child(status_bar(s, p, None))
    } else {
        page
    }
}


// Paasta utility surfaces reuse the ordinary main panel, not the plugin dialog layer.
// Keep their transient selection per App window and out of restored session routes.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Default)]
pub(crate) enum PaastaPage {
    #[default]
    None,
    Studio,
    Teams,
    Usage,
    Cloud,
}
pub(crate) static PAASTA_PAGE: opencode_kernel::Slot<PaastaPage> = opencode_kernel::Slot::new();
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum PaastaUsageAction { StartAuthentication }
pub(crate) type PaastaUsageController = fn(&mut App, PaastaUsageAction, &mut Tx);
pub(crate) static PAASTA_USAGE_CONTROLLER: opencode_kernel::Slot<Option<PaastaUsageController>> = opencode_kernel::Slot::new();

// The native application may install a trusted account controller for this window later.
#[allow(dead_code)]
pub(crate) fn set_paasta_usage_controller(s: &mut App, controller: Option<PaastaUsageController>) {
    *s.kernel.slots.get_mut(&PAASTA_USAGE_CONTROLLER) = controller;
}

pub(crate) fn paasta_usage_auth_ready(s: &App) -> bool {
    crate::paasta_brand::enabled()
        && s.kernel.slots.try_get(&PAASTA_USAGE_CONTROLLER).is_some_and(Option::is_some)
}
pub(crate) fn start_usage_authentication(s: &mut App, tx: &mut Tx) {
    if !paasta_usage_auth_ready(s) { return; }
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
    if page == PaastaPage::None || page == PaastaPage::Studio {
        return automations_region(s, p, size);
    }
    if page == PaastaPage::Cloud { return paasta_cloud_page(s,p,size); }
    #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
    if page == PaastaPage::Teams { return crate::paasta_teams::view(s, p, size); }
    let auth_ready = page == PaastaPage::Usage && paasta_usage_auth_ready(s);
    #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
    let panel_phase = if page == PaastaPage::Usage { crate::paasta_panel::phase(s) } else { 0 };
    #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]
    let panel_phase = 0u8;
    #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
    let panel_controls = if page == PaastaPage::Usage { crate::paasta_panel::controls(s) } else { 0 };
    #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]
    let panel_controls = 0u8;
    let account_ver = if page == PaastaPage::Usage { s.kernel.slots.version(&super::sidebar::PAASTA_SIDEBAR_ACCOUNT) } else { 0 };
    let credit_ver = if page == PaastaPage::Usage { s.kernel.slots.version(&super::sidebar::PAASTA_SIDEBAR_CREDIT) } else { 0 };
    let inputs = (shell_region_stamp(p), page, size.map(f32::to_bits), auth_ready, panel_phase, panel_controls, account_ver, credit_ver);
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
            (PaastaPage::None | PaastaPage::Cloud, _) => unreachable!(),
        };
        let message = match (page, panel_phase, fa) {
            (PaastaPage::Usage, 1, true) => "ورود را در مرورگر پاستا کامل کنید.",
            (PaastaPage::Usage, 1, false) => "Complete sign-in in the Paasta browser.",
            (PaastaPage::Usage, 2, true) => "حساب پاستا تأیید شد. اطلاعات حساب در پایین نوار کناری نمایش داده می‌شود.",
            (PaastaPage::Usage, 2, false) => "Paasta account verified. Account details are shown in the sidebar.",
            (PaastaPage::Usage, 3, true) => "ورود کامل نشد. در صورت فعال بودن دکمه، دوباره تلاش کنید.",
            (PaastaPage::Usage, 3, false) => "Sign-in did not complete. Try again if the button is available.",
            (PaastaPage::Usage, 4, true) => "ورود تأیید شد، اما اتصال اشتراک برای مدل‌ها هنوز تنظیم نشده است.",
            (PaastaPage::Usage, 4, false) => "Signed in. Connect an existing subscription only after eligibility is verified.",
            (PaastaPage::Usage, 5, true) => "ورود تأیید شد؛ جزئیات حساب هنوز در دسترس نیست.",
            (PaastaPage::Usage, 5, false) => "Sign-in verified; account details are not yet available.",
            (PaastaPage::Usage, 6, true) => "در حال تنظیم دسترسی اشتراک فعلی؛ خرید یا شارژ انجام نمی‌شود.",
            (PaastaPage::Usage, 6, false) => "Configuring access to the existing subscription; no purchase or top-up.",
            (PaastaPage::Usage, 7, true) => "نتیجهٔ اتصال هنوز تأیید نشده. درخواست تکرار نمی‌شود؛ اگر دکمه در دسترس است فقط وضعیت را بررسی کنید.",
            (PaastaPage::Usage, 7, false) => "Connection outcome is unverified. It will not be retried; check status if the button is available.",
            (PaastaPage::Usage, 8, true) => "تأیید وضعیت اشتراک کامل نشد. ورود حساب شما حفظ شده است.",
            (PaastaPage::Usage, 8, false) => "Subscription status could not be verified. Your sign-in is unchanged.",
            (PaastaPage::Usage, 9, true) => "اتصال به اشتراک موجود تأیید شد. سهمیهٔ در دسترس در نوار کناری نمایش داده می‌شود.",
            (PaastaPage::Usage, 9, false) => "Access to the existing subscription is verified. Available quota appears in the sidebar.",
            _ => message,
        };
        let direction = ui_direction();
        // Rune alignment is logical: Start is the right edge of an explicitly RTL paragraph.
        let line = |value: &'static str| text(value).dir(direction).w_full().min_w(0.0).wrap().wrap_anywhere().align(Align::Start);
        let authentication = (page == PaastaPage::Usage && matches!(panel_phase, 0 | 1 | 3)).then(|| {
            #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
            let pipe_dead = crate::paasta_panel::is_disconnected(s);
            #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]
            let pipe_dead = false;
            if !auth_ready && pipe_dead {
                let caption = if fa { "تلاش مجدد برای اتصال حساب" } else { "Retry account connection" };
                return opencode_ui::widgets::button(caption, rune_kit::ButtonVariant::Neutral)
                    .on_press(|s: &mut App, tx: &mut Tx| {
                        #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
                        crate::paasta_panel::retry_connection(s, tx);
                        #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]
                        let _ = (s, tx);
                    })
                    .build(&crate::palette::kit(p))
                    .key("paasta-usage-retry-connection");
            }
            if panel_phase == 1 {
                let mut wait_row = row().dir(direction).gap(8.0).wrap();
                wait_row = wait_row.child(
                    opencode_ui::widgets::button(
                        if fa { "باز کردن دوبارهٔ مرورگر" } else { "Reopen browser" },
                        rune_kit::ButtonVariant::Neutral,
                    )
                    .on_press(|_s: &mut App, _tx: &mut Tx| {
                        #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
                        crate::paasta_direct_auth::reopen_last_verify_url();
                    })
                    .build(&crate::palette::kit(p))
                    .key("paasta-usage-reopen-browser"),
                );
                wait_row = wait_row.child(
                    opencode_ui::widgets::button(
                        if fa { "کپی لینک ورود" } else { "Copy sign-in link" },
                        rune_kit::ButtonVariant::Neutral,
                    )
                    .on_press(|s: &mut App, tx: &mut Tx| {
                        #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
                        if let Some(url) = crate::paasta_direct_auth::last_verify_url() {
                            tx.copy(url);
                            let fa = opencode_i18n::locale().id() == "fa";
                            crate::status_toast::say(
                                s,
                                if fa { "لینک ورود کپی شد" } else { "Sign-in link copied" },
                                if fa { "در مرورگر دلخواه باز کنید." } else { "Open it in any browser to finish signing in." },
                            );
                        }
                        #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]
                        let _ = (s, tx);
                    })
                    .build(&crate::palette::kit(p))
                    .key("paasta-usage-copy-login-url"),
                );
                return col().w_full().gap(8.0)
                    .child(opencode_ui::widgets::button(
                        if fa { "در انتظار تأیید ورود در مرورگر..." } else { "Waiting for browser sign-in..." },
                        rune_kit::ButtonVariant::Neutral,
                    ).disabled(true).build(&crate::palette::kit(p)).key("paasta-usage-start-authentication"))
                    .child(wait_row)
                    .key("paasta-usage-waiting-box");
            }
            let caption = match (fa, panel_phase, auth_ready) {
                (true, 1, _) => "در انتظار تأیید ورود در مرورگر...",
                (false, 1, _) => "Waiting for browser sign-in...",
                (true, _, true) => "ورود در مرورگر پاستاکلود",
                (true, _, false) => "در حال بررسی وضعیت حساب...",
                (false, _, true) => "Sign in in the PaastaCloud browser",
                (false, _, false) => "Checking account status...",
            };
            opencode_ui::widgets::button(caption, rune_kit::ButtonVariant::Neutral)
                .disabled(!auth_ready)
                .on_press(start_usage_authentication)
                .build(&crate::palette::kit(p))
                .key("paasta-usage-start-authentication")
        });
        #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
        let panel_actions = (page == PaastaPage::Usage).then(|| {
            let signed_in = super::sidebar::paasta_account_snapshot(s).is_some();
            let refresh = if fa { "بررسی وضعیت اشتراک" } else { "Check subscription status" };
            let enable = if fa { "اتصال اشتراک فعلی" } else { "Connect existing subscription" };
            let sign_out_lbl = if fa { "خروج از حساب" } else { "Sign out" };
            let onboarding_lbl = if fa { "راه‌اندازی اولیه" } else { "First-run setup" };
            col().w_full().gap(8.0)
                .children((panel_controls & 2 != 0).then(||
                    opencode_ui::widgets::button(enable, rune_kit::ButtonVariant::Neutral)
                        .on_press(crate::paasta_panel::enable_existing_subscription).build(&crate::palette::kit(p))
                        .key("paasta-enable-existing-subscription")))
                .children((panel_controls & 1 != 0).then(||
                    opencode_ui::widgets::button(refresh, rune_kit::ButtonVariant::Neutral)
                        .on_press(crate::paasta_panel::refresh_snapshot).build(&crate::palette::kit(p))
                        .key("paasta-refresh-account-details")))
                .child(row().w_full().gap(8.0).center_y()
                    .children(signed_in.then(||
                        opencode_ui::widgets::button(sign_out_lbl, rune_kit::ButtonVariant::Neutral)
                            .on_press(crate::paasta_panel::sign_out).build(&crate::palette::kit(p))
                            .key("paasta-usage-sign-out")))
                    .child(opencode_ui::widgets::button(onboarding_lbl, rune_kit::ButtonVariant::Neutral)
                        .on_press(crate::paasta_onboarding::open).build(&crate::palette::kit(p))
                        .key("paasta-usage-open-onboarding")))
        });
        #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]
        let panel_actions: Option<El> = None;
        col().key(key).role("main").label(title).dir(direction).w_full().h_full().min_h(0.0)
            .fill(p.bg_base).scroll(rune::ScrollSpec { stick_bottom: false })
            .items_center().py(24.0).px(if size[0] < 560.0 { 14.0 } else { 28.0 })
            .child(col().w_full().max_w(920.0).min_w(0.0).gap(16.0)
                .child(line(title).role("heading").level(1).font(TextStyle::new(25.0, 550.0)).color(p.text))
                .child(col().w_full().gap(10.0).padding(16.0).radius(10.0).fill(p.standard.surface)
                    .child(line(lead).role("heading").level(2).font(TextStyle::new(17.0, 520.0)).color(p.text))
                    .child(line(message).role("status").font(TextStyle::new(14.0, 430.0)).color(p.muted))
                    .children((page == PaastaPage::Usage).then(|| paasta_usage_visual_cards(s, p, fa)))
                    .children(authentication)
                    .children(panel_actions)))
    })
}

fn paasta_usage_visual_cards(s: &App, p: &Pal, fa: bool) -> El {
    let direction = ui_direction();
    let local = |persian: &'static str, english: &'static str| if fa { persian } else { english };
    let credit = s.kernel.slots.try_get(&super::sidebar::PAASTA_SIDEBAR_CREDIT)
        .and_then(|st| st.credit);
    let burst = credit.and_then(|c| c.burst);
    let week = credit.and_then(|c| c.week);
    let bar_card = |key: &'static str, label: &'static str, win: Option<super::sidebar::PaastaCreditWindow>| {
        let (detail, pct) = match win {
            Some(v) if v.total > 0.0 => {
                let ratio = (v.remaining / v.total).clamp(0.0, 1.0) as f32;
                let pct_num = (ratio * 100.0).round() as u32;
                let rem = v.remaining.round() as u64;
                let tot = v.total.round() as u64;
                (format!("{rem} / {tot}  ({pct_num}%)"), ratio)
            }
            _ => (local("در دسترس نیست", "Unavailable").to_owned(), 0.0),
        };
        let fill_color = if pct > 0.4 { p.accent } else if pct > 0.15 { p.warning } else { p.danger };
        col().key(key).w_full().gap(6.0).padding(12.0).radius(8.0).fill(p.bg_base)
            .child(row().w_full().justify_between().center_y()
                .child(text(label).dir(direction).font(TextStyle::new(13.0, 520.0)).color(p.text))
                .child(text(detail).font(TextStyle::new(13.0, 560.0)).color(p.muted)))
            .child(row().w_full().h(8.0).radius(4.0).fill(p.hover)
                .child(row().h_full().radius(4.0).fill(fill_color).w_frac(pct)))
    };
    let account = s.kernel.slots.try_get(&super::sidebar::PAASTA_SIDEBAR_ACCOUNT)
        .and_then(Option::as_ref);
    let wallet_text = account.and_then(|a| a.wallet_toman)
        .map(|amount| format!("{} {}", super::sidebar::paasta_wallet_amount(amount), local("تومان", "Toman")))
        .unwrap_or_else(|| local("در دسترس نیست", "Unavailable").to_owned());
    let account_card = col().key("paasta-usage-wallet-card").w_full().gap(4.0).padding(12.0).radius(8.0).fill(p.bg_base)
        .child(row().w_full().justify_between().center_y()
            .child(text(local("موجودی کیف پول", "Wallet balance")).dir(direction).font(TextStyle::new(13.0, 520.0)).color(p.text))
            .child(text(wallet_text).dir(direction).font(TextStyle::new(14.0, 600.0)).color(p.accent)));
    col().key("paasta-usage-charts").w_full().gap(10.0)
        .child(account_card)
        .child(bar_card("paasta-usage-burst-card", local("سهمیه ۵ ساعته", "5-hour quota"), burst))
        .child(bar_card("paasta-usage-week-card", local("سهمیه هفتگی", "Weekly quota"), week))
        .child(paasta_usage_history_card(account.is_some(), p, fa))
}

fn paasta_usage_events_path() -> Option<std::path::PathBuf> {
    if let Some(home) = std::env::var_os("PAASTACODE_HOME") {
        return Some(std::path::PathBuf::from(home).join("usage-events.jsonl"));
    }
    if cfg!(windows) {
        std::env::var_os("PAASTA_CLI_LOCALAPPDATA")
            .or_else(|| std::env::var_os("LOCALAPPDATA"))
            .map(|p| std::path::PathBuf::from(p).join("PaastaCode").join("state").join("usage-events.jsonl"))
    } else if cfg!(target_os = "macos") {
        std::env::var_os("HOME").map(|p| std::path::PathBuf::from(p).join("Library").join("Application Support").join("PaastaCode").join("state").join("usage-events.jsonl"))
    } else {
        std::env::var_os("XDG_DATA_HOME")
            .map(std::path::PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| std::path::PathBuf::from(h).join(".local").join("share")))
            .map(|p| p.join("PaastaCode").join("state").join("usage-events.jsonl"))
    }
}

fn paasta_fmt_tokens(n: u64) -> String {
    if n >= 1_000_000 { format!("{:.2}M", n as f64 / 1_000_000.0) }
    else if n >= 1_000 { format!("{:.1}K", n as f64 / 1_000.0) }
    else { n.to_string() }
}

fn paasta_usage_history_card(account_connected: bool, p: &Pal, fa: bool) -> El {
    let d = ui_direction();
    let local = |persian: &'static str, english: &'static str| if fa { persian } else { english };
    if !account_connected {
        return col().key("paasta-usage-history-empty").w_full().gap(6.0).padding(12.0).radius(8.0).fill(p.bg_base)
            .child(text(local("گزارش ساعتی و جزئیات مصرف", "Hourly & detailed usage")).dir(d).font(TextStyle::new(13.0, 560.0)).color(p.text))
            .child(text(local("برای مشاهدهٔ آمار زندهٔ مصرف و سهمیه، ابتدا حساب پاستاکلود خود را متصل کنید.", "Connect your PaastaCloud account first to view live usage and quota details."))
                .dir(d).w_full().wrap().font(TextStyle::new(12.0, 430.0)).color(p.muted));
    }
    let now_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|dur| dur.as_millis() as u64)
        .unwrap_or(0);
    let cutoff_ms = now_ms.saturating_sub(12 * 3_600_000u64);
    let mut events: Vec<(u64, String, String, u64, u64, u64, u64)> = Vec::new(); // ts_ms, model, kind, status, dur_ms, prompt, completion
    if let Some(path) = paasta_usage_events_path() {
        if let Ok(raw) = std::fs::read_to_string(path) {
            for line in raw.lines().rev().take(200) {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(line) {
                    let ts = v.get("ts").and_then(|x| x.as_u64()).unwrap_or(0);
                    if ts < cutoff_ms { continue; }
                    let pt = v.get("prompt_tokens").and_then(|x| x.as_u64()).unwrap_or(0);
                    let ct = v.get("completion_tokens").and_then(|x| x.as_u64()).unwrap_or(0);
                    let model = v.get("model").and_then(|x| x.as_str()).unwrap_or("unknown").to_owned();
                    let kind = v.get("kind").and_then(|x| x.as_str()).unwrap_or("chat").to_owned();
                    let status = v.get("status").and_then(|x| x.as_u64()).unwrap_or(0);
                    let dur = v.get("duration_ms").and_then(|x| x.as_u64()).unwrap_or(0);
                    events.push((ts, model, kind, status, dur, pt, ct));
                }
            }
        }
    }

    if events.is_empty() {
        return col().key("paasta-usage-history-empty").w_full().gap(6.0).padding(12.0).radius(8.0).fill(p.bg_base)
            .child(text(local("گزارش ساعتی و جزئیات مصرف (۱۲ ساعت اخیر)", "Hourly & detailed usage (last 12h)")).dir(d).font(TextStyle::new(13.0, 560.0)).color(p.text))
            .child(text(local("در ۱۲ ساعت گذشته رویداد محلی ثبت نشده است. مصرف زندهٔ اشتراک و کیف پول در کارت‌های بالا نمایش داده می‌شود.", "No local request events recorded in the last 12 hours. Live subscription and wallet balance are shown above."))
                .dir(d).w_full().wrap().font(TextStyle::new(12.0, 430.0)).color(p.muted));
    }

    let total_reqs = events.len() as u64;
    let total_tok: u64 = events.iter().map(|e| e.5 + e.6).sum();
    let total_dur: u64 = events.iter().map(|e| e.4).sum();
    let avg_ms = if total_reqs > 0 { total_dur / total_reqs } else { 0 };

    // 12 hourly buckets ending at current hour
    let mut buckets = [0u64; 12];
    let mut bucket_reqs = [0u64; 12];
    let hour_ms = 3_600_000u64;
    let cur_hour = now_ms / hour_ms;
    for e in &events {
        let ev_hour = e.0 / hour_ms;
        if ev_hour <= cur_hour {
            let diff = cur_hour - ev_hour;
            if diff < 12 {
                let idx = 11 - diff as usize;
                buckets[idx] += e.5 + e.6;
                bucket_reqs[idx] += 1;
            }
        }
    }
    let max_bucket = buckets.iter().copied().max().unwrap_or(1).max(1);
    let mut chart_bars = row().w_full().h(58.0).gap(4.0).items_end();
    for i in 0..12 {
        let frac = (buckets[i] as f32 / max_bucket as f32).clamp(0.06, 1.0);
        let h_px = if bucket_reqs[i] == 0 { 4.0 } else { (frac * 46.0).max(6.0) };
        let bar_color = if bucket_reqs[i] == 0 { p.hover } else { p.accent };
        let hr = ((cur_hour.saturating_sub(11 - i as u64)) % 24) as u8;
        chart_bars = chart_bars.child(
            col().key(format!("paasta-hr-bar-{i}")).grow(1.0).min_w(0.0).gap(2.0).items_center()
                .child(row().w_full().h(h_px).radius(3.0).fill(bar_color))
                .child(text(format!("{hr:02}")).font(TextStyle::new(9.5, 440.0)).color(p.muted)),
        );
    }

    // Per-model aggregation (top 5)
    let mut by_model: std::collections::BTreeMap<String, (u64, u64)> = std::collections::BTreeMap::new();
    for e in &events {
        let entry = by_model.entry(e.1.clone()).or_insert((0, 0));
        entry.0 += 1;
        entry.1 += e.5 + e.6;
    }
    let mut model_rows: Vec<(String, u64, u64)> = by_model.into_iter().map(|(k, (c, t))| (k, c, t)).collect();
    model_rows.sort_by(|a, b| b.2.cmp(&a.2).then_with(|| b.1.cmp(&a.1)));
    let top_tok = model_rows.first().map(|x| x.2.max(1)).unwrap_or(1);
    let model_els: Vec<El> = model_rows.into_iter().take(5).map(|(m, count, tok)| {
        let short = m.split('/').next_back().unwrap_or(&m).to_owned();
        let ratio = (tok as f32 / top_tok as f32).clamp(0.04, 1.0);
        col().key(format!("paasta-mstat-{m}")).w_full().gap(3.0)
            .child(row().w_full().justify_between().center_y().gap(8.0)
                .child(text(short).dir(rune::Direction::Ltr).font(TextStyle::new(11.5, 520.0)).color(p.text).truncate())
                .child(text(format!("{} · {} {}", count, paasta_fmt_tokens(tok), local("توکن", "tok")))
                    .dir(d).font(TextStyle::new(11.0, 500.0)).color(p.muted)))
            .child(row().w_full().h(4.0).radius(2.0).fill(p.hover)
                .child(row().h_full().radius(2.0).fill(p.accent).w_frac(ratio)))
    }).collect();

    // Recent requests (last 8)
    let recent_els: Vec<El> = events.iter().take(8).enumerate().map(|(idx, e)| {
        let total_s = e.0 / 1000;
        let mm = (total_s / 60) % 60;
        let hh = (total_s / 3600) % 24;
        let short = e.1.split('/').next_back().unwrap_or(&e.1).to_owned();
        let ok = (200..300).contains(&e.3);
        let status_color = if ok { p.accent } else if e.3 >= 400 { p.danger } else { p.warning };
        row().key(format!("paasta-ev-{idx}")).dir(d).w_full().justify_between().center_y().gap(8.0).py(4.0)
            .child(row().gap(6.0).center_y().min_w(0.0).grow(1.0)
                .child(row().size(6.0, 6.0).radius(3.0).fill(status_color))
                .child(text(format!("{hh:02}:{mm:02}Z")).dir(rune::Direction::Ltr).font(TextStyle::new(10.5, 480.0)).color(p.muted))
                .child(text(short).dir(rune::Direction::Ltr).font(TextStyle::new(11.5, 500.0)).color(p.text).truncate()))
            .child(text(format!("{} · {}ms", paasta_fmt_tokens(e.5 + e.6), e.4))
                .dir(rune::Direction::Ltr).font(TextStyle::new(11.0, 480.0)).color(p.muted))
    }).collect();

    let stat_chip = |label: &'static str, val: String| {
        col().grow(1.0).min_w(0.0).gap(2.0).padding(8.0).radius(6.0).fill(p.standard.surface)
            .child(text(label).dir(d).font(TextStyle::new(10.5, 460.0)).color(p.muted))
            .child(text(val).dir(rune::Direction::Ltr).font(TextStyle::new(13.0, 620.0)).color(p.text))
    };

    col().key("paasta-usage-history-card").w_full().gap(10.0).padding(12.0).radius(8.0).fill(p.bg_base)
        .child(text(local("گزارش ساعتی و جزئیات مصرف (۱۲ ساعت اخیر)", "Hourly & detailed usage (last 12h)"))
            .dir(d).font(TextStyle::new(13.0, 560.0)).color(p.text))
        .child(row().dir(d).w_full().gap(8.0)
            .child(stat_chip(local("تعداد درخواست", "Requests"), total_reqs.to_string()))
            .child(stat_chip(local("مجموع توکن", "Total tokens"), paasta_fmt_tokens(total_tok)))
            .child(stat_chip(local("میانگین پاسخ", "Avg latency"), format!("{avg_ms}ms"))))
        .child(chart_bars)
        .child(col().w_full().gap(6.0)
            .child(text(local("مصرف به تفکیک مدل", "Breakdown by model")).dir(d).font(TextStyle::new(12.0, 560.0)).color(p.text))
            .children(model_els))
        .child(col().w_full().gap(2.0)
            .child(text(local("آخرین درخواست‌ها", "Recent requests")).dir(d).font(TextStyle::new(12.0, 560.0)).color(p.text))
            .children(recent_els))
}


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
    pub(crate) tab: u8,
}
pub(crate) static PAASTA_CLOUD_SNAPSHOT: opencode_kernel::Slot<PaastaCloudSnapshot> = opencode_kernel::Slot::new();
#[allow(dead_code)]
pub(crate) fn set_paasta_cloud_snapshot(s: &mut App, view: PaastaCloudSnapshot) {
    if let Some(slot) = s.kernel.slots.try_get_mut(&PAASTA_CLOUD_SNAPSHOT) {
        let tab = slot.tab;
        *slot = if view.access == PaastaCloudAccess::Ready {
            PaastaCloudSnapshot { project_count:view.project_count.filter(|v| *v<=100),
                deployment_count:view.deployment_count.filter(|v| *v<=100), tab, ..view }
        } else {
            PaastaCloudSnapshot { access:view.access, tab, ..PaastaCloudSnapshot::default() }
        };
    }
}
pub(crate) fn set_paasta_cloud_tab(s: &mut App, tab: u8) {
    if let Some(slot) = s.kernel.slots.try_get_mut(&PAASTA_CLOUD_SNAPSHOT) {
        slot.tab = tab.min(5);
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
fn paasta_teams_page(_s: &App, p: &Pal, size: [f32; 2]) -> El {
    use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
    static TEAM_SEL: AtomicU8 = AtomicU8::new(0);
    static TEAM_EDIT: AtomicBool = AtomicBool::new(false);
    static TEAM_AVATAR: AtomicU8 = AtomicU8::new(0);
    static TEAM_MODEL: AtomicU8 = AtomicU8::new(0);
    let sel = TEAM_SEL.load(Ordering::Relaxed).min(4);
    let editing = TEAM_EDIT.load(Ordering::Relaxed);
    let av_style = TEAM_AVATAR.load(Ordering::Relaxed) % 4;
    let model_idx = TEAM_MODEL.load(Ordering::Relaxed) % 4;
    let inputs = (shell_region_stamp(p), size.map(f32::to_bits), sel, editing, av_style, model_idx);
    rune::region_with("paasta-teams-panel", inputs, || {
        let fa = opencode_i18n::locale().id() == "fa";
        let d = ui_direction();
        let local = |persian: &'static str, english: &'static str| if fa { persian } else { english };
        let models: [&'static str; 4] = [
            "Qwen4 35B A3B (سریع و اقتصادی)",
            "DeepSeek V4.1 Flash 1214 (متعادل)",
            "Gemini 4 Carbon (تحلیلی قوی)",
            "Kimi K3 (کدنویسی پیشرفته)",
        ];
        let active_model = models[model_idx as usize];
        let avatar_tint = match av_style {
            1 => p.warning,
            2 => p.muted,
            3 => p.text,
            _ => p.accent,
        };
        let avatar = |glyph: &'static rune::Icon, tint: rune::Color, sz: f32| {
            row().size(sz, sz).radius(sz / 2.0).fill(tint.alpha(0.18)).border(1.5, tint).center()
                .child(icon(glyph, sz * 0.48).color(tint))
        };
        let team_defs: [(&'static str, &'static rune::Icon, &'static str, &'static str, &'static str, &'static str, &'static str); 5] = [
            ("rt-launch", &ic::OUTLINE_BRAIN, local("تیم مهندسی و انتشار", "Launch Team"), local("رهبر: @Leader · ۴ عضو", "Leader: @Leader · 4 bots"), local("اکنون", "Now"), "تو «رهبر تیم» (Team Leader) با الگوی Rakazo / Grok Bot هستی. با @Architect، @Backend، @Frontend و @QA کار را تقسیم کن و گزارش نهایی تحویل بده.", local("@Leader طراحی فیچر جدید، بررسی معماری و تست نهایی را بین تیم تقسیم کن.", "@Leader split architecture, implementation, and QA across the team.")),
            ("rt-arch", &ic::OUTLINE_SLIDERS, local("تیم معماری و API", "Architecture Team"), local("رهبر: @Architect · ۲ عضو", "Leader: @Architect · 2 bots"), local("آماده", "Ready"), "تو @Architect رهبر تیم معماری هستی. قرارداد API، اسکیمای دیتابیس و ماژول‌ها را با @Reviewer طراحی کن.", local("@Architect ساختار ماژول‌ها و قرارداد API این پروژه را بررسی کن.", "@Architect review module layout and API contracts.")),
            ("rt-devops", &ic::SERVER, local("تیم عملیات پاستاکلود", "Paasta DevOps"), local("رهبر: @DevOps · ۳ عضو", "Leader: @DevOps · 3 bots"), local("آنلاین", "Live"), "تو @DevOps رهبر تیم عملیات پاستاکلود هستی. با ابزارهای MCP پاستاکلود (paasta-cloud) لاگ‌ها، متغیرها و دیپلوی را با @SRE و @Security مدیریت کن.", local("@DevOps وضعیت سرویس‌ها و لاگ‌های پاستاکلود را چک کن.", "@DevOps inspect PaastaCloud service status and logs.")),
            ("rt-research", &ic::OUTLINE_GLOBE, local("تیم تحقیق و طراحی RTL", "Research & Design"), local("رهبر: @Researcher · ۳ عضو", "Leader: @Researcher · 3 bots"), local("آنلاین", "Live"), "تو @Researcher رهبر تیم طراحی و تحقیق فارسی هستی. با MCPهای vibefarsi و dicode و microsoft-learn طرح RTL بساز.", local("@Researcher قواعد طراحی RTL و تخمین توکن را بررسی کن.", "@Researcher check RTL guidelines and token estimate.")),
            ("rt-qa", &ic::OUTLINE_CONSOLE, local("تیم بازبین و تست", "QA & Review"), local("رهبر: @QA · ۲ عضو", "Leader: @QA · 2 bots"), local("آماده", "Ready"), "تو @QA رهبر تیم کیفیت هستی. با @Security تغییرات را بررسی و تست‌های لازم را اجرا کن.", local("@QA تمام تغییرات اخیر را بررسی و باگ‌ها را گزارش بده.", "@QA audit recent changes and report bugs.")),
        ];
        let active_team = team_defs[sel as usize];
        let launch_active = |prompt: &'static str, title: &'static str| {
            move |app: &mut App, tx: &mut Tx| {
                let _ = tx.copy(prompt);
                app.new_session(tx);
                crate::status_toast::say(
                    app,
                    if fa { format!("گفت‌وگو با رهبر «{title}» باز شد") } else { format!("Opened \"{title}\" leader session") },
                    if fa { "پرامپت رهبر تیم کپی شد — در جلسه جدید Paste کنید." } else { "Team leader prompt copied to clipboard." },
                );
            }
        };
        let bot_row = |idx: u8, def: (&'static str, &'static rune::Icon, &'static str, &'static str, &'static str, &'static str, &'static str)| {
            let is_active = sel == idx;
            let tint = if is_active { avatar_tint } else { p.muted };
            let item = row().key(def.0).role("button").label(def.2).w_full().px(10.0).py(9.0).gap(10.0).radius(9.0).center_y()
                .on_press(move |_app: &mut App, tx: &mut Tx| {
                    TEAM_SEL.store(idx, Ordering::Relaxed);
                    TEAM_EDIT.store(false, Ordering::Relaxed);
                    tx.instant();
                })
                .child(avatar(def.1, tint, 34.0))
                .child(col().grow(1.0).min_w(0.0).gap(2.0)
                    .child(row().dir(d).w_full().justify_between().center_y().gap(4.0)
                        .child(text(def.2).dir(d).font(TextStyle::new(13.0, if is_active { 640.0 } else { 520.0 })).color(p.text).truncate())
                        .child(text(def.4).dir(d).font(TextStyle::new(10.0, 440.0)).color(p.faint)))
                    .child(text(def.3).dir(d).align(Align::Start).font(TextStyle::new(11.0, 430.0)).color(p.muted).truncate()));
            if is_active { item.fill(p.pressed) } else { item.hover(p.hover) }
        };
        let bubble = |sender: &'static str, glyph: &'static rune::Icon, tint: rune::Color, body_text: &'static str| {
            col().w_full().gap(4.0)
                .child(row().dir(d).gap(6.0).center_y()
                    .child(avatar(glyph, tint, 22.0))
                    .child(text(sender).dir(d).font(TextStyle::new(12.0, 620.0)).color(tint)))
                .child(col().w_full().max_w(540.0).px(14.0).py(10.0).radius(12.0).fill(p.standard.surface).border(1.0, p.hover)
                    .child(text(body_text).dir(d).align(Align::Start).w_full().wrap().font(TextStyle::new(12.8, 430.0)).color(p.text)))
        };
        let mcp_chip = |name: &'static str, active: bool| {
            row().dir(rune::Direction::Ltr).w_full().px(10.0).py(6.0).radius(8.0).justify_between().center_y()
                .fill(p.standard.surface).border(1.0, if active { p.accent.alpha(0.5) } else { p.hover })
                .child(text(name).font(TextStyle::new(11.5, 520.0)).color(p.text))
                .child(row().px(6.0).py(1.5).radius(999.0).fill(if active { p.accent.alpha(0.14) } else { p.hover })
                    .child(text(if active { local("فعال", "On") } else { local("کلید", "Key") })
                        .font(TextStyle::new(10.0, 560.0)).color(if active { p.accent } else { p.muted })))
        };
        let team_list_pane = col().key("rt-list").w(260.0).h_full().py(18.0).px(10.0).gap(4.0).fill(p.bg_base)
            .child(row().dir(d).w_full().px(6.0).pb(8.0).justify_between().center_y()
                .child(text(local("لیست تیم‌ها", "Teams")).dir(d).font(TextStyle::new(15.0, 640.0)).color(p.text))
                .child(row().key("rt-toggle-settings").role("button").label(local("تنظیمات تیم", "Team settings")).size(28.0, 28.0).radius(8.0)
                    .fill(if editing { p.pressed } else { p.standard.surface }).border(1.0, p.hover).hover(p.pressed).center()
                    .on_press(|_app: &mut App, tx: &mut Tx| { TEAM_EDIT.store(!TEAM_EDIT.load(Ordering::Relaxed), Ordering::Relaxed); tx.instant(); })
                    .child(icon(&ic::OUTLINE_SLIDERS, 14.0).color(if editing { p.accent } else { p.text }))))
            .children(team_defs.iter().copied().enumerate().map(|(i, def)| bot_row(i as u8, def)));

        let settings_drawer = editing.then(|| {
            col().key("rt-settings").w_full().px(20.0).py(14.0).gap(10.0).fill(p.standard.surface).border(1.0, p.accent.alpha(0.35))
                .child(row().dir(d).w_full().justify_between().center_y()
                    .child(text(local("ویرایش تنظیمات تیم و رهبر", "Edit team & leader settings")).dir(d).font(TextStyle::new(13.5, 620.0)).color(p.text))
                    .child(opencode_ui::widgets::button(local("بستن", "Done"), rune_kit::ButtonVariant::Neutral)
                        .on_press(|_a: &mut App, tx: &mut Tx| { TEAM_EDIT.store(false, Ordering::Relaxed); tx.instant(); })
                        .build(&crate::palette::kit(p)).key("rt-settings-done")))
                .child(row().dir(d).w_full().gap(10.0).center_y().wrap()
                    .child(opencode_ui::widgets::button(local("تغییر رنگ و آواتار پروفایل", "Cycle profile avatar"), rune_kit::ButtonVariant::Neutral)
                        .on_press(|_a: &mut App, tx: &mut Tx| { TEAM_AVATAR.store(TEAM_AVATAR.load(Ordering::Relaxed).wrapping_add(1), Ordering::Relaxed); tx.instant(); })
                        .build(&crate::palette::kit(p)).key("rt-cycle-avatar"))
                    .child(opencode_ui::widgets::button(local("تعویض مدل رهبر تیم", "Switch leader model"), rune_kit::ButtonVariant::Neutral)
                        .on_press(|_a: &mut App, tx: &mut Tx| { TEAM_MODEL.store(TEAM_MODEL.load(Ordering::Relaxed).wrapping_add(1), Ordering::Relaxed); tx.instant(); })
                        .build(&crate::palette::kit(p)).key("rt-cycle-model")))
                .child(text(format!("{} {active_model}", local("مدل فعال رهبر تیم:", "Active leader model:")))
                    .dir(d).align(Align::Start).font(TextStyle::new(12.0, 500.0)).color(p.accent))
        });

        let chat_pane = col().key("rt-chat").grow(1.0).min_w(0.0).h_full().fill(p.bg_base)
            .child(row().dir(d).w_full().h(56.0).px(20.0).justify_between().center_y()
                .child(row().dir(d).gap(10.0).center_y()
                    .child(avatar(active_team.1, avatar_tint, 32.0))
                    .child(col().gap(1.0)
                        .child(row().dir(d).gap(6.0).center_y()
                            .child(text(active_team.2).dir(d).font(TextStyle::new(14.0, 620.0)).color(p.text))
                            .child(row().px(6.0).py(1.5).radius(999.0).fill(avatar_tint.alpha(0.16))
                                .child(text(local("رهبر تیم", "Team Leader")).dir(d).font(TextStyle::new(10.0, 600.0)).color(avatar_tint))))
                        .child(text(format!("{} · {active_model}", active_team.3)).dir(d).font(TextStyle::new(11.0, 430.0)).color(p.faint))))
                .child(row().dir(d).gap(6.0)
                    .child(opencode_ui::widgets::button(local("ویرایش تیم", "Edit"), rune_kit::ButtonVariant::Neutral)
                        .on_press(|_a: &mut App, tx: &mut Tx| { TEAM_EDIT.store(!TEAM_EDIT.load(Ordering::Relaxed), Ordering::Relaxed); tx.instant(); })
                        .build(&crate::palette::kit(p)).key("rt-edit-btn"))
                    .child(opencode_ui::widgets::button(local("اجرا با رهبر تیم", "Run leader"), rune_kit::ButtonVariant::Neutral)
                        .on_press(launch_active(active_team.5, active_team.2))
                        .build(&crate::palette::kit(p)).key("rt-open-session"))))
            .child(el().w_full().h(1.0).fill(p.hover))
            .children(settings_drawer)
            .child(col().grow(1.0).min_h(0.0).w_full().px(22.0).py(18.0).gap(14.0).scroll(rune::ScrollSpec { stick_bottom: false })
                .child(row().dir(d).w_full().justify_end()
                    .child(col().max_w(460.0).px(14.0).py(10.0).radius(12.0).fill(avatar_tint.alpha(0.16)).border(1.0, avatar_tint.alpha(0.4))
                        .child(text(active_team.6).dir(d).align(Align::Start).wrap().font(TextStyle::new(12.8, 460.0)).color(p.text))))
                .child(bubble(local("رهبر تیم (@Leader)", "@Leader"), active_team.1, avatar_tint, active_team.5))
                .child(bubble(local("هماهنگی خودکار اعضا", "Delegation status"), &ic::TERMINAL, p.muted,
                    local("اینجا می‌توانید بین تیم‌ها جابه‌جا شوید، آواتار و مدل رهبر را تغییر دهید و فقط زمانی که آماده بودید با دکمهٔ «اجرا با رهبر تیم» چت واقعی را باز کنید.", "Switch teams here, customize avatar & leader model, and click Run leader when ready to start execution."))));

        let integrations_pane = col().key("rt-integrations").w(230.0).h_full().py(18.0).px(12.0).gap(6.0).fill(p.bg_base)
            .scroll(rune::ScrollSpec { stick_bottom: false })
            .child(text(local("ابزارها و MCPها", "Integrations & MCP")).dir(d).font(TextStyle::new(13.5, 620.0)).color(p.text).pb(2.0))
            .child(mcp_chip("paasta-cloud", true))
            .child(mcp_chip("vibefarsi", true))
            .child(mcp_chip("dicode", true))
            .child(mcp_chip("microsoft-learn", true))
            .child(el().w_full().h(1.0).fill(p.hover))
            .child(text(local("پیام‌رسان‌ها و سرویس‌ها", "Messengers & APIs")).dir(d).font(TextStyle::new(11.0, 440.0)).color(p.faint))
            .child(mcp_chip("telegram", false))
            .child(mcp_chip("bale", false))
            .child(mcp_chip("rubika", false))
            .child(mcp_chip("eitaa", false))
            .child(mcp_chip("github", false))
            .child(mcp_chip("figma", false))
            .child(mcp_chip("notion", false))
            .child(mcp_chip("linear", false))
            .child(mcp_chip("context7", false));

        let divider = || el().w(1.0).h_full().fill(p.hover);
        let root = row().key("paasta-teams-page").role("main").dir(d).w_full().h_full().min_h(0.0).fill(p.bg_base);
        if size[0] < 760.0 {
            root.child(chat_pane)
        } else if size[0] < 1040.0 {
            root.child(team_list_pane).child(divider()).child(chat_pane)
        } else {
            root.child(team_list_pane).child(divider()).child(chat_pane).child(divider()).child(integrations_pane)
        }
    })
}
fn paasta_cloud_page(s: &App, p: &Pal, size: [f32;2]) -> El {
    let snapshot = s.kernel.slots.try_get(&PAASTA_CLOUD_SNAPSHOT).copied().unwrap_or_default();
    let active_tab = snapshot.tab.min(5);
    let auth_ready = paasta_usage_auth_ready(s);
    #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
    let panel_phase = crate::paasta_panel::phase(s);
    #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]
    let panel_phase = 0u8;
    #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
    let panel_controls = crate::paasta_panel::controls(s);
    #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]
    let panel_controls = 0u8;
    let account_ver = s.kernel.slots.version(&super::sidebar::PAASTA_SIDEBAR_ACCOUNT);
    let credit_ver = s.kernel.slots.version(&super::sidebar::PAASTA_SIDEBAR_CREDIT);
    let account_connected = s.kernel.slots.try_get(&super::sidebar::PAASTA_SIDEBAR_ACCOUNT).and_then(Option::as_ref).is_some();
    #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
    let cloud_ver = {
        if account_connected {
            crate::paasta_cloud_cli::ensure_loaded();
        }
        crate::paasta_cloud_cli::version()
    };
    #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]
    let cloud_ver = 0u64;
    let inputs = (shell_region_stamp(p), snapshot, size.map(f32::to_bits), auth_ready, panel_phase, panel_controls, account_ver, credit_ver, cloud_ver);
    rune::region_with("paasta-cloud-page", inputs, || {
        let fa = opencode_i18n::locale().id() == "fa";
        let d = ui_direction();
        let label = paasta_cloud_label();
        let line = |value: String| text(value).dir(d).align(Align::Start).w_full().min_w(0.0).wrap().wrap_anywhere();
        let local = |persian: &'static str, english: &'static str| if fa { persian } else { english };
        let cloud = crate::paasta_cloud_cli::snapshot();
        let account = s.kernel.slots.try_get(&super::sidebar::PAASTA_SIDEBAR_ACCOUNT).and_then(Option::as_ref);
        let connected = account.is_some();
        let account_name = account.map(|a| a.name.clone()).unwrap_or_else(|| local("وارد نشده", "Not signed in").to_owned());
        let wallet_text = account.and_then(|a| a.wallet_toman)
            .map(|amount| format!("{} {}", super::sidebar::paasta_wallet_amount(amount), local("تومان", "Toman")))
            .unwrap_or_else(|| local("در دسترس نیست", "Unavailable").to_owned());
        let status = if let Some(acct) = account {
            format!("{} — {}", local("حساب متصل", "Connected"), acct.name)
        } else {
            local("حساب متصل نیست — برای مشاهدهٔ منابع وارد شوید.", "Account not connected — sign in to view cloud resources.").to_owned()
        };
        let section_row = |key: String, title: &'static str, summary: String, extra: Option<El>| {
            col().key(key).w_full().min_w(0.0).gap(10.0).padding(16.0).radius(10.0)
                .fill(p.standard.surface).border(1.0, p.hover)
                .child(line(title.to_owned()).role("heading").level(2).font(TextStyle::new(15.5, 580.0)).color(p.text))
                .child(line(summary).font(TextStyle::new(13.0, 430.0)).color(p.muted))
                .children(extra)
        };
        let refresh_btn = opencode_ui::widgets::button(
            if cloud.loading { local("در حال دریافت...", "Refreshing...") } else { local("به‌روزرسانی زنده", "Refresh live") },
            rune_kit::ButtonVariant::Neutral,
        )
        .on_press(|_s: &mut App, _tx: &mut Tx| crate::paasta_cloud_cli::refresh_all())
        .build(&crate::palette::kit(p)).key("paasta-cloud-refresh-cli");
        let usage_button = opencode_ui::widgets::button(local("مدیریت اشتراک و مصرف","Manage subscription and usage"), rune_kit::ButtonVariant::Neutral)
            .on_press(|s:&mut App, _tx:&mut Tx| set_paasta_cloud_tab(s, 5))
            .build(&crate::palette::kit(p)).key("paasta-cloud-go-ai-tab");
        let auth_btn = matches!(panel_phase, 0 | 1 | 3).then(|| {
            #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
            let pipe_dead = crate::paasta_panel::is_disconnected(s);
            #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]
            let pipe_dead = false;
            if !auth_ready && pipe_dead {
                let caption = if fa { "تلاش مجدد برای اتصال حساب" } else { "Retry account connection" };
                return opencode_ui::widgets::button(caption, rune_kit::ButtonVariant::Neutral)
                    .on_press(|s: &mut App, tx: &mut Tx| {
                        #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
                        crate::paasta_panel::retry_connection(s, tx);
                        #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]
                        let _ = (s, tx);
                    })
                    .build(&crate::palette::kit(p)).key("paasta-cloud-retry-btn");
            }
            let caption = match (fa, panel_phase, auth_ready) {
                (true, 1, _) => "در انتظار تأیید ورود در مرورگر...",
                (false, 1, _) => "Waiting for browser sign-in...",
                (true, _, true) => "ورود در مرورگر پاستاکلود",
                (true, _, false) => "در حال بررسی وضعیت حساب...",
                (false, _, true) => "Sign in in the PaastaCloud browser",
                (false, _, false) => "Checking account status...",
            };
            opencode_ui::widgets::button(caption, rune_kit::ButtonVariant::Neutral)
                .disabled(!auth_ready)
                .on_press(start_usage_authentication)
                .build(&crate::palette::kit(p)).key("paasta-cloud-auth-btn")
        });
        #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
        let panel_actions = (panel_controls != 0).then(|| {
            let refresh = if fa { "بررسی وضعیت اشتراک" } else { "Check subscription status" };
            let enable = if fa { "اتصال اشتراک فعلی" } else { "Connect existing subscription" };
            col().w_full().gap(8.0)
                .children((panel_controls & 2 != 0).then(||
                    opencode_ui::widgets::button(enable, rune_kit::ButtonVariant::Neutral)
                        .on_press(crate::paasta_panel::enable_existing_subscription).build(&crate::palette::kit(p))
                        .key("paasta-cloud-enable-sub")))
                .children((panel_controls & 1 != 0).then(||
                    opencode_ui::widgets::button(refresh, rune_kit::ButtonVariant::Neutral)
                        .on_press(crate::paasta_panel::refresh_snapshot).build(&crate::palette::kit(p))
                        .key("paasta-cloud-refresh-sub")))
        });
        #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]
        let panel_actions: Option<El> = None;

        let nav_item = |key: &'static str, glyph: &'static rune::Icon, text_label: String, tab_id: u8| {
            let active = active_tab == tab_id;
            let item = row().key(key).role("button").label(text_label.clone()).w_full().h(34.0).px(10.0).gap(8.0).radius(7.0).center_y()
                .on_press(move |s: &mut App, _tx: &mut Tx| set_paasta_cloud_tab(s, tab_id))
                .child(icon(glyph, 14.0).color(if active { p.accent } else { p.muted }))
                .child(text(text_label).dir(d).align(Align::Start).grow(1.0).min_w(0.0).font(TextStyle::new(13.0, if active { 580.0 } else { 440.0 }))
                    .color(if active { p.text } else { p.muted }).truncate());
            if active { item.fill(p.pressed) } else { item.hover(p.hover) }
        };
        let storage_count = cloud.volumes.len() + cloud.backups.len() + cloud.databases.len();
        let net_count = cloud.cdn_sites.len() + cloud.domains.len();
        let deploy_label = if connected { format!("{} ({})", local("پروژه‌ها و انتشار","Projects & Deploy"), cloud.projects.len()) } else { local("پروژه‌ها و انتشار","Projects & Deploy").to_owned() };
        let storage_label = if connected { format!("{} ({storage_count})", local("داده و ذخیره‌سازی","Data & storage")) } else { local("داده و ذخیره‌سازی","Data & storage").to_owned() };
        let net_label = if connected { format!("{} ({net_count})", local("دامنه‌ها و شبکه","Domains & network")) } else { local("دامنه‌ها و شبکه","Domains & network").to_owned() };
        let sidebar_col = col().key("paasta-cloud-nav-col").w(240.0).h_full().gap(4.0).py(24.0).px(14.0)
            .fill(p.bg_base)
            .child(
                crate::paasta_brand::paastacloud_logo_view(p.dark, 28.0)
                    .unwrap_or_else(|| line(label.to_owned()).role("heading").level(1).font(TextStyle::new(18.0, 600.0)).color(p.text)),
            )
            .child(text(status.clone()).dir(d).align(Align::Start).font(TextStyle::new(12.0, 420.0)).color(p.muted).wrap().pb(8.0))
            .children(connected.then(|| refresh_btn.clone()))
            .children((!connected).then(|| auth_btn.clone()).flatten())
            .children(connected.then(|| {
                #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
                {
                    opencode_ui::widgets::button(local("خروج از حساب", "Sign out"), rune_kit::ButtonVariant::Neutral)
                        .on_press(crate::paasta_panel::sign_out)
                        .build(&crate::palette::kit(p))
                        .key("paasta-cloud-sign-out")
                        .w_full()
                }
                #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]
                {
                    col()
                }
            }))
            .child(col().h(8.0))
            .child(nav_item("pc-nav-deploy", &ic::OUTLINE_CONSOLE, deploy_label, 0))
            .child(nav_item("pc-nav-storage", &ic::SERVER, storage_label, 1))
            .child(nav_item("pc-nav-network", &ic::OUTLINE_GLOBE, net_label, 2))
            .child(nav_item("pc-nav-ops", &ic::TERMINAL, local("عملیات و لاگ‌ها","Operations & logs").to_owned(), 3))
            .child(nav_item("pc-nav-billing", &ic::LOCK, local("کیف پول و صورتحساب","Wallet & billing").to_owned(), 4))
            .child(nav_item("pc-nav-ai", &ic::OUTLINE_BRAIN, local("اشتراک و مصرف هوش مصنوعی","AI Subscription & usage").to_owned(), 5));

        let status_pill = |st: &str| {
            let ok = matches!(st.to_lowercase().as_str(), "ready" | "active" | "running");
            row().px(8.0).py(2.0).radius(999.0).fill(p.bg_base)
                .border(1.0, if ok { p.accent } else { p.warning })
                .child(text(st.to_owned()).font(TextStyle::new(11.0, 600.0))
                    .color(if ok { p.accent } else { p.warning }))
        };
        let action_btn = |key: String, glyph: &'static rune::Icon, caption: &'static str, verb: &'static str, proj: String| {
            row().key(key).role("button").label(caption).h(28.0).px(9.0).gap(5.0).radius(6.0)
                .fill(p.bg_base).border(1.0, p.hover).hover(p.pressed).center()
                .on_press(move |s: &mut App, _tx: &mut Tx| {
                    if verb == "logs" {
                        crate::paasta_cloud_cli::fetch_logs(proj.clone());
                        set_paasta_cloud_tab(s, 3);
                    } else {
                        crate::paasta_cloud_cli::project_action(verb, proj.clone());
                    }
                })
                .child(icon(glyph, 12.0).color(p.muted))
                .child(text(caption).dir(d).font(TextStyle::new(12.0, 520.0)).color(p.text))
        };

        let tab_body = if !connected && active_tab != 5 {
            col().w_full().gap(12.0)
                .child(line(label.to_owned()).role("heading").level(1).font(TextStyle::new(22.0, 600.0)).color(p.text))
                .child(section_row(
                    "pc-auth-required".to_owned(),
                    local("حساب پاستاکلود متصل نیست", "PaastaCloud account is not connected"),
                    local("برای مشاهده و مدیریت پروژه‌ها، دیسک‌ها، دامنه‌ها، لاگ‌ها و کیف پول ابتدا وارد حساب پاستاکلود خود شوید.", "Sign in to your PaastaCloud account first to view and manage projects, storage, domains, logs, and wallet.").to_owned(),
                    Some(col().w_full().gap(8.0).children(auth_btn).children(panel_actions)),
                ))
        } else { match active_tab {
            0 => {
                let mut body = col().w_full().gap(12.0)
                    .child(row().dir(d).w_full().justify_between().center_y()
                        .child(text(local("پروژه‌ها و انتشار","Projects & Deploy")).dir(d).role("heading").level(1).font(TextStyle::new(22.0, 600.0)).color(p.text))
                        .child(text(format!("{} {}", cloud.projects.len(), local("پروژه","projects"))).dir(d).font(TextStyle::new(12.5, 500.0)).color(p.muted)));
                if let Some(msg) = &cloud.action_status {
                    body = body.child(col().w_full().padding(10.0).radius(8.0).fill(p.hover).border(1.0, p.accent)
                        .child(line(msg.clone()).font(TextStyle::new(12.5, 520.0)).color(p.text)));
                }
                if let Some(err) = &cloud.error {
                    body = body.child(section_row("pc-cli-err".to_owned(), local("خطای اتصال به Paasta CLI","Paasta CLI error"), err.clone(), None));
                }
                if cloud.loading && cloud.projects.is_empty() {
                    body = body.child(section_row("pc-loading".to_owned(), local("در حال دریافت پروژه‌ها...","Loading projects..."), local("در حال خواندن اطلاعات زنده از حساب پاستاکلود.","Fetching live resources from PaastaCloud.").to_owned(), None));
                } else if cloud.projects.is_empty() {
                    body = body.child(section_row("pc-empty".to_owned(), local("پروژه‌ای یافت نشد","No projects found"), local("با دکمهٔ به‌روزرسانی زنده دوباره بررسی کنید یا از paasta deploy برای انتشار پروژه استفاده کنید.","Click Refresh live or deploy a project with paasta deploy.").to_owned(), None));
                } else {
                    for proj in &cloud.projects {
                        let name = proj.name.clone();
                        let open_url = if proj.domain.starts_with("http") { proj.domain.clone() } else { format!("https://{}", proj.domain) };
                        let env_proj = proj.name.clone();
                        let scale1_proj = proj.name.clone();
                        let scale2_proj = proj.name.clone();
                        let card = col().key(format!("pc-proj-{name}")).w_full().gap(10.0).padding(16.0).radius(10.0)
                            .fill(p.standard.surface).border(1.0, p.hover)
                            .child(row().dir(rune::Direction::Ltr).w_full().justify_between().center_y().gap(8.0)
                                .child(text(name.clone()).dir(rune::Direction::Ltr).font(TextStyle::new(15.0, 620.0)).color(p.text))
                                .child(status_pill(&proj.state)))
                            .child(text(proj.domain.clone()).dir(rune::Direction::Ltr).font(TextStyle::new(12.0, 440.0)).color(p.accent).truncate())
                            .child(row().dir(d).w_full().gap(6.0).center_y()
                                .child(action_btn(format!("pc-start-{name}"), &ic::ARROW_UP_RIGHT, local("شروع","Start"), "start", name.clone()))
                                .child(action_btn(format!("pc-stop-{name}"), &ic::STOP, local("توقف","Stop"), "stop", name.clone()))
                                .child(action_btn(format!("pc-restart-{name}"), &ic::OUTLINE_ROTATE_CLOCKWISE, local("ری‌استارت","Restart"), "restart", name.clone()))
                                .child(action_btn(format!("pc-logs-{name}"), &ic::TERMINAL, local("لاگ‌ها","Logs"), "logs", name.clone()))
                                .child(row().key(format!("pc-env-{name}")).role("button").label(local("متغیرها","Env")).h(28.0).px(9.0).gap(5.0).radius(6.0)
                                    .fill(p.bg_base).border(1.0, p.hover).hover(p.pressed).center()
                                    .on_press(move |_s: &mut App, _tx: &mut Tx| crate::paasta_cloud_cli::fetch_env(env_proj.clone()))
                                    .child(icon(&ic::OUTLINE_SLIDERS, 12.0).color(p.muted))
                                    .child(text(local("متغیرها","Env")).dir(d).font(TextStyle::new(12.0, 520.0)).color(p.text)))
                                .child(row().key(format!("pc-open-{name}")).role("button").label(local("باز کردن","Open")).h(28.0).px(9.0).gap(5.0).radius(6.0)
                                    .fill(p.bg_base).border(1.0, p.hover).hover(p.pressed).center()
                                    .on_press(move |_s: &mut App, _tx: &mut Tx| crate::paasta_cloud_cli::open_external_url(open_url.clone()))
                                    .child(icon(&ic::OUTLINE_ARROW_UP_RIGHT, 12.0).color(p.accent))
                                    .child(text(local("باز کردن","Open")).dir(d).font(TextStyle::new(12.0, 520.0)).color(p.accent)))
                                .child(row().key(format!("pc-s1-{name}")).role("button").label("1x").h(28.0).px(8.0).radius(6.0)
                                    .fill(p.bg_base).border(1.0, p.hover).hover(p.pressed).center()
                                    .on_press(move |_s: &mut App, _tx: &mut Tx| crate::paasta_cloud_cli::run_quick_action(format!("scale {scale1_proj} → 1"), vec!["scale".into(), scale1_proj.clone(), "1".into()]))
                                    .child(text("1x").font(TextStyle::new(11.5, 520.0)).color(p.muted)))
                                .child(row().key(format!("pc-s2-{name}")).role("button").label("2x").h(28.0).px(8.0).radius(6.0)
                                    .fill(p.bg_base).border(1.0, p.hover).hover(p.pressed).center()
                                    .on_press(move |_s: &mut App, _tx: &mut Tx| crate::paasta_cloud_cli::run_quick_action(format!("scale {scale2_proj} → 2"), vec!["scale".into(), scale2_proj.clone(), "2".into()]))
                                    .child(text("2x").font(TextStyle::new(11.5, 520.0)).color(p.muted))));
                        body = body.child(card);
                    }
                    if let (Some(ep), Some(et)) = (&cloud.env_project, &cloud.env_text) {
                        body = body.child(col().key("pc-env-panel").w_full().gap(8.0).padding(14.0).radius(10.0)
                            .fill(p.standard.surface).border(1.0, p.accent)
                            .child(line(format!("{} — {ep}", local("متغیرهای محیطی","Environment variables"))).font(TextStyle::new(14.0, 600.0)).color(p.text))
                            .child(text(et.clone()).dir(rune::Direction::Ltr).align(Align::Start).w_full().wrap().wrap_anywhere()
                                .font(TextStyle::new(12.0, 420.0)).color(p.muted)));
                    }
                }
                body
            }
            1 => {
                let mut body = col().w_full().gap(12.0)
                    .child(line(local("داده و ذخیره‌سازی","Data & storage").to_owned()).role("heading").level(1).font(TextStyle::new(22.0, 600.0)).color(p.text));
                if let Some(msg) = &cloud.action_status {
                    body = body.child(col().w_full().padding(10.0).radius(8.0).fill(p.hover).border(1.0, p.accent)
                        .child(line(msg.clone()).font(TextStyle::new(12.5, 520.0)).color(p.text)));
                }
                if cloud.volumes.is_empty() {
                    body = body.child(section_row("pc-sec-volumes".to_owned(), local("دیسک‌ها (Volumes)","Volumes"), local("هیچ دیسکی ثبت نشده است.","No volumes found.").to_owned(), None));
                } else {
                    for v in &cloud.volumes {
                        let vid_b = v.id.clone();
                        let vid_s = v.id.clone();
                        let vname_b = v.name.clone();
                        let vname_s = v.name.clone();
                        body = body.child(col().key(format!("pc-vol-{}", v.id)).w_full().gap(8.0).padding(14.0).radius(10.0)
                            .fill(p.standard.surface).border(1.0, p.hover)
                            .child(row().dir(rune::Direction::Ltr).w_full().justify_between().center_y()
                                .child(text(format!("{} ({} GB)", v.name, v.size_gb)).dir(rune::Direction::Ltr).font(TextStyle::new(14.5, 600.0)).color(p.text))
                                .child(status_pill(&v.status)))
                            .child(row().dir(d).gap(8.0)
                                .child(row().key(format!("pc-vbkp-{}", v.id)).role("button").label(local("بکاپ‌گیری فوری","Backup now")).h(28.0).px(10.0).radius(6.0)
                                    .fill(p.bg_base).border(1.0, p.hover).hover(p.pressed).center()
                                    .on_press(move |_s: &mut App, _tx: &mut Tx| crate::paasta_cloud_cli::run_quick_action(format!("بکاپ {vname_b}"), vec!["volume".into(), "backup".into(), vid_b.clone()]))
                                    .child(text(local("بکاپ‌گیری فوری","Backup now")).dir(d).font(TextStyle::new(12.0, 520.0)).color(p.text)))
                                .child(row().key(format!("pc-vsnap-{}", v.id)).role("button").label(local("اسنپ‌شات","Snapshot")).h(28.0).px(10.0).radius(6.0)
                                    .fill(p.bg_base).border(1.0, p.hover).hover(p.pressed).center()
                                    .on_press(move |_s: &mut App, _tx: &mut Tx| crate::paasta_cloud_cli::run_quick_action(format!("اسنپ‌شات {vname_s}"), vec!["volume".into(), "snapshot".into(), vid_s.clone()]))
                                    .child(text(local("اسنپ‌شات","Snapshot")).dir(d).font(TextStyle::new(12.0, 520.0)).color(p.text)))));
                    }
                }
                let bkp_list = if cloud.backups.is_empty() {
                    local("هیچ پشتیبانی ثبت نشده است.","No backups found.").to_owned()
                } else {
                    cloud.backups.iter().map(|b| format!("• {} [{}] ({}) — {}", b.source, b.kind, b.project, b.status)).collect::<Vec<_>>().join("\n")
                };
                let db_list = if cloud.databases.is_empty() {
                    local("هیچ پایگاه داده‌ای ثبت نشده است.","No databases found.").to_owned()
                } else {
                    cloud.databases.iter().map(|db| format!("• {} ({}) — {}", db.name, db.project, db.status)).collect::<Vec<_>>().join("\n")
                };
                body = body
                    .child(section_row("pc-sec-backups".to_owned(), local("پشتیبان‌ها (Backups)","Backups"), bkp_list, None))
                    .child(section_row("pc-sec-dbs".to_owned(), local("پایگاه داده‌ها (Databases)","Databases"), db_list, None));
                body
            }
            2 => {
                let mut body = col().w_full().gap(12.0)
                    .child(line(local("دامنه‌ها و شبکه","Domains & network").to_owned()).role("heading").level(1).font(TextStyle::new(22.0, 600.0)).color(p.text));
                if let Some(msg) = &cloud.action_status {
                    body = body.child(col().w_full().padding(10.0).radius(8.0).fill(p.hover).border(1.0, p.accent)
                        .child(line(msg.clone()).font(TextStyle::new(12.5, 520.0)).color(p.text)));
                }
                if cloud.cdn_sites.is_empty() {
                    body = body.child(section_row("pc-sec-cdn".to_owned(), local("شبکه توزیع محتوا (CDN)","CDN sites"), local("هیچ سایت CDN ثبت نشده است.","No CDN sites found.").to_owned(), None));
                } else {
                    for c in &cloud.cdn_sites {
                        let cid = c.id.clone();
                        let cdom = c.domain.clone();
                        let curl = if c.domain.starts_with("http") { c.domain.clone() } else { format!("https://{}", c.domain) };
                        body = body.child(col().key(format!("pc-cdn-{}", c.id)).w_full().gap(8.0).padding(14.0).radius(10.0)
                            .fill(p.standard.surface).border(1.0, p.hover)
                            .child(row().dir(rune::Direction::Ltr).w_full().justify_between().center_y()
                                .child(text(c.domain.clone()).dir(rune::Direction::Ltr).font(TextStyle::new(14.5, 600.0)).color(p.text))
                                .child(status_pill(&c.status)))
                            .child(line(format!("{} {} | {} GB | {} {}", local("پلن","Plan"), c.plan_name, c.traffic_gb, c.monthly_price, local("تومان/ماه","T/mo"))).font(TextStyle::new(12.5, 440.0)).color(p.muted))
                            .child(row().dir(d).gap(8.0)
                                .child(row().key(format!("pc-purge-{}", c.id)).role("button").label(local("پاک‌سازی کش","Purge cache")).h(28.0).px(10.0).radius(6.0)
                                    .fill(p.bg_base).border(1.0, p.hover).hover(p.pressed).center()
                                    .on_press(move |_s: &mut App, _tx: &mut Tx| crate::paasta_cloud_cli::run_quick_action(format!("پاک‌سازی کش {cdom}"), vec!["cdn".into(), "purge".into(), cid.clone(), "--paths".into(), "/".into(), "--yes".into()]))
                                    .child(text(local("پاک‌سازی کش","Purge cache")).dir(d).font(TextStyle::new(12.0, 520.0)).color(p.text)))
                                .child(row().key(format!("pc-cdno-{}", c.id)).role("button").label(local("باز کردن سایت","Open site")).h(28.0).px(10.0).radius(6.0)
                                    .fill(p.bg_base).border(1.0, p.hover).hover(p.pressed).center()
                                    .on_press(move |_s: &mut App, _tx: &mut Tx| crate::paasta_cloud_cli::open_external_url(curl.clone()))
                                    .child(text(local("باز کردن سایت","Open site")).dir(d).font(TextStyle::new(12.0, 520.0)).color(p.accent)))));
                    }
                }
                let dom_text = if cloud.domains.is_empty() {
                    local("هیچ دامنه ثبت‌شده‌ای یافت نشد.","No registered domains found.").to_owned()
                } else {
                    cloud.domains.iter().map(|dm| format!("• {dm}")).collect::<Vec<_>>().join("\n")
                };
                body = body.child(section_row("pc-sec-domains".to_owned(), local("دامنه‌ها","Domains"), dom_text, None));
                body
            }
            3 => {
                let mut body = col().w_full().gap(12.0)
                    .child(line(local("عملیات و لاگ‌های زنده","Operations & live logs").to_owned()).role("heading").level(1).font(TextStyle::new(22.0, 600.0)).color(p.text));
                let mut picker = row().dir(d).w_full().gap(8.0).center_y();
                for proj in &cloud.projects {
                    let pname = proj.name.clone();
                    let active = cloud.logs_project.as_deref() == Some(pname.as_str());
                    let chip = row().key(format!("pc-logchip-{pname}")).role("button").label(pname.clone())
                        .h(30.0).px(12.0).radius(8.0).center()
                        .on_press(move |_s: &mut App, _tx: &mut Tx| crate::paasta_cloud_cli::fetch_logs(pname.clone()))
                        .child(text(proj.name.clone()).dir(rune::Direction::Ltr).font(TextStyle::new(12.5, if active { 620.0 } else { 460.0 })).color(if active { p.accent } else { p.text }));
                    picker = picker.child(if active { chip.fill(p.pressed).border(1.0, p.accent) } else { chip.fill(p.standard.surface).border(1.0, p.hover).hover(p.hover) });
                }
                body = body.child(picker);
                let log_content = cloud.logs_text.clone().unwrap_or_else(|| local("یکی از پروژه‌های بالا را انتخاب کنید تا لاگ زندهٔ آن نمایش داده شود.","Select a project above to inspect its live logs.").to_owned());
                body = body.child(col().key("pc-log-box").w_full().padding(14.0).radius(10.0)
                    .fill(p.standard.surface).border(1.0, p.hover)
                    .child(text(log_content).dir(rune::Direction::Ltr).align(Align::Start).w_full().wrap().wrap_anywhere()
                        .font(TextStyle::new(12.0, 420.0)).color(p.muted)));
                body
            }
            4 => col().w_full().gap(12.0)
                .child(line(local("کیف پول و صورتحساب","Wallet & billing").to_owned()).role("heading").level(1).font(TextStyle::new(22.0, 600.0)).color(p.text))
                .child(section_row("pc-sec-wallet".to_owned(), local("موجودی کیف پول پاستا","Paasta wallet balance"),
                    format!("{}: {account_name}\n{}: {wallet_text}", local("صاحب حساب","Account holder"), local("موجودی","Balance")),
                    Some(row().dir(d).gap(8.0)
                        .child(opencode_ui::widgets::button(local("شارژ کیف پول","Top up wallet"), rune_kit::ButtonVariant::Neutral)
                            .on_press(|_s: &mut App, _tx: &mut Tx| crate::paasta_cloud_cli::open_external_url("https://console.paasta.cloud/billing".to_owned()))
                            .build(&crate::palette::kit(p)).key("pc-wallet-topup"))
                        .child(usage_button)))),
            _ => {
                let usage_msg = match (panel_phase, fa) {
                    (1, true) => "ورود را در مرورگر پاستا کامل کنید.",
                    (1, false) => "Complete sign-in in the Paasta browser.",
                    (2, true) => "حساب پاستا تأیید شد.",
                    (2, false) => "Paasta account verified.",
                    (3, true) => "ورود کامل نشد. دوباره تلاش کنید.",
                    (3, false) => "Sign-in did not complete. Try again.",
                    (4, true) => "ورود تأیید شد؛ در صورت نیاز اشتراک را متصل کنید.",
                    (4, false) => "Signed in; connect your existing subscription if needed.",
                    (6, true) => "در حال تنظیم دسترسی اشتراک فعلی...",
                    (6, false) => "Configuring access to existing subscription...",
                    (9, true) => "اتصال به اشتراک موجود تأیید شد.",
                    (9, false) => "Access to existing subscription is verified.",
                    _ if connected => if fa { "اطلاعات زندهٔ اشتراک و کیف پول" } else { "Live subscription and wallet details" },
                    _ => if fa { "برای مشاهدهٔ سهمیه وارد حساب شوید." } else { "Sign in to view your allowance." },
                };
                col().w_full().gap(12.0)
                    .child(line(local("اشتراک و مصرف هوش مصنوعی","AI Subscription & usage").to_owned()).role("heading").level(1).font(TextStyle::new(22.0, 600.0)).color(p.text))
                    .child(section_row("pc-sec-ai".to_owned(), local("سهمیه، اعتبار و کیف پول","Quota, credits & wallet"),
                        usage_msg.to_owned(),
                        Some(col().w_full().gap(10.0)
                            .child(row().dir(d).w_full().px(10.0).py(7.0).gap(6.0).radius(7.0).fill(p.hover).center_y()
                                .child(icon(&ic::OUTLINE_BRAIN, 13.0).color(p.accent))
                                .child(text(local("دسترسی کامل هوش مصنوعی به پاستاکلود فعال است (MCP: paasta-cloud — ۱۱ ابزار)", "Full AI access to PaastaCloud is enabled (MCP: paasta-cloud — 11 tools)"))
                                    .dir(d).align(Align::Start).grow(1.0).min_w(0.0).wrap().font(TextStyle::new(12.0, 500.0)).color(p.text)))
                            .child(paasta_usage_visual_cards(s, p, fa))
                            .children(auth_btn)
                            .children(panel_actions))))
            }
        } };

        let content_col = col().key("paasta-cloud-content").grow(1.0).min_w(0.0).h_full().min_h(0.0)
            .scroll(rune::ScrollSpec { stick_bottom:false }).py(28.0).px(if size[0] < 640.0 { 16.0 } else { 36.0 })
            .child(col().w_full().max_w(760.0).min_w(0.0).gap(12.0)
                .child(tab_body));
        let root = row().key("paasta-cloud-page").role("main").label(label).dir(d).w_full().h_full().min_h(0.0)
            .fill(p.bg_base);
        let divider = col().key("paasta-cloud-divider").w(1.0).h_full().fill(p.hover);
        if size[0] < 640.0 {
            root.child(content_col)
        } else {
            // `row().dir(Dir::Rtl)` automatically places the first child on the RIGHT (Persian)
            // and on the LEFT in LTR (English).
            root.child(sidebar_col).child(divider).child(content_col)
        }
    })
}

/// Top-level `Route::Automations` cached region.
pub(super) fn automations_region(s: &App, p: &Pal, panel_sz: [f32; 2]) -> El {
    let inputs = (
        shell_region_stamp(p),
        [panel_sz[0].to_bits(), panel_sz[1].to_bits()],
        session_view::scroller::gutter("auto-failure-output") > 0.0,
    );
    rune::region_with("automations-panel", inputs, || crate::automations::view::page(s, p, panel_sz))
}

/// Inline `Route::Settings` and popped-out Settings window cached region.
pub(super) fn settings_region(s: &App, p: &Pal, settings_sz: (f32, f32)) -> El {
    // Sync thread-local `ROWS_WRAP` / `COMPACT` before checking the cache so multi-window hits
    // (main vs. popped-out Settings) always keep this window's own panel layout width.
    let narrow = settings_sz.0 > 0.0 && settings_sz.0 < 800.0;
    crate::settings::note_panel_width(if narrow { settings_sz.0 - 8.0 } else { 0.0 }, s.layout.narrow.sm());
    let pages = s.kernel.slots.untracked(&crate::settings::SETTINGS_PAGES);
    let active_page = &pages.page;
    // Only General (Updates fallback) and About
    // (display version / GitHub contributors) read updater revision or contributor counts; gating
    // here keeps background updater ticks from invalidating heavy native pages like Models or Shortcuts.
    let updater_rev = matches!(
        active_page,
        crate::settings::pages::Page::General | crate::settings::pages::Page::About
    )
        // Settings › Updates also says how far a check someone waits on is.
        .then(|| (crate::updater::revision_untracked(s), crate::updater::progress_revision_untracked(s)));
    let about_others = matches!(active_page, crate::settings::pages::Page::About)
        .then(crate::settings::about_others);
    let shortcuts_ver = matches!(active_page, crate::settings::pages::Page::Shortcuts)
        .then(crate::plugin_host::contrib::epoch);
    let active_renderer = matches!(active_page, crate::settings::pages::Page::Appearance)
        .then(|| s.active_renderer());
    #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
    let gui_settings_ver = s.kernel.slots.version(&crate::paasta_gui_settings::GUI_SETTINGS);
    #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]
    let gui_settings_ver = 0u64;
    let inputs = (
        shell_region_stamp(p),
        [settings_sz.0.to_bits(), settings_sz.1.to_bits()],
        crate::speech::listening(s),
        (updater_rev, about_others, shortcuts_ver, active_renderer, project_servers_stamp(), gui_settings_ver),
        crate::plugin_host::ui::view::settings_surfaces_version(s),
        s.kernel.slots.version(&crate::settings::SETTINGS_SPLIT),
        [
            "settings",
            "settings-nav-groups",
            "settings-about-notices",
            "settings-theme-picker-scroll",
            "settings-results-scroll",
        ]
        .map(|k| opencode_ui::scroller::gutter(k) > 0.0),
    );
    rune::region_with("settings-page", inputs, || {
        let page = crate::settings::render_page_lazy(s, p, settings_sz);
        #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
        if let Some(modal) = crate::paasta_gui_settings::active_modal(s, p) {
            return rune::col()
                .key("settings-page-modal-wrap")
                .w_full()
                .h_full()
                .min_w(0.0)
                .min_h(0.0)
                .child(page)
                .child(modal);
        }
        page
    })
}