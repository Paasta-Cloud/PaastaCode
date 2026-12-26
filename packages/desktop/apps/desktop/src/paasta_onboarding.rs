//! First-run onboarding overlay for standalone native PaastaCode.
//!
//! Gated by its own `~/.paastacode/onboarding-v1-done` marker so legacy Electron
//! OpenCode files never suppress the PaastaCode welcome wizard.

use std::path::PathBuf;
use std::sync::OnceLock;

use opencode_kernel::Slot;
use rune::{Align, TextStyle, Tx, col, el, row, text};

use crate::App;
use crate::palette::Pal;

pub(crate) static SHOW_OVERRIDE: Slot<Option<bool>> = Slot::new();

fn marker_path() -> Option<PathBuf> {
    Some(crate::paasta_direct_auth::paasta_home()?.join("onboarding-v1-done"))
}

fn needs_first_run() -> bool {
    static FIRST_RUN: OnceLock<bool> = OnceLock::new();
    *FIRST_RUN.get_or_init(|| !marker_path().is_some_and(|p| p.is_file()))
}

pub(crate) fn is_visible(s: &App) -> bool {
    if !crate::paasta_brand::enabled() || crate::headless() {
        return false;
    }
    match s.kernel.slots.try_get(&SHOW_OVERRIDE).copied().flatten() {
        Some(v) => v,
        None => needs_first_run(),
    }
}

pub(crate) fn open(s: &mut App, tx: &mut Tx) {
    *s.kernel.slots.get_mut(&SHOW_OVERRIDE) = Some(true);
    tx.instant();
}

pub(crate) fn dismiss(s: &mut App, tx: &mut Tx) {
    if let Some(path) = marker_path() {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let _ = std::fs::write(&path, "1\n");
    }
    *s.kernel.slots.get_mut(&SHOW_OVERRIDE) = Some(false);
    tx.instant();
}

pub(crate) fn view(s: &App, p: &Pal) -> Option<rune::El> {
    if !is_visible(s) {
        return None;
    }
    let fa = opencode_i18n::locale().id() == "fa";
    let dir = if fa { rune::Direction::Rtl } else { rune::Direction::Ltr };
    let local = |persian: &'static str, english: &'static str| if fa { persian } else { english };

    let account = crate::view::sidebar::paasta_account_snapshot(s);
    let signed_in = account.is_some();
    let panel_phase = crate::paasta_panel::phase(s);
    let panel_controls = crate::paasta_panel::controls(s);
    let auth_ready = crate::view::regions::paasta_usage_auth_ready(s);

    let lang_btn = |key: &'static str, label: &'static str, id: &'static str| {
        let active = opencode_i18n::locale().id() == id;
        let btn = row()
            .key(key)
            .role("button")
            .label(label)
            .h(32.0)
            .px(14.0)
            .radius(8.0)
            .center()
            .border(1.0, if active { p.accent } else { p.border })
            .fill(if active { p.pressed } else { p.bg_base })
            .hover(p.hover)
            .on_press(move |_s: &mut App, tx: &mut Tx| {
                opencode_i18n::set_locale(id);
                tx.instant();
            })
            .child(
                text(label)
                    .font(TextStyle::new(13.0, if active { 600.0 } else { 450.0 }))
                    .color(if active { p.text } else { p.muted }),
            );
        btn
    };

    let account_card = if let Some(acc) = account {
        let balance_text = match (fa, acc.wallet_toman) {
            (true, Some(v)) => format!("موجودی کیف پول: {} تومان", crate::view::sidebar::paasta_wallet_amount(v)),
            (false, Some(v)) => format!("Wallet balance: {} toman", crate::view::sidebar::paasta_wallet_amount(v)),
            (true, None) => "کیف پول متصل است".to_owned(),
            (false, None) => "Account connected".to_owned(),
        };
        col()
            .key("paasta-onboard-account-connected")
            .w_full()
            .gap(8.0)
            .padding(14.0)
            .radius(10.0)
            .fill(p.bg_base)
            .border(1.0, p.accent)
            .child(
                text(local("حساب پاستاکلود متصل است ✓", "PaastaCloud account connected ✓"))
                    .dir(dir)
                    .font(TextStyle::new(13.5, 600.0))
                    .color(p.accent),
            )
            .child(
                text(acc.name.clone())
                    .dir(dir)
                    .font(TextStyle::new(14.0, 560.0))
                    .color(p.text),
            )
            .child(
                text(balance_text)
                    .dir(dir)
                    .font(TextStyle::new(12.5, 430.0))
                    .color(p.muted),
            )
            .children((panel_controls & 2 != 0).then(|| {
                opencode_ui::widgets::button(
                    local("اتصال اشتراک فعلی و دریافت مدل‌ها", "Connect subscription & load models"),
                    rune_kit::ButtonVariant::Neutral,
                )
                .on_press(crate::paasta_panel::enable_existing_subscription)
                .build(&crate::palette::kit(p))
                .key("paasta-onboard-enable-sub")
                .w_full()
            }))
    } else {
        let auth_caption = match (fa, panel_phase, auth_ready) {
            (true, 1, _) => "در انتظار تأیید ورود در مرورگر...",
            (false, 1, _) => "Waiting for browser sign-in...",
            (true, _, true) => "ورود با پاستاکلود",
            (true, _, false) => "در حال آماده‌سازی ورود...",
            (false, _, true) => "Sign in with PaastaCloud",
            (false, _, false) => "Preparing sign-in...",
        };
        col()
            .key("paasta-onboard-account-guest")
            .w_full()
            .gap(10.0)
            .padding(14.0)
            .radius(10.0)
            .fill(p.bg_base)
            .border(1.0, p.border)
            .child(
                text(local(
                    "برای دریافت خودکار مدل‌های چت، تصویر و ویدیو وارد حساب پاستاکلود شوید.",
                    "Sign in to PaastaCloud to load live chat, image, and video models automatically.",
                ))
                .dir(dir)
                .w_full()
                .wrap()
                .align(Align::Start)
                .font(TextStyle::new(13.0, 440.0))
                .color(p.muted),
            )
            .child(
                opencode_ui::widgets::button(auth_caption, rune_kit::ButtonVariant::Neutral)
                    .disabled(!auth_ready || panel_phase == 1)
                    .on_press(crate::view::regions::start_usage_authentication)
                    .build(&crate::palette::kit(p))
                    .key("paasta-onboard-sign-in")
                    .w_full(),
            )
    };

    let finish_label = if signed_in {
        local("شروع کار با پاستاکد", "Start using PaastaCode")
    } else {
        local("ادامه بدون ورود", "Continue without signing in")
    };

    Some(
        col()
            .key("paasta-onboarding-overlay")
            .role("dialog")
            .label(local("راه‌اندازی اولیه پاستاکد", "PaastaCode setup"))
            .dir(dir)
            .w_full()
            .h_full()
            .center()
            .padding(24.0)
            .fill(p.bg_deep.alpha(0.92))
            .on_press(|_s: &mut App, _tx: &mut Tx| {})
            .child(
                col()
                    .key("paasta-onboarding-card")
                    .w_full()
                    .max_w(500.0)
                    .gap(18.0)
                    .padding(28.0)
                    .radius(16.0)
                    .fill(p.standard.surface)
                    .border(1.0, p.border)
                    .items_center()
                    .child(
                        crate::paasta_brand::paastacloud_logo_view(p.dark, 38.0).unwrap_or_else(
                            || crate::paasta_brand::mark_row(p, 168.0, 0.0),
                        ),
                    )
                    .child(
                        col()
                            .w_full()
                            .gap(6.0)
                            .items_center()
                            .child(
                                text(local("خوش آمدید به پاستاکد", "Welcome to PaastaCode"))
                                    .dir(dir)
                                    .font(TextStyle::new(22.0, 620.0))
                                    .color(p.text),
                            )
                            .child(
                                text(local(
                                    "راه‌اندازی اولیه · محیط بومی، سریع و متصل به سرویس‌های ابری پاستاکلود",
                                    "First-run setup · Fast native workspace connected to PaastaCloud",
                                ))
                                .dir(dir)
                                .w_full()
                                .wrap()
                                .align(Align::Center)
                                .font(TextStyle::new(13.0, 430.0))
                                .color(p.muted),
                            ),
                    )
                    .child(
                        row()
                            .w_full()
                            .justify_center()
                            .gap(8.0)
                            .child(lang_btn("paasta-onboard-lang-fa", "فارسی", "fa"))
                            .child(lang_btn("paasta-onboard-lang-en", "English", "en")),
                    )
                    .child(account_card)
                    .child(el().w_full().h(1.0).fill(p.border))
                    .child(
                        opencode_ui::widgets::button(finish_label, rune_kit::ButtonVariant::Neutral)
                            .on_press(dismiss)
                            .build(&crate::palette::kit(p))
                            .key("paasta-onboard-finish")
                            .w_full(),
                    ),
            ),
    )
}
