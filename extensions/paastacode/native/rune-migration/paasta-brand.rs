use rune::{canvas, row, Color, El, LineCap, LineJoin, Path, Shape, StrokeStyle};
use crate::palette::Pal;

pub(crate) fn enabled() -> bool {
    cfg!(feature = "paasta-native-brand") && crate::flag("--paasta-brand")
}

pub(crate) fn splash_fixture() -> bool {
    enabled() && cfg!(debug_assertions) && crate::headless() && crate::flag("--paasta-splash-fixture")
}

pub(crate) fn fonts(base: &'static [&'static [u8]]) -> &'static [&'static [u8]] {
    #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
    if enabled() {
        static FONTS: std::sync::OnceLock<Box<[&'static [u8]]>> = std::sync::OnceLock::new();
        return FONTS.get_or_init(|| {
            let font: &'static [u8] = include_bytes!("../assets/fonts/Paasta-Vazirmatn.woff2");
            base.iter().copied().chain([font]).collect()
        });
    }
    base
}

fn persian(settings: &crate::settings::Settings) -> bool {
    crate::arg("--language")
        .or_else(|| settings.language.clone())
        .as_deref()
        .unwrap_or_else(|| if crate::headless() { "en" } else { opencode_i18n::detect() }) == "fa"
}

pub(crate) fn families(settings: &crate::settings::Settings) -> (String, String) {
    let (sans, mono) = opencode_feature_settings::families(settings);
    if enabled() && persian(settings) && settings.ui_font == 0 && settings.ui_font_name.is_empty()
        && crate::arg("--ui-font").is_none()
    {
        (format!("Vazirmatn, {sans}"), mono)
    } else if enabled() {
        (format!("{sans}, Vazirmatn"), mono)
    } else { (sans, mono) }
}

pub(crate) fn initial_family(default: &'static str) -> &'static str {
    if enabled() && crate::arg("--language").as_deref() == Some("fa") && crate::arg("--ui-font").is_none()
    { "Vazirmatn, Inter" } else { default }
}

const OUTLINES: [&str; 10] = [
    "M4 35V7H14Q21 7 21 14Q21 21 14 21H4",
    "M25 19Q28 15 34 15Q42 15 42 23V35M42 25H34Q26 25 26 30Q26 35 33 35Q39 35 42 31",
    "M48 19Q51 15 57 15Q65 15 65 23V35M65 25H57Q49 25 49 30Q49 35 56 35Q62 35 65 31",
    "M87 18Q84 15 79 15Q72 15 72 20Q72 23 79 25Q87 27 87 30Q87 35 79 35Q74 35 70 32",
    "M97 9V28Q97 35 103 35H108M92 16H107",
    "M113 19Q116 15 122 15Q130 15 130 23V35M130 25H122Q114 25 114 30Q114 35 121 35Q127 35 130 31",
    "M159 12Q155 7 149 7Q137 7 137 21Q137 35 149 35Q155 35 159 30",
    "M164 25Q164 15 173 15Q182 15 182 25Q182 35 173 35Q164 35 164 25Z",
    "M205 7V35M205 19Q202 15 196 15Q187 15 187 25Q187 35 196 35Q202 35 205 31",
    "M229 30Q226 35 221 35Q211 35 211 25Q211 15 221 15Q229 15 229 25H212",
];

pub(crate) fn shape(color: Color, progress: f32) -> Shape {
    static PATHS: std::sync::OnceLock<[Path; 10]> = std::sync::OnceLock::new();
    let paths = PATHS.get_or_init(|| std::array::from_fn(|i| Path::from_svg(OUTLINES[i])));
    let style = StrokeStyle::new().with_cap(LineCap::Round).with_join(LineJoin::Round);
    let mut shape = Shape::with_capacity(10).view_box(234.0, 42.0);
    for path in paths {
        let letter = Shape::new().stroke_path_styled(path, 2.3, &style, color).drawn(progress.clamp(0.0, 1.0));
        shape.ops.extend(letter.ops);
    }
    shape
}

pub(crate) fn mark_row(p: &Pal, width: f32, top: f32) -> El {
    row().key("paasta-native-wordmark-row").w_full().pt(top).justify_center().child(
        canvas(shape(p.text.alpha(if p.dark { 0.41 } else { 0.31 }), 1.0))
            .key("paasta-native-wordmark").role("img").label("PaastaCode").size(width, width * 42.0 / 234.0),
    )
}

fn fa() -> bool { opencode_i18n::locale().id() == "fa" }

pub(crate) fn disconnected_title() -> &'static str {
    if fa() { "ارتباط پاستاکد با سرویس برقرار نشد" } else { "PaastaCode couldn’t reach the service" }
}
pub(crate) fn disconnected_description(address: &str, local: bool) -> String {
    if fa() {
        if local { "سرویس محلی در دسترس نیست. پس از راه‌اندازی دوباره تلاش کن یا اتصال دیگری اضافه کن.".to_owned() }
        else { format!("پاسخی از سرویس تنظیم‌شده دریافت نشد: {address}") }
    } else if local { "The local service is unavailable. Start it and retry, or add another connection.".to_owned() }
    else { format!("The configured service did not respond: {address}") }
}
pub(crate) fn welcome_title() -> &'static str {
    if fa() { "به پاستاکد خوش اومدی" } else { "Welcome to PaastaCode" }
}
pub(crate) fn welcome_description(forced: bool) -> &'static str {
    match (fa(), forced) {
        (true, true) => "هنوز سرویسی وصل نیست. برای ادامه یک اتصال اضافه کن.",
        (true, false) => "برای ادامه سرویس محلی را فعال کن یا یک اتصال اضافه کن.",
        (false, true) => "No service is connected yet. Add a connection to continue.",
        (false, false) => "Enable the local service or add a connection to continue.",
    }
}
