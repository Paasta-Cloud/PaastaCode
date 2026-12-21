//! PaastaCode branding selected when building the fork's Rune bundle.
use rune::{Color, El, Icon, TextStyle, icon, row, text};

pub const ENABLED: bool = option_env!("PAASTACODE_BRAND").is_some();

pub static MARK: Icon = Icon {
    name: "paastacode-mark",
    view: 24.0,
    body: include_str!("../assets/paasta-mark.svg"),
};

pub fn wordmark(width: f32, height: f32, color: Color) -> El {
    row()
        .size(width, height)
        .center_y()
        .justify_center()
        .gap(height * 0.25)
        .role("img")
        .label("PaastaCode")
        .dir(rune::Direction::Ltr)
        .child(icon(&MARK, height).color(color))
        .child(
            text("PaastaCode")
                .font(TextStyle::new(height * 0.7, 530.0))
                .color(color),
        )
}
