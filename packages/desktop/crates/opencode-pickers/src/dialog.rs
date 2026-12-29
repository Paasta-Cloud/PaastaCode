//! The model picker: Desktop's `DialogSelectModel` (`providers/models/select-dialog.tsx:629-1124`,
//! `select-dialog.css`), a dialog centred over the scrim rather than a popover on the composer.
//!
//! - **The dialog** (`select-dialog.css:40-45`, `shell/commands/dialog.css:6-12`): 480 wide
//!   and 480 tall, less 24 and 96 in a small window, 12 pt corners on `bg-base`, floating.
//! - **The search** (`select-dialog.css:49-96`): Search models, with Connect an integration and
//!   Manage models at its end, and a hairline under it.
//! - **The list** (`select-dialog.css:98-187`): Favorites, Recent, then each provider, under
//!   headers that stick for the whole list; 28 pt rows with the check before the name, and on
//!   the lit row its effort, "Default ›", whose flyout ([`super::flyout`]) opens beside it.

use std::any::TypeId;
use std::hash::{Hash, Hasher};
use std::ops::Range;
use std::sync::atomic::{AtomicBool, Ordering};

use opencode_kit::model::{effort_label, is_default_effort};
use opencode_search::case_fold::{contains_fold, lower_query};
use opencode_ui::palette::{Elevate as _, Pal};
use opencode_ui::popover::{self as pop, LIST};
use opencode_ui::style::UI;
use opencode_ui::virtual_key::with_prefixed_key;
use rune::{El, Icon, Span, Spring, Transition, Tx, col, el, icon, rich, row, text};
use rune_theme_opencode::icons as ic;
use rustc_hash::FxHasher;

use super::{FAVORITES, FREE, Item, Kind, ModelAction, PickerHost, WorkspaceRole, flyout, hover, workspace};

/// `<Dialog size="large" fit>` (`select-dialog.tsx`): the large size, 32 short of a narrower window
/// and 96 short of a shorter one (the scrim's padding). It fits its rows up to the size's
/// height, its top edge where the full-height dialog's would be (`dialog.css:166-176`).
const SIZE: opencode_ui::dialog::DialogSize = opencode_ui::dialog::DialogSize::Large;
/// `search-list-empty`: "No model results" in the middle of 120 pt.
const EMPTY_H: f32 = 120.0;
/// `model-dialog-variant`: the lit row's effort is at most 120 wide.
const VARIANT_W: f32 = 120.0;
/// The favorite star after a model's name: smaller than the 16 pt slot, so it sits at the
/// name's cap height rather than over it.
const STAR: f32 = 12.0;

static STAR_FILLED: Icon = Icon {
    name: "star-filled",
    view: 16.0,
    body: r#"<path d="M8 2.25L9.85 6L13.98 6.6L10.99 9.52L11.69 13.63L8 11.69L4.31 13.63L5.01 9.52L2.02 6.6L6.15 6Z" fill="currentColor" stroke="currentColor" stroke-linejoin="round"/>"#,
};

/// A favorite model's star, where it isn't already under Favorites (a search lists each model
/// under its provider). Desktop's dialog shows no mark here, so a search can't tell which of a
/// model's providers is the favorite without opening its flyout; this mark is Rune's addition.
pub(super) fn favorite_star(p: &Pal) -> El {
    icon(&STAR_FILLED, STAR).key("favorite").color(p.icon_muted)
}

/// The scrim, the dialog and the lit model's flyout, while the model picker is open.
pub fn layer<S: PickerHost>(s: &S, p: &Pal) -> Vec<El> {
    let flyout = flyout::view(s, p);
    let has_flyout = flyout.is_some();
    // A press on the scrim closes it and hands focus back to the composer, as Desktop's picker
    // does on an outside click.
    let scrim = col().key("picker-model-scrim").absolute(0.0, 0.0).w_full().h_full().px(20.0).py(24.0).center()
        .fill(p.scrim)
        .transition(Transition::none())
        // Omit the scrim's implicit modal `dialog` role (avoiding a nested dialog around
        // `picker-model`) while keeping `.modal_tx` here for outside-click dismissal and flyout
        // hover tracking.
        .role("none")
        .focusable(false)
        .on_press(|s: &mut S, tx: &mut Tx| {
            tx.instant();
            s.close_picker(true);
        })
        // Desktop's dialog: Tab cycles its search, Connect and Manage; Escape or a press outside
        // closes it and the composer takes the keys back. The modal is the scrim rather than the
        // dialog, as Desktop's overlay holds both, so the pointer over the scrim still reaches the
        // flyout's watch (`hover::watch`) and the flyout drawn after it.
        .escape_band(rune::EscapeBand::MODAL)
        .modal_tx(true, |s: &mut S, tx: &mut Tx| {
            tx.instant();
            if s.pickers().header_menu.is_open() {
                workspace::dispatch_header_menu(s, workspace::HeaderMenuEvent::Close, tx);
            } else {
                s.close_picker(true);
            }
        })
        // Large responsive centered modal box that never clips at top/bottom.
        .child(col().key("picker-model-box").w_frac(0.95).max_w(960.0).h_full().max_h(660.0).min_w(0.0).min_h(0.0).child(dialog(s, p, has_flyout)));
    let mut out = vec![hover::watch::<S>(scrim)];
    out.extend(flyout);
    out
}

mod dialog_ops {
    use opencode_ui::palette::Pal;
    use rune::{El, Tx};

    use super::super::{ModelAction, PickerHost, Pickers, flyout, hover, workspace};

    pub(super) trait DialogOps {
        fn pickers(&self) -> &Pickers;
        fn flyout_active(&self) -> bool;
        fn picker_active(&self) -> Option<String>;
        fn model_actions(&self) -> Vec<ModelAction>;
        fn model_action(&self, p: &Pal, action: ModelAction) -> El;
        fn wire_search_field(&self, field: El) -> El;
        fn wire_dialog(&self, dialog: El) -> El;
        fn list(&self, p: &Pal) -> El;
        fn wire_model_row(&self, row: El, key: &str) -> El;
    }

    const _: Option<&dyn DialogOps> = None;

    impl<S: PickerHost> DialogOps for S {
        fn pickers(&self) -> &Pickers { <S as PickerHost>::pickers(self) }
        fn flyout_active(&self) -> bool { flyout::active_option_key(self).is_some() }
        fn picker_active(&self) -> Option<String> { <S as PickerHost>::picker_active(self) }
        fn model_actions(&self) -> Vec<ModelAction> { self.picker_model_actions() }
        fn model_action(&self, p: &Pal, action: ModelAction) -> El { super::model_action::<S>(p, action) }
        fn wire_search_field(&self, field: El) -> El {
            field
                .on_edit(|s: &mut S| &mut s.pickers_mut().search)
                .on_input_change(|s: &mut S, _: &mut Tx| s.pickers_mut().query_changed())
                .on_input_key(|s: &mut S, ev, tx| s.picker_key(ev, tx) || s.picker_search_key(ev, tx))
                .on_focus_change(|s: &mut S, focused: bool, tx: &mut Tx| {
                    if focused && <S as PickerHost>::pickers(s).hover.is_composing() {
                        s.pickers_mut().hover.set_ime_preedit("");
                        tx.instant();
                    }
                })
        }
        fn wire_dialog(&self, dialog: El) -> El {
            dialog
                // Presses on its own space stay in it, off the scrim.
                .on_press(|_: &mut S| {})
                .on_key(workspace::header_menu_key::<S>)
        }
        fn list(&self, p: &Pal) -> El { super::list::<S>(self, p) }
        fn wire_model_row(&self, row: El, key: &str) -> El {
            let pick = key.to_owned();
            let row = row.on_press(move |s: &mut S, tx: &mut Tx| s.choose_picker_tx(&pick, tx));
            hover::row::<S>(row, key).children(flyout::anchor(self, key))
        }
    }
}

#[allow(dead_code)]
#[inline(never)]
fn dialog_inner(s: &dyn dialog_ops::DialogOps, p: &Pal, has_flyout: bool) -> El {
    let pk = s.pickers();
    // Keep `active_descendant` scoped to the controlled `picker-options` listbox; while navigating
    // `#effort-flyout`, focus and `active_descendant` live on the flyout `menu` itself.
    let flyout_active = has_flyout && s.flyout_active();
    let preedit = (flyout_active && !pk.search.focused).then(|| pk.hover.ime_preedit()).flatten();
    let active_desc = (!flyout_active)
        .then(|| s.picker_active().map(|k| format!("option-{k}")))
        .flatten();
    let placeholder = if preedit.is_some() { "" } else { opencode_i18n::t!("dialog.model.search.placeholder") };
    let mut field = pop::search_field(p, "picker-search", &pk.search, placeholder)
        .label_static(opencode_i18n::t!("dialog.model.search.placeholder"))
        .role("combobox")
        .has_popup(rune::HasPopup::Listbox)
        .auto_complete(rune::AutoComplete::List)
        .expanded(true)
        .controls("picker-options");
    if flyout_active {
        // Keep the OS/web IME active at `#picker-search` while `#effort-flyout` holds focus so
        // CJK/dead-key compositions route through `App::on_ime` -> `PickerHost::picker_ime`.
        field = field.ime_cursor();
    }
    if let Some(id) = active_desc {
        field = field.active_descendant(id);
    }
    let field = s.wire_search_field(field);
    let mut search_slot = row().key("picker-search-slot").grow(1.0).shrink().min_w(0.0).h_full().center_y().child(field);
    if let Some(pre) = preedit {
        let (a, b) = pk.search.range();
        let mut shown = String::with_capacity(pk.search.text.len() - (b - a) + pre.len());
        shown.push_str(&pk.search.text[..a]);
        shown.push_str(pre);
        shown.push_str(&pk.search.text[b..]);
        search_slot = search_slot.child(
            row()
                .key("picker-search-preedit")
                .pin(Some(0.0), Some(0.0), Some(0.0), Some(0.0))
                .center_y()
                .fill(p.bg_base)
                .transition(Transition::none())
                .inert()
                .a11y_hidden()
                .child(
                    rich(shown, vec![Span::new(a, a + pre.len()).underline(p.text)])
                        .key("text")
                        .font(UI.lh(20.0))
                        .color(p.text)
                        .grow(1.0)
                        .shrink()
                        .min_w(0.0)
                        .truncate(),
                ),
        );
    }
    let trailing: Vec<El> = s.model_actions().into_iter().map(|a| s.model_action(p, a)).collect();
    s.wire_dialog(
        col()
            .key("picker-model")
            .role("dialog")
            .a11y_modal()
            .label_static(opencode_i18n::t!("dialog.model.select.title"))
            .w_full()
            .shrink()
            .min_h(0.0)
            .radius(LIST.radius())
            .fill(p.bg_base)
            .elevate(p.overlay)
            .transition(Transition::none())
            .motion(Spring::NONE)
            .instant_changes(),
    )
    .child(
        col()
            .w_full()
            .shrink()
            .min_h(0.0)
            .clip_rounded(LIST.radius())
            .child(pop::search_row(p, "picker-search-row", search_slot, trailing))
            .child(s.list(p)),
    )
}

static BRAND_MENU_OPEN: AtomicBool = AtomicBool::new(false);

fn modal_header<S: PickerHost>(p: &Pal, count: usize) -> El {
    let fa = opencode_i18n::locale().id() == "fa";
    let d = if fa { rune::Direction::Rtl } else { rune::Direction::Ltr };
    let title = if fa { "انتخاب مدل" } else { "Select model" };
    let sub = if fa { format!("{count} مدل") } else { format!("{count} models") };
    let close_btn = row().key("picker-modal-close").role("button").label(if fa { "بستن" } else { "Close" })
        .size(28.0, 28.0).radius(6.0).center().hover(p.hover).press(p.pressed)
        .on_press(|s: &mut S, tx: &mut Tx| { tx.instant(); s.close_picker(true); })
        .child(icon(&ic::CLOSE, 15.0).color(p.icon_muted));
    row().key("picker-modal-header").dir(d).w_full().h(48.0).px(16.0).gap(10.0).center_y().justify_between()
        .child(row().dir(d).gap(8.0).center_y()
            .child(text(title).dir(d).font(opencode_ui::dialog::TITLE).color(p.text))
            .child(row().px(7.0).py(2.0).radius(999.0).fill(p.hover)
                .child(text(sub).dir(d).font(rune::TextStyle::new(11.0, 500.0)).color(p.muted))))
        .child(close_btn)
}

fn brand_trigger_and_panel<S: PickerHost>(p: &Pal, d: rune::Direction, fa: bool, brand: u8) -> (El, Option<El>) {
    let open = BRAND_MENU_OPEN.load(Ordering::Relaxed);
    let label = super::host::models::BRAND_FILTERS
        .get(brand as usize)
        .map(|(_, l)| if brand == 0 && !fa { "All" } else { *l })
        .unwrap_or(if fa { "همه" } else { "All" });
    let trig = row().key("picker-brand-trigger").role("button").label(label)
        .h(26.0).px(10.0).gap(6.0).radius(6.0).center_y()
        .fill(if brand != 0 || open { p.accent.alpha(0.14) } else { p.bg_base })
        .border(1.0, if brand != 0 || open { p.accent } else { p.border_muted })
        .hover(p.hover)
        .on_press(|_s: &mut S, tx: &mut Tx| {
            BRAND_MENU_OPEN.store(!BRAND_MENU_OPEN.load(Ordering::Relaxed), Ordering::Relaxed);
            tx.instant();
        })
        .child(text(format!("{} {label}", if fa { "برند:" } else { "Brand:" })).dir(d)
            .font(rune::TextStyle::new(11.5, 520.0)).color(if brand != 0 { p.accent } else { p.text }))
        .child(icon(&ic::CHEVRON_DOWN, 12.0).color(p.muted).icon_rotation(if open { std::f32::consts::PI } else { 0.0 }));
    let panel = open.then(|| {
        let items: Vec<El> = super::host::models::BRAND_FILTERS.iter().copied().enumerate()
            .map(|(idx, (_, lbl))| {
                let id = idx as u8;
                let active = brand == id;
                let title = if id == 0 && !fa { "All" } else if id == 0 { "همهٔ برندها" } else { lbl };
                row().key(format!("picker-brand-opt-{id}")).role("option").label(title)
                    .h(26.0).px(10.0).gap(5.0).radius(999.0).center_y()
                    .fill(if active { p.accent.alpha(0.18) } else { p.layer2 })
                    .border(1.0, if active { p.accent } else { p.border_muted })
                    .hover(p.hover)
                    .on_press(move |s: &mut S, tx: &mut Tx| {
                        super::host::models::MODEL_BRAND.store(id, Ordering::Relaxed);
                        BRAND_MENU_OPEN.store(false, Ordering::Relaxed);
                        s.pickers_mut().clear_items_cache();
                        s.pickers_mut().query_changed();
                        tx.instant();
                    })
                    .children(active.then(|| icon(&ic::CHECK, 11.0).color(p.accent)))
                    .child(text(title).dir(if id == 0 { d } else { rune::Direction::Ltr })
                        .font(rune::TextStyle::new(11.5, if active { 600.0 } else { 460.0 }))
                        .color(if active { p.accent } else { p.text }))
            })
            .collect();
        let rows: Vec<El> = items
            .chunks(6)
            .map(|chunk| row().dir(d).w_full().min_w(0.0).gap(6.0).children(chunk.to_vec()))
            .collect();
        col().key("picker-brand-panel").dir(d).w_full().min_w(0.0).px(10.0).py(8.0).gap(6.0).radius(8.0)
            .fill(p.bg_base).border(1.0, p.border_muted)
            .children(rows)
    });
    (trig, panel)
}

fn category_and_sort_bar<S: PickerHost>(s: &S, p: &Pal) -> El {
    let fa = opencode_i18n::locale().id() == "fa";
    let tab = super::host::models::MODEL_TAB.load(Ordering::Relaxed);
    let sort = super::host::models::MODEL_SORT.load(Ordering::Relaxed);
    let brand = super::host::models::MODEL_BRAND.load(Ordering::Relaxed);
    let d = if fa { rune::Direction::Rtl } else { rune::Direction::Ltr };
    let (mut c_chat, mut c_credit, mut c_img, mut c_vid, mut c_paid) = (0usize, 0usize, 0usize, 0usize, 0usize);
    for m in s.pickers().catalog.models.iter() {
        match super::host::models::model_kind(m) {
            1 => c_img += 1,
            2 => c_vid += 1,
            _ => c_chat += 1,
        }
        if super::host::models::is_credit_model(m) {
            c_credit += 1;
        }
        if super::host::models::is_paid_wallet_model(m) {
            c_paid += 1;
        }
    }
    let mut tabs: Vec<(u8, String)> = Vec::with_capacity(5);
    if fa {
        tabs.push((0, format!("همه چت · {c_chat}")));
        if c_credit > 0 {
            tabs.push((4, format!("کریدیتی · {c_credit}")));
        }
        tabs.push((3, format!("کیف پول · {c_paid}")));
        tabs.push((1, format!("تصویرساز · {c_img}")));
        tabs.push((2, format!("ویدیوساز · {c_vid}")));
    } else {
        tabs.push((0, format!("All Chat · {c_chat}")));
        if c_credit > 0 {
            tabs.push((4, format!("Credit · {c_credit}")));
        }
        tabs.push((3, format!("Wallet · {c_paid}")));
        tabs.push((1, format!("Image · {c_img}")));
        tabs.push((2, format!("Video · {c_vid}")));
    }
    if tab == 4 && c_credit == 0 {
        super::host::models::MODEL_TAB.store(0, Ordering::Relaxed);
    }
    let sorts: [(u8, &'static str); 5] = if fa {
        [(0, "پیش‌فرض"), (1, "ارزان‌ترین"), (2, "گران‌ترین"), (3, "به‌صرفه‌ترین"), (4, "قوی‌ترین")]
    } else {
        [(0, "Default"), (1, "Cheapest"), (2, "Priciest"), (3, "Best value"), (4, "Strongest")]
    };
    let tab_btn = |(id, label): (u8, String)| {
        let active = tab == id;
        let el_btn = row().key(format!("picker-tab-{id}")).role("button").label(label.clone())
            .grow(1.0).h(30.0).px(12.0).radius(6.0).center()
            .on_press(move |s: &mut S, tx: &mut Tx| {
                super::host::models::MODEL_TAB.store(id, Ordering::Relaxed);
                s.pickers_mut().clear_items_cache();
                s.pickers_mut().query_changed();
                tx.instant();
            })
            .child(text(label).dir(d).font(rune::TextStyle::new(12.5, if active { 560.0 } else { 440.0 }))
                .color(if active { p.text } else { p.muted }));
        if active { el_btn.fill(p.layer2).elevate(p.raised) } else { el_btn.hover(p.hover) }
    };
    let sort_btn = |(id, label): (u8, &'static str)| {
        let active = sort == id;
        let el_btn = row().key(format!("picker-sort-{id}")).role("button").label(label)
            .h(24.0).px(10.0).radius(5.0).center()
            .on_press(move |s: &mut S, tx: &mut Tx| {
                super::host::models::MODEL_SORT.store(id, Ordering::Relaxed);
                s.pickers_mut().clear_items_cache();
                s.pickers_mut().query_changed();
                tx.instant();
            })
            .child(text(label).dir(d).font(rune::TextStyle::new(11.5, if active { 560.0 } else { 430.0 }))
                .color(if active { p.text } else { p.faint }));
        if active { el_btn.fill(p.row_active) } else { el_btn.hover(p.hover) }
    };
    let (brand_trig, brand_panel) = brand_trigger_and_panel::<S>(p, d, fa, brand);
    col().key("picker-filters").w_full().gap(8.0).px(16.0).py(10.0)
        .child(row().dir(d).w_full().gap(3.0).padding(3.0).radius(8.0).fill(p.bg_base)
            .children(tabs.into_iter().map(tab_btn)))
        .child(row().dir(d).w_full().justify_between().gap(8.0).center_y()
            .child(row().dir(d).gap(4.0).center_y()
                .child(text(if fa { "مرتب‌سازی:" } else { "Sort:" }).dir(d)
                    .font(rune::TextStyle::new(11.5, 430.0)).color(p.faint).pr(4.0))
                .children(sorts.into_iter().map(sort_btn)))
            .child(brand_trig))
        .children(brand_panel)
}

fn modal_cards<S: PickerHost>(s: &S, p: &Pal, items: &[Item]) -> El {
    let fa = opencode_i18n::locale().id() == "fa";
    let d = if fa { rune::Direction::Rtl } else { rune::Direction::Ltr };
    let pk = s.pickers();
    let selected = pk.standard_key(&s.picker_current(Kind::Model));
    if items.is_empty() {
        return col().key("picker-empty").w_full().grow(1.0).center().py(48.0)
            .child(text(opencode_i18n::t!("dialog.model.empty")).font(UI).color(p.muted));
    }
    let card = |item: &Item| {
        let key = item.key.clone();
        let pick = key.clone();
        let is_selected = item.key == selected;
        let (clean_label, rate_badge) = match item.label.split_once(" || ") {
            Some((name, badge)) => (name, badge),
            None => (item.label.as_str(), ""),
        };
        let parts: Vec<&str> = rate_badge.split(" · ").filter(|s| !s.is_empty()).collect();
        let credit_part = parts.iter().copied().find(|s| s.ends_with('x'));
        let tab = super::host::models::MODEL_TAB.load(Ordering::Relaxed);
        let is_free = parts.iter().any(|s| *s == "رایگان");
        let is_wallet = !is_free && (tab == 3 || parts.iter().any(|s| *s == "کیف پول") || rate_badge.contains("هر تصویر") || rate_badge.contains("هر ثانیه"));
        let is_sub = !is_free && tab != 3 && parts.iter().any(|s| *s == "اشتراکی");
        let price_part = parts.iter().copied().find(|s| !s.ends_with('x') && *s != "کیف پول" && *s != "اشتراکی" && *s != "رایگان");
        let is_high = credit_part.and_then(|s| s.strip_suffix('x')).and_then(|v| v.trim().parse::<f64>().ok()).is_some_and(|v| v >= 5.0);
        let cat_model = pk.catalog.models.find_key(&key);
        let has_image = cat_model.is_some_and(|m| m.inputs.supports_image());
        let has_pdf = cat_model.is_some_and(|m| m.inputs.supports_pdf());
        let has_reasoning = cat_model.is_some_and(|m| !m.variants.is_empty());
        let has_tools = cat_model.is_some_and(|m| m.tools());
        let stripped = key
            .strip_prefix("paasta-api/")
            .or_else(|| key.strip_prefix("paasta/"))
            .or_else(|| key.strip_prefix("paasta-api:"))
            .or_else(|| key.strip_prefix("paasta:"))
            .or_else(|| key.split_once(':').map(|(_, rest)| rest))
            .unwrap_or(&key);
        let maker = stripped.split('/').next().unwrap_or("");
        let mark_icon = opencode_ui::provider_mark::icon_for(maker, Some(stripped), Some(stripped))
            .or_else(|| opencode_ui::provider_mark::icon_for("openrouter", None, Some(stripped)))
            .unwrap_or_else(|| {
                if super::parse_stream::hide_opencode_providers() {
                    &opencode_ui::brand::MARK
                } else {
                    opencode_ui::provider_mark::mark(stripped)
                }
            });
        let cap_pill = |lbl: &'static str| {
            row().px(5.5).py(1.5).radius(4.0).fill(p.layer2).center_y()
                .child(text(lbl).dir(d).font(rune::TextStyle::new(10.0, 500.0)).color(p.muted))
        };
        let top = row().dir(rune::Direction::Ltr).w_full().gap(10.0).center_y().justify_between()
            .child(row().dir(rune::Direction::Ltr).grow(1.0).min_w(0.0).gap(10.0).center_y()
                .child(row().size(30.0, 30.0).radius(7.0).fill(if is_selected { p.layer3 } else { p.layer2 }).center()
                    .child(icon(mark_icon, 18.0).color(if is_selected { p.accent } else { p.icon_muted })))
                .child(col().grow(1.0).min_w(0.0).gap(3.0)
                    .child(row().dir(rune::Direction::Ltr).gap(6.0).center_y()
                        .child(text(clean_label.to_owned()).dir(rune::Direction::Ltr)
                            .font(rune::TextStyle::new(13.5, if is_selected { 580.0 } else { 490.0 }))
                            .color(p.text).truncate())
                        .children(is_selected.then(|| icon(&ic::CHECK, 14.0).color(p.accent))))
                    .child(row().dir(d).gap(5.0).center_y().wrap()
                        .children(is_free.then(|| {
                            row().px(5.5).py(1.5).radius(4.0).fill(p.accent.alpha(0.18)).center_y()
                                .child(text(if fa { "رایگان" } else { "Free" }).dir(d)
                                    .font(rune::TextStyle::new(10.0, 560.0)).color(p.accent))
                        }))
                        .children(is_wallet.then(|| {
                            row().px(5.5).py(1.5).radius(4.0).fill(p.warning.alpha(0.14)).center_y()
                                .child(text(if fa { "کیف پول" } else { "Wallet" }).dir(d)
                                    .font(rune::TextStyle::new(10.0, 560.0)).color(p.warning))
                        }))
                        .children((!is_free && !is_wallet && is_sub).then(|| {
                            row().px(5.5).py(1.5).radius(4.0).fill(p.accent.alpha(0.14)).center_y()
                                .child(text(if fa { "کریدیت" } else { "Credit" }).dir(d)
                                    .font(rune::TextStyle::new(10.0, 560.0)).color(p.accent))
                        }))
                        .children(has_image.then(|| cap_pill(if fa { "عکس" } else { "Image" })))
                        .children(has_pdf.then(|| cap_pill(if fa { "فایل" } else { "File" })))
                        .children(has_reasoning.then(|| cap_pill(if fa { "تفکر" } else { "Think" })))
                        .children(has_tools.then(|| cap_pill(if fa { "ابزار" } else { "Tools" }))))))
            .child(row().dir(d).gap(6.0).center_y()
                .children(credit_part.map(|c|
                    row().px(7.0).py(2.5).radius(5.0)
                        .fill(if is_high { p.warning.alpha(0.14) } else { p.accent.alpha(0.14) }).center_y()
                        .child(text(if fa { format!("{c} کریدیت") } else { format!("{c} credit") }).dir(d)
                            .font(rune::TextStyle::new(11.0, 560.0))
                            .color(if is_high { p.warning } else { p.accent }))))
                .children(price_part.map(|pr| {
                    let formatted = if let Some(rest) = pr.strip_prefix("1M: ") {
                        if let Some((inp, out)) = rest.split_once('/') {
                            if fa { format!("{inp} / {out} ت · ۱M") } else { format!("{inp} / {out} T · 1M") }
                        } else { rest.to_owned() }
                    } else { pr.to_owned() };
                    row().px(7.0).py(2.5).radius(5.0).fill(p.hover).center_y()
                        .child(text(formatted).dir(d)
                            .font(rune::TextStyle::new(11.0, 480.0))
                            .color(p.muted))
                })));
        let base = row().key(format!("modal-opt-{}", key)).role("option").label(clean_label.to_owned()).checked(is_selected)
            .w_full().min_w(0.0).px(10.0).py(9.0).radius(8.0)
            .on_press(move |s: &mut S, tx: &mut Tx| s.choose_picker_tx(&pick, tx))
            .child(top);
        if is_selected {
            base.fill(p.row_active)
        } else {
            base.hover(p.hover).press(p.pressed)
        }
    };
    col().key("picker-modal-scroll").grow(1.0).w_full().min_w(0.0).min_h(0.0)
        .scroll(rune::ScrollSpec { stick_bottom: false })
        .px(10.0).py(6.0).gap(2.0)
        .children(items.iter().map(card))
}

fn modal_footer(p: &Pal, count: usize) -> El {
    let fa = opencode_i18n::locale().id() == "fa";
    let d = if fa { rune::Direction::Rtl } else { rune::Direction::Ltr };
    let tab = super::host::models::MODEL_TAB.load(Ordering::Relaxed);
    let hint = match (tab, fa) {
        (4, true) => "مدل‌های کریدیتی · کسر مستقیم از سهمیهٔ اشتراک پاستاکلود (بدون کسر از کیف پول)",
        (4, false) => "Credit models · billed to your PaastaCloud subscription quota (not wallet)",
        (3, true) => "مدل‌های چت و کدنویسی با پرداخت از کیف پول (بدون مصرف سهمیهٔ کریدیت؛ تصویر و ویدیو در تب‌های مجزا)",
        (3, false) => "Chat & coding models paid from wallet balance (without spending credit quota; image/video in separate tabs)",
        (1, true) => "مدل‌های تصویرساز · کاتالوگ و تعرفه زنده از حساب متصل پاستاکلود",
        (1, false) => "Image models · live catalog & pricing from connected PaastaCloud account",
        (2, true) => "مدل‌های ویدیوساز · کاتالوگ و تعرفه زنده از حساب متصل پاستاکلود",
        (2, false) => "Video models · live catalog & pricing from connected PaastaCloud account",
        (_, true) => "مدل‌های چت و کدنویسی · اشتراک، رایگان و کیف پول (کلید AI API اختیاری از تنظیمات ← ارائه‌دهندگان)",
        (_, false) => "Chat & Agent models · plan, free & wallet (optional AI API key in Settings › Providers)",
    };
    let right = if fa { format!("{count} مورد · Esc برای بستن") } else { format!("{count} shown · Esc to close") };
    row().key("picker-modal-footer").dir(d).w_full().h(34.0).px(16.0).gap(12.0).center_y().justify_between()
        .fill(p.bg_base)
        .child(text(hint).dir(d).font(rune::TextStyle::new(11.0, 440.0))
            .color(if tab == 0 { p.muted } else { p.warning }).truncate())
        .child(text(right).dir(d).font(rune::TextStyle::new(10.5, 430.0)).color(p.faint))
}

fn dialog<S: PickerHost>(s: &S, p: &Pal, has_flyout: bool) -> El {
    use dialog_ops::DialogOps as _;
    let pk = s.pickers();
    let items = s.picker_items_for(Kind::Model);
    let flyout_active = has_flyout && s.flyout_active();
    let preedit = (flyout_active && !pk.search.focused).then(|| pk.hover.ime_preedit()).flatten();
    let active_desc = (!flyout_active)
        .then(|| s.picker_active().map(|k| format!("option-{k}")))
        .flatten();
    let placeholder = if preedit.is_some() { "" } else { opencode_i18n::t!("dialog.model.search.placeholder") };
    let mut field = pop::search_field(p, "picker-search", &pk.search, placeholder)
        .label_static(opencode_i18n::t!("dialog.model.search.placeholder"))
        .role("combobox")
        .has_popup(rune::HasPopup::Listbox)
        .auto_complete(rune::AutoComplete::List)
        .expanded(true)
        .controls("picker-options");
    if flyout_active {
        field = field.ime_cursor();
    }
    if let Some(id) = active_desc {
        field = field.active_descendant(id);
    }
    let field = s.wire_search_field(field);
    let search_slot = row().key("picker-search-slot").grow(1.0).shrink().min_w(0.0).h_full().center_y().child(field);
    let trailing: Vec<El> = s.model_actions().into_iter().map(|a| s.model_action(p, a)).collect();
    s.wire_dialog(
        col()
            .key("picker-model")
            .role("dialog")
            .a11y_modal()
            .label_static(opencode_i18n::t!("dialog.model.select.title"))
            .w_full()
            .h_full()
            .min_w(0.0)
            .min_h(0.0)
            .radius(12.0)
            .fill(p.layer1)
            .elevate(p.overlay)
            .transition(Transition::none())
            .motion(Spring::NONE)
            .instant_changes(),
    )
    .child(
        col()
            .w_full()
            .h_full()
            .min_w(0.0)
            .min_h(0.0)
            .clip_rounded(12.0)
            .child(modal_header::<S>(p, items.len()))
            .child(row().w_full().h(1.0).fill(p.border_muted))
            .child(pop::search_row(p, "picker-search-row", search_slot, trailing))
            .child(category_and_sort_bar::<S>(s, p))
            .child(row().w_full().h(1.0).fill(p.border_muted))
            .child(modal_cards::<S>(s, p, &items))
            .child(row().w_full().h(1.0).fill(p.border_muted))
            .child(modal_footer(p, items.len())),
    )
}

/// Exact total height of `items` under `stuck_headers`, used to clamp stale scroll windows when
/// filtering shrinks the list before the scroll reset commits.
#[allow(dead_code)]
fn exact_list_height(items: &[Item], has_ws_header: bool) -> f32 {
    if items.is_empty() {
        return LIST.inset + EMPTY_H;
    }
    let mut h = LIST.inset;
    let mut count = 0usize;
    let mut group = "";
    for item in items {
        if item.group != group {
            let content_h = if has_ws_header && item.workspace == Some(WorkspaceRole::Lead) {
                workspace::lead_header_height(item)
            } else {
                pop::HEADER_H
            };
            h += LIST.head + content_h + if count == 0 { 0.0 } else { LIST.row_gap };
            count += 1;
            group = &item.group;
        }
        h += LIST.row_h + if count == 0 { 0.0 } else { LIST.row_gap };
        count += 1;
    }
    h
}

/// The results under its search, as tall as their rows up to the dialog's height.
#[allow(dead_code)]
fn list<S: PickerHost>(s: &S, p: &Pal) -> El {
    let pk = s.pickers();
    let items = s.picker_items();
    let active = s.picker_active();
    let selected = pk.standard_key(&s.picker_current(Kind::Model));
    let ws_header = s.picker_workspace_header();
    let flyout_model = pk.hover.flyout_model();
    let max_vp_h = (SIZE.height(f32::INFINITY) - (pop::SEARCH_H + 2.0 * LIST.inset + 1.0)).max(240.0);
    let total_h = exact_list_height(&items, ws_header.is_some());
    let mut list = pop::List::new("picker-options", LIST)
        .role("listbox")
        .label(opencode_i18n::t!("dialog.model.select.title"))
        .stuck_headers(p);
    if let Some(window) = pop::ViewportWindow::read_if_overflow("picker-scroll", "picker-options", total_h, max_vp_h) {
        list = list.windowed(window);
    }
    let mut group = "";
    for item in &items {
        let mut is_first_in_group = false;
        if item.group != group {
            let heading = if item.heading.is_empty() { item.group.as_str() } else { item.heading.as_str() };
            let key = format!("group-{}", item.group);
            if item.workspace == Some(WorkspaceRole::Lead)
                && let Some(info) = ws_header.as_ref()
            {
                let first_row_key = Some(format!("option-{}", item.key));
                let h = workspace::lead_header_height(item);
                list.custom_header(p, key, workspace::lead_header(s, p, info, item, first_row_key), h);
            } else {
                list.header(p, key, heading);
            }
            group = &item.group;
            is_first_in_group = true;
        }
        let lit = active.as_deref() == Some(item.key.as_str());
        let has_flyout = flyout_model == Some(item.key.as_str());
        let pin = has_flyout || (is_first_in_group && ws_header.is_some() && item.workspace == Some(WorkspaceRole::Lead));
        let is_selected = item.key == selected;
        let query = &pk.search.text;
        list.option_lazy(lit, pin, || memo_model_row(s, p, item, lit, is_selected, query, has_flyout));
    }
    if items.is_empty() {
        list.other(el().key("picker-empty").w_full().h(EMPTY_H).center().transition(Transition::none())
            .child(text(opencode_i18n::t!("dialog.model.empty")).font(UI).color(p.muted)), EMPTY_H);
    }
    list.slide(s.knobs(), p, &pk.search.text);
    list.on_scroll_offset(hover::watch_scroll(s));
    hover::scroll::<S>(list.build("picker-scroll", f32::MAX).shrink().min_h(0.0))
}

struct ModelRowInputs {
    lit: bool,
    selected: bool,
    starred: bool,
    mark: Option<Range<usize>>,
    budget: Option<(String, bool)>,
    effort: Option<String>,
}

fn memo_model_row<S: PickerHost>(
    s: &S,
    p: &Pal,
    item: &Item,
    lit: bool,
    selected: bool,
    query: &str,
    has_flyout: bool,
) -> El {
    let starred = item.group != FAVORITES && s.pickers().prefs.is_favorite(&item.key);
    let budget = s.model_budget(&item.key);
    let effort = lit.then(|| {
        let raw = s.model_effort(&item.key).unwrap_or_default();
        if is_default_effort(&raw) { opencode_i18n::t!("common.default").to_owned() } else { effort_label(&raw) }
    });
    let mark = search_match(&item.label, query);
    let mut h = FxHasher::default();
    (TypeId::of::<S>(), p.theme, p.generation, p.dark, p.forced, p.readable).hash(&mut h);
    (opencode_i18n::locale().id(), opencode_i18n::direction() as u8).hash(&mut h);
    (item.key.as_str(), item.label.as_str(), item.group.as_str(), item.note.as_str(), item.free, item.latest).hash(&mut h);
    (lit, selected, starred, has_flyout).hash(&mut h);
    (
        mark.as_ref().map(|r| (r.start, r.end)),
        budget.as_ref().map(|(label, reached)| (label.as_str(), *reached)),
        effort.as_deref(),
    )
        .hash(&mut h);
    let inputs = ModelRowInputs { lit, selected, starred, mark, budget, effort };
    // `rune::memo` assigns its ID as the root element's key, preserving `option-*` lookups.
    with_prefixed_key("option-", item.key.as_str(), |key| {
        rune::memo(key, h.finish(), || model_row(s, p, item, inputs))
    })
}

#[inline(never)]
#[allow(dead_code)]
fn model_row_inner(s: &dyn dialog_ops::DialogOps, p: &Pal, item: &Item, inputs: ModelRowInputs) -> El {
    let ModelRowInputs { lit, selected, starred, mark, budget, effort } = inputs;
    let name = match mark {
        Some(r) => rich(item.label.clone(), vec![Span::new(r.start, r.end).color(p.accent)]),
        None => text(item.label.clone()),
    };
    // The Free group's header already says so (`select-dialog.tsx:1136`).
    let show_free_badge = item.free && item.group != FREE;
    let words = row().key("name").grow(1.0).shrink().min_w(0.0).gap(6.0).center_y()
        .child(name.key("label").font(UI).color(p.text).shrink().truncate())
        .children(starred.then(|| favorite_star(p)))
        .children((!item.note.is_empty()).then(|| text(item.note.clone()).key("note").font(UI).color(p.faint).shrink().truncate()))
        .children(show_free_badge.then(|| pop::badge(p, opencode_i18n::t!("model.tag.free"))))
        .children(item.latest.then(|| pop::badge(p, opencode_i18n::t!("model.tag.latest"))));
    let variant = effort.as_ref().map(|label| {
        row().key("variant").shrink().min_w(0.0).max_w(VARIANT_W).center_y()
            .child(text(label.clone()).font(UI).color(p.muted).shrink().truncate())
            .child(icon(&ic::CHEVRON_RIGHT, pop::SLOT).mirror_in_rtl().color(p.icon_muted).offset(0.0, 0.5))
    });
    // `Role::ListBoxOption` is a leaf in Rune's accessibility tree, so include budget, provider
    // note, tags, and current effort in the row's accessible description.
    let mut desc_parts: Vec<&str> = Vec::new();
    if starred {
        desc_parts.push(opencode_i18n::t!("rune.model.favorited"));
    }
    if !item.note.is_empty() {
        desc_parts.push(&item.note);
    }
    if show_free_badge {
        desc_parts.push(opencode_i18n::t!("model.tag.free"));
    }
    if item.latest {
        desc_parts.push(opencode_i18n::t!("model.tag.latest"));
    }
    if let Some(label) = effort.as_deref() {
        desc_parts.push(label);
    }
    if let Some((label, _)) = budget.as_ref() {
        desc_parts.push(label.as_str());
    }
    let mut r = row()
        .role("option")
        .label(item.label.clone())
        .checked(selected)
        .transition(Transition::none())
        .h(LIST.row_h)
        .w_full()
        .pl(LIST.pad_l)
        .pr(LIST.pad_r)
        .gap(LIST.gap)
        .center_y()
        .radius(LIST.row_radius)
        .child(row().key("check").size(pop::SLOT, pop::SLOT).center().children(selected.then(|| icon(&ic::CHECK, pop::SLOT).color(p.icon))))
        .child(words)
        .children((!lit).then_some(budget.as_ref()).flatten().map(|(label, reached)|
            text(label.clone()).font(UI).color(if *reached { p.v2.danger.fg } else { p.faint })))
        .children(variant);
    if !desc_parts.is_empty() {
        r = r.description(desc_parts.join(", "));
    }
    // The pointer on it, and its hover change (not `on_hover`: its commit would animate the
    // highlight from row to row), are the flyout's (`hover::row`).
    s.wire_model_row(r, &item.key)
}

/// A model's row (`select-dialog.tsx:911-979`, `select-dialog.css:177-218`): its check slot, its
/// name with the query marked, its provider after it in Favorites and Recent, Free and Latest,
/// and on the lit row the effort it would run with and a chevron. A press picks it.
fn model_row<S: PickerHost>(s: &S, p: &Pal, item: &Item, inputs: ModelRowInputs) -> El {
    model_row_inner(s, p, item, inputs)
}

/// Where the query first shows in a model's name, ignoring case: the one stretch Desktop's
/// `SearchHighlight` marks (`search-list.tsx:385-411`). None when it isn't there as typed, or
/// when lowercasing moves the name's offsets.
fn search_match(name: &str, query: &str) -> Option<std::ops::Range<usize>> {
    let query = query.trim();
    // All-ASCII fast path: `to_lowercase` is `to_ascii_lowercase` there, so an in-place ASCII
    // case-insensitive scan finds the same first stretch without lowercasing two `String`s per row.
    if name.is_ascii() && query.is_ascii() {
        let (hay, needle) = (name.as_bytes(), query.as_bytes());
        if needle.is_empty() {
            return None;
        }
        return hay.windows(needle.len()).position(|w| w.eq_ignore_ascii_case(needle)).map(|at| at..at + needle.len());
    }
    let needle = lower_query(query);
    if needle.is_empty() {
        return None;
    }
    let needle: &str = &needle;
    // Skip `name.to_lowercase()` allocation on unmatched rows while keeping exact Unicode
    // byte-length parity (including `İ`, `K`, and contextual `Σ`) on hits.
    if !contains_fold(name, needle) {
        return None;
    }
    let hay = name.to_lowercase();
    if hay.len() != name.len() {
        return None;
    }
    hay.find(needle).map(|at| at..at + needle.len())
}

/// Returns the currently selected model category tab (`0`=All Chat, `1`=Image, `2`=Video, `3`=Wallet, `4`=Credit).
pub fn active_model_tab() -> u8 {
    super::host::models::MODEL_TAB.load(Ordering::Relaxed)
}

/// A `ghost-muted` button at the search's end (`select-dialog.tsx:1010-1034`): it closes the
/// dialog and opens Manage models, or hands Connect to the host. Its tooltip sits above it
/// (`Tooltip placement="top" gutter={4}`).
fn model_action<S: PickerHost>(p: &Pal, action: ModelAction) -> El {
    let (key, glyph) = match action {
        ModelAction::Connect => ("picker-connect", &ic::PLUS),
        ModelAction::Manage => ("picker-manage", &ic::OUTLINE_SLIDERS),
    };
    pop::search_button::<S>(p, key, glyph, action.label(), move |s: &mut S, tx: &mut Tx| {
        tx.instant();
        s.close_picker(false);
        match action {
            ModelAction::Manage => s.pickers_mut().open_manage(),
            ModelAction::Connect => s.picker_model_action(action, tx),
        }
    })
    .help_above()
}
