use rune::{canvas, row, Color, El, LineCap, LineJoin, Path, Shape, StrokeStyle};
use crate::palette::Pal;

pub(crate) fn enabled() -> bool {
    cfg!(feature = "paasta-native-brand")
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

fn logo() -> Option<&'static rune::Pixels> {
    #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
    {
        static LOGO: std::sync::OnceLock<Option<rune::Pixels>> = std::sync::OnceLock::new();
        return LOGO.get_or_init(|| {
            let image = rune::image::png_rgba8(include_bytes!("../assets/paasta-brand/icon.png")).ok()?;
            let (w, h) = image.dimensions();
            Some(rune::Pixels::from_rgba(w, h, image.into_raw()))
        }).as_ref();
    }
    #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]
    None
}

pub(crate) fn logo_view(size: f32) -> Option<El> {
    logo().map(|pixels| rune::el().key("paasta-product-icon").role("img").label("PaastaCode").size(size,size).pixels(pixels))
}

fn paastacloud_logo(dark: bool) -> Option<&'static rune::Pixels> {
    #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
    {
        static WHITE: std::sync::OnceLock<Option<rune::Pixels>> = std::sync::OnceLock::new();
        static COLOR: std::sync::OnceLock<Option<rune::Pixels>> = std::sync::OnceLock::new();
        let slot = if dark { &WHITE } else { &COLOR };
        return slot.get_or_init(|| {
            let bytes: &[u8] = if dark {
                include_bytes!("../assets/paasta-brand/paastacloud-logo-white.png")
            } else {
                include_bytes!("../assets/paasta-brand/paastacloud-logo-color.png")
            };
            let image = rune::image::png_rgba8(bytes).ok()?;
            let (w, h) = image.dimensions();
            Some(rune::Pixels::from_rgba(w, h, image.into_raw()))
        }).as_ref();
    }
    #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]
    {
        let _ = dark;
        None
    }
}

/// Renders the official PaastaCloud horizontal logo (`1024×227`) scaled to `height`.
pub(crate) fn paastacloud_logo_view(dark: bool, height: f32) -> Option<El> {
    let width = height * (1024.0 / 227.0);
    paastacloud_logo(dark).map(|pixels| {
        rune::el()
            .key("paastacloud-brand-logo")
            .role("img")
            .label("پاستاکلود")
            .size(width, height)
            .pixels(pixels)
    })
}

pub(crate) fn splash_mark(color: Color, progress: f32, width: f32, height: f32) -> El {
    let icon_size = (height * 0.85).clamp(24.0, 52.0);
    let text_width = (width - icon_size - 16.0).clamp(80.0, 260.0);
    let text_height = text_width * 42.0 / 234.0;
    let total_w = icon_size + 16.0 + text_width;
    row().key("paasta-splash-brand").w_full().h_full().center()
        .child(
            row().dir(rune::Direction::Ltr).w(total_w).h(icon_size.max(text_height)).gap(16.0).center_y().justify_center()
                .children(logo_view(icon_size))
                .child(canvas(shape(color, progress)).key("paasta-splash-wordmark").size(text_width, text_height)),
        )
}

pub(crate) fn mark_row(p: &Pal, width: f32, top: f32) -> El {
    row().key("paasta-native-wordmark-row").w_full().pt(top).justify_center().center_y().gap(10.0).children(logo_view(24.0)).child(
        canvas(shape(p.text.alpha(if p.dark { 0.41 } else { 0.31 }), 1.0))
            .key("paasta-native-wordmark").role("img").label("PaastaCode").size(width, width * 42.0 / 234.0),
    )
}

fn fa() -> bool { opencode_i18n::locale().id() == "fa" }

pub(crate) fn disconnected_title() -> &'static str {
    if fa() { "ارتباط پاستاکد با سرویس برقرار نشد" } else { "PaastaCode couldn’t reach the service" }
}
pub(crate) fn disconnected_description(address: &str, local: bool) -> String {
    if !connection_engineering() {
        return connection_unreachable(local).to_owned();
    }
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

pub(crate) fn menu_label() -> &'static str { if fa() { "منوی پاستاکد" } else { "PaastaCode menu" } }

pub(crate) fn connection_engineering() -> bool {
    crate::flag("--paasta-connection-diagnostics")
}

pub(crate) fn connection_title(has_service: bool) -> &'static str {
    match (fa(), has_service) {
        (true, true) => "دسترسی به سرویس پاستاکد تأیید نشد",
        (true, false) => "پاستاکد هنوز متصل نیست",
        (false, true) => "PaastaCode service access was not verified",
        (false, false) => "PaastaCode is not connected yet",
    }
}

pub(crate) fn connection_summary(has_service: bool) -> &'static str {
    match (fa(), has_service) {
        (true, true) => "سرویس فعلی دسترسی این پنجره را نپذیرفت. حساب پاستا و وضعیت سرویس را بررسی کنید.",
        (true, false) => "اتصال به سرویس پاستا در این پنجره آماده نیست. پس از برقراری اتصال، پروژه‌ها و گفتگوها در دسترس خواهند بود.",
        (false, true) => "The current service rejected this window’s access. Check the Paasta account and service status.",
        (false, false) => "This window does not have a service connection. Projects and conversations will be available once a connection is established.",
    }
}

pub(crate) fn connection_unreachable(local: bool) -> &'static str {
    match (fa(), local) {
        (true, true) => "سرویس محلی پاستاکد پاسخ نداد. وضعیت سرویس را بررسی کنید و دوباره تلاش کنید.",
        (true, false) => "سرویس تنظیم‌شده پاسخ نداد. وضعیت اتصال را بررسی کنید.",
        (false, true) => "The local PaastaCode service did not respond. Check the service and try again.",
        (false, false) => "The configured service did not respond. Check the connection.",
    }
}
pub(crate) fn connection_failed_label() -> &'static str {
    if fa() { "اتصال کامل نشد. اطلاعات فنی را در گزارش برنامه بررسی کنید." }
    else { "The connection did not complete. See application diagnostics for technical details." }
}
