//! PaastaCode GUI Settings panels (Live Models, Separate API Key, GUI MCPs, Manual Skills & Plugins).
//! All forms persist cleanly to cross-platform local state files with zero raw JSON required.
use std::path::PathBuf;

use opencode_kernel::Slot;
use opencode_ui::palette::{Pal, kit};
use opencode_ui::widgets;
use rune::{Align, Direction, El, TextEdit, TextStyle, Tx, col, icon, row, text};
use rune_kit::ButtonVariant;
use rune_theme_opencode::icons as ic;
use serde::{Deserialize, Serialize};

use crate::App;

pub(crate) static GUI_SETTINGS: Slot<GuiSettingsState> = Slot::new();

#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct CustomMcp {
    pub name: String,
    #[serde(default = "default_remote")]
    pub kind: String, // "remote" | "local"
    pub target: String,
    #[serde(default)]
    pub token: String,
    #[serde(default)]
    pub env_key: String,
    #[serde(default)]
    pub description: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct CustomPlugin {
    pub spec: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

#[derive(Clone)]
pub(crate) struct LocalSkill {
    pub slug: String,
    pub description: String,
    pub instructions: String,
}

fn default_remote() -> String {
    "remote".to_owned()
}
fn default_true() -> bool {
    true
}

pub(crate) struct GuiSettingsState {
    loaded: bool,
    // Models filter
    pub models_cat: u8, // 0=all, 1=chat, 2=image, 3=video
    pub models_search: TextEdit,
    // Providers API key
    pub api_key_input: TextEdit,
    pub api_key_status: Option<String>,
    // MCPs GUI
    pub mcps: Vec<CustomMcp>,
    pub mcp_editing: Option<String>,
    pub mcp_name: TextEdit,
    pub mcp_kind_local: bool,
    pub mcp_target: TextEdit,
    pub mcp_token: TextEdit,
    pub mcp_status: Option<String>,
    // Skills GUI
    pub skills: Vec<LocalSkill>,
    pub skill_editing: Option<String>,
    pub skill_name: TextEdit,
    pub skill_desc: TextEdit,
    pub skill_body: TextEdit,
    pub skill_status: Option<String>,
    // Plugins GUI
    pub plugins: Vec<CustomPlugin>,
    pub plugin_spec: TextEdit,
    pub plugin_status: Option<String>,
}

impl Default for GuiSettingsState {
    fn default() -> Self {
        Self {
            loaded: false,
            models_cat: 0,
            models_search: TextEdit::new(""),
            api_key_input: TextEdit::new(""),
            api_key_status: None,
            mcps: Vec::new(),
            mcp_editing: None,
            mcp_name: TextEdit::new(""),
            mcp_kind_local: false,
            mcp_target: TextEdit::new(""),
            mcp_token: TextEdit::new(""),
            mcp_status: None,
            skills: Vec::new(),
            skill_editing: None,
            skill_name: TextEdit::new(""),
            skill_desc: TextEdit::new(""),
            skill_body: TextEdit::new(""),
            skill_status: None,
            plugins: Vec::new(),
            plugin_spec: TextEdit::new(""),
            plugin_status: None,
        }
    }
}

fn state_dir() -> Option<PathBuf> {
    if let Some(home) = std::env::var_os("PAASTACODE_HOME") {
        return Some(PathBuf::from(home));
    }
    if cfg!(windows) {
        std::env::var_os("PAASTA_CLI_LOCALAPPDATA")
            .or_else(|| std::env::var_os("LOCALAPPDATA"))
            .map(|p| PathBuf::from(p).join("PaastaCode").join("state"))
    } else if cfg!(target_os = "macos") {
        std::env::var_os("HOME").map(|p| {
            PathBuf::from(p)
                .join("Library")
                .join("Application Support")
                .join("PaastaCode")
                .join("state")
        })
    } else {
        std::env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local").join("share")))
            .map(|p| p.join("PaastaCode").join("state"))
    }
}

fn skills_dir() -> Option<PathBuf> {
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"))?;
    Some(PathBuf::from(home).join(".paastacode").join("engine-config").join("skills"))
}

fn api_key_path() -> Option<PathBuf> {
    state_dir().map(|d| d.join("api-key.txt"))
}
fn mcps_path() -> Option<PathBuf> {
    state_dir().map(|d| d.join("custom-mcps.json"))
}
fn plugins_path() -> Option<PathBuf> {
    state_dir().map(|d| d.join("custom-plugins.json"))
}

fn read_masked_api_key() -> Option<String> {
    let path = api_key_path()?;
    let raw = std::fs::read_to_string(path).ok()?;
    let trimmed = raw.trim();
    if trimmed.len() < 16 {
        return None;
    }
    let tail: String = trimmed.chars().rev().take(4).collect::<Vec<_>>().into_iter().rev().collect();
    Some(format!("••••{tail}"))
}

/// Curated, npm/HTTP-verified Persian, dev, and Iranian messenger MCP presets.
pub(crate) fn preset_mcps() -> Vec<CustomMcp> {
    vec![
        CustomMcp {
            name: "vibefarsi".into(),
            kind: "remote".into(),
            target: "https://vibefarsi.ir/mcp".into(),
            token: String::new(),
            env_key: String::new(),
            description: "طراحی RTL، قوانین تایپوگرافی فارسی و کامپوننت‌های آمادهٔ وایب‌فارسی (فعال پیش‌فرض)".into(),
            enabled: true,
        },
        CustomMcp {
            name: "parsi".into(),
            kind: "local".into(),
            target: "npx -y parsi-mcp".into(),
            token: String::new(),
            env_key: String::new(),
            description: "تقویم جلالی، اعتبارسنجی کد ملی/شبا، ابزار متن فارسی و فرانت‌اند RTL (فعال پیش‌فرض)".into(),
            enabled: true,
        },
        CustomMcp {
            name: "bale".into(),
            kind: "local".into(),
            target: "npx -y @nabuxai/bale-mcp".into(),
            token: String::new(),
            env_key: "BALE_BOT_TOKEN".into(),
            description: "پیام‌رسان بله — توکن بات از @BotFather داخل بله (نیازمند توکن)".into(),
            enabled: false,
        },
        CustomMcp {
            name: "eitaa".into(),
            kind: "local".into(),
            target: "npx -y @nabuxai/eitaa-mcp".into(),
            token: String::new(),
            env_key: "EITAA_BOT_TOKEN".into(),
            description: "پیام‌رسان ایتا — توکن بات از پنل eitaayar.ir (نیازمند توکن)".into(),
            enabled: false,
        },
        CustomMcp {
            name: "rubika".into(),
            kind: "local".into(),
            target: "npx -y @nabuxai/rubika-mcp".into(),
            token: String::new(),
            env_key: "RUBIKA_BOT_TOKEN".into(),
            description: "پیام‌رسان روبیکا — توکن بات از @BotFather داخل روبیکا (نیازمند توکن)".into(),
            enabled: false,
        },
        CustomMcp {
            name: "soroushplus".into(),
            kind: "local".into(),
            target: "npx -y @nabuxai/soroushplus-mcp".into(),
            token: String::new(),
            env_key: "SOROUSHPLUS_BOT_TOKEN".into(),
            description: "پیام‌رسان سروش‌پلاس — نیازمند SOROUSHPLUS_BOT_TOKEN".into(),
            enabled: false,
        },
        CustomMcp {
            name: "gap".into(),
            kind: "local".into(),
            target: "npx -y @nabuxai/gap-mcp".into(),
            token: String::new(),
            env_key: "GAP_BOT_TOKEN".into(),
            description: "پیام‌رسان گپ — نیازمند GAP_BOT_TOKEN".into(),
            enabled: false,
        },
        CustomMcp {
            name: "context7".into(),
            kind: "local".into(),
            target: "npx -y @upstash/context7-mcp".into(),
            token: String::new(),
            env_key: String::new(),
            description: "دریافت مستندات و نمونه‌کد به‌روز کتابخانه‌ها در کنار کد پروژه".into(),
            enabled: false,
        },
        CustomMcp {
            name: "figma".into(),
            kind: "remote".into(),
            target: "https://mcp.figma.com/mcp".into(),
            token: String::new(),
            env_key: String::new(),
            description: "خواندن طرح، اندازه‌ها و کامپوننت‌های رابط کاربری از Figma".into(),
            enabled: false,
        },
    ]
}

fn load_mcps() -> Vec<CustomMcp> {
    let saved: Vec<CustomMcp> = mcps_path()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    let mut merged = preset_mcps();
    for s in saved {
        if let Some(slot) = merged.iter_mut().find(|p| p.name == s.name) {
            let desc = if s.description.is_empty() { slot.description.clone() } else { s.description };
            let env_key = if s.env_key.is_empty() { slot.env_key.clone() } else { s.env_key };
            *slot = CustomMcp { description: desc, env_key, ..s };
        } else {
            merged.push(s);
        }
    }
    merged
}

/// Active MCP servers ready to emit into `opencode.json`.
pub(crate) fn load_active_mcps() -> Vec<CustomMcp> {
    load_mcps()
        .into_iter()
        .filter(|m| {
            if !m.enabled || m.target.trim().is_empty() {
                return false;
            }
            if !m.env_key.trim().is_empty() && m.token.trim().is_empty() {
                return false;
            }
            true
        })
        .collect()
}

pub(crate) fn read_saved_api_key() -> Option<String> {
    let path = api_key_path()?;
    let raw = std::fs::read_to_string(path).ok()?;
    let trimmed = raw.trim();
    valid_api_key(trimmed).then(|| trimmed.to_owned())
}

fn save_mcps(list: &[CustomMcp]) -> Result<(), String> {
    let path = mcps_path().ok_or_else(|| "مسیر ذخیره پیدا نشد".to_owned())?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(list).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| e.to_string())?;
    #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
    crate::paasta_direct_auth::notify_config_changed();
    Ok(())
}

fn load_plugins() -> Vec<CustomPlugin> {
    plugins_path()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_plugins(list: &[CustomPlugin]) -> Result<(), String> {
    let path = plugins_path().ok_or_else(|| "مسیر ذخیره پیدا نشد".to_owned())?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(list).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| e.to_string())
}

fn parse_skill_md(slug: String, raw: &str) -> LocalSkill {
    let mut description = String::new();
    let mut instructions = raw.trim().to_owned();
    if let Some(rest) = raw.strip_prefix("---").and_then(|r| r.strip_prefix('\n').or_else(|| r.strip_prefix("\r\n")))
        && let Some((fm, body)) = rest.split_once("\n---")
    {
        for line in fm.lines() {
            if let Some(v) = line.trim().strip_prefix("description:") {
                description = v.trim().trim_matches('"').trim_matches('\'').to_owned();
            }
        }
        instructions = body.trim().to_owned();
    }
    LocalSkill { slug, description, instructions }
}

fn load_skills() -> Vec<LocalSkill> {
    let Some(dir) = skills_dir() else { return Vec::new() };
    let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_dir() {
            continue;
        }
        let md = p.join("SKILL.md");
        if let Ok(raw) = std::fs::read_to_string(md) {
            let slug = entry.file_name().to_string_lossy().into_owned();
            out.push(parse_skill_md(slug, &raw));
        }
    }
    out.sort_by(|a, b| a.slug.cmp(&b.slug));
    out
}

fn valid_slug(s: &str) -> bool {
    let t = s.trim();
    !t.is_empty()
        && t.len() <= 64
        && t.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn valid_api_key(s: &str) -> bool {
    let t = s.trim();
    (16..=255).contains(&t.len())
        && t.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b'-'))
}

fn ensure_loaded(s: &mut App) {
    let st = s.kernel.slots.get_mut(&GUI_SETTINGS);
    if !st.loaded {
        st.loaded = true;
        st.mcps = load_mcps();
        st.plugins = load_plugins();
        st.skills = load_skills();
    }
}

fn fa() -> bool {
    opencode_i18n::locale().id() == "fa"
}
fn dir() -> Direction {
    if fa() { Direction::Rtl } else { Direction::Ltr }
}
fn loc(farsi: &'static str, english: &'static str) -> &'static str {
    if fa() { farsi } else { english }
}

fn card(p: &Pal, content: El) -> El {
    col()
        .w_full()
        .min_w(0.0)
        .gap(10.0)
        .padding(14.0)
        .radius(10.0)
        .fill(p.layer1)
        .box_shadow(Pal::ring_in(p.border_muted))
        .child(content)
}

fn badge(p: &Pal, label: &str, active: bool) -> El {
    row()
        .px(8.0)
        .py(2.0)
        .radius(999.0)
        .fill(if active { p.accent.alpha(0.16) } else { p.bg_base })
        .child(
            text(label.to_owned())
                .dir(dir())
                .font(TextStyle::new(11.0, 560.0))
                .color(if active { p.accent } else { p.muted }),
        )
}

fn field_box(p: &Pal, input: El) -> El {
    row()
        .w_full()
        .min_w(0.0)
        .px(10.0)
        .py(7.0)
        .radius(8.0)
        .fill(p.bg_base)
        .box_shadow(Pal::ring_in(p.border_muted))
        .center_y()
        .child(input.grow(1.0).min_w(0.0))
}

fn pill(p: &Pal, key: String, label: &'static str, active: bool) -> El {
    row()
        .key(key)
        .role("button")
        .px(10.0)
        .py(5.0)
        .radius(999.0)
        .fill(if active { p.accent.alpha(0.18) } else { p.bg_base })
        .box_shadow(Pal::ring_in(if active { p.accent } else { p.border_muted }))
        .child(
            text(label)
                .dir(dir())
                .font(TextStyle::new(12.0, if active { 600.0 } else { 460.0 }))
                .color(if active { p.accent } else { p.muted }),
        )
}

fn model_category(id: &str) -> u8 {
    if id.ends_with(":image") {
        2
    } else if id.ends_with(":video") {
        3
    } else {
        1
    }
}

/// Settings › Models live catalog (chat, image, video with pricing badges).
pub(crate) fn models_body(s: &App, p: &Pal) -> Option<El> {
    if !crate::paasta_brand::enabled() {
        return None;
    }
    let st = s.kernel.slots.try_get(&GUI_SETTINGS)?;
    let d = dir();
    let models = &s.composer_ext.pickers.catalog.models;
    let query = st.models_search.text.trim().to_lowercase();
    let cat_filter = st.models_cat;

    let (mut chat_n, mut img_n, mut vid_n) = (0usize, 0usize, 0usize);
    for m in models {
        match model_category(&m.key) {
            2 => img_n += 1,
            3 => vid_n += 1,
            _ => chat_n += 1,
        }
    }

    let summary = row()
        .dir(d)
        .w_full()
        .gap(8.0)
        .wrap()
        .child(
            pill(p, "pm-cat-0".into(), loc("همه", "All"), cat_filter == 0)
                .on_press(|app: &mut App, tx: &mut Tx| {
                    app.kernel.slots.get_mut(&GUI_SETTINGS).models_cat = 0;
                    tx.instant();
                }),
        )
        .child(
            pill(p, "pm-cat-1".into(), loc("چت و کدنویسی", "Chat & Code"), cat_filter == 1)
                .on_press(|app: &mut App, tx: &mut Tx| {
                    app.kernel.slots.get_mut(&GUI_SETTINGS).models_cat = 1;
                    tx.instant();
                }),
        )
        .child(
            pill(p, "pm-cat-2".into(), loc("تصویرساز", "Image"), cat_filter == 2)
                .on_press(|app: &mut App, tx: &mut Tx| {
                    app.kernel.slots.get_mut(&GUI_SETTINGS).models_cat = 2;
                    tx.instant();
                }),
        )
        .child(
            pill(p, "pm-cat-3".into(), loc("ویدیوساز", "Video"), cat_filter == 3)
                .on_press(|app: &mut App, tx: &mut Tx| {
                    app.kernel.slots.get_mut(&GUI_SETTINGS).models_cat = 3;
                    tx.instant();
                }),
        );

    let search = field_box(
        p,
        rune::text_input(&st.models_search, TextStyle::new(13.0, 440.0))
            .placeholder(loc("جستجو در مدل‌ها...", "Search models..."), p.faint)
            .color(p.text)
            .on_edit(|app: &mut App| &mut app.kernel.slots.get_mut(&GUI_SETTINGS).models_search),
    );

    let counts = text(format!(
        "{}: {chat_n}  ·  {}: {img_n}  ·  {}: {vid_n}",
        loc("چت", "Chat"),
        loc("تصویر", "Image"),
        loc("ویدیو", "Video"),
    ))
    .dir(d)
    .font(TextStyle::new(12.0, 500.0))
    .color(p.muted);

    let mut rows = Vec::new();
    for m in models {
        let cat = model_category(&m.key);
        if cat_filter != 0 && cat != cat_filter {
            continue;
        }
        let raw_name = m.name.as_ref();
        let (clean_name, price_tag) = match raw_name.split_once("||") {
            Some((n, t)) => (n.trim(), t.trim()),
            None => (raw_name.trim(), ""),
        };
        if !query.is_empty()
            && !clean_name.to_lowercase().contains(&query)
            && !m.key.to_lowercase().contains(&query)
        {
            continue;
        }
        let cat_label = match cat {
            2 => loc("تصویرساز", "Image"),
            3 => loc("ویدیوساز", "Video"),
            _ => loc("چت", "Chat"),
        };
        let has_effort = !m.variants.is_empty();
        let short_id = m.key.split_once(':').map_or(m.key.as_ref(), |(_, id)| id);
        let right = col()
            .shrink()
            .gap(3.0)
            .items_end()
            .children((!price_tag.is_empty()).then(|| {
                text(price_tag.to_owned())
                    .dir(d)
                    .font(TextStyle::new(11.5, 560.0))
                    .color(p.accent)
            }))
            .child(
                row()
                    .gap(4.0)
                    .children(has_effort.then(|| badge(p, loc("تفکر", "Reasoning"), true)))
                    .child(badge(p, cat_label, cat == 1)),
            );
        let left = col()
            .grow(1.0)
            .min_w(0.0)
            .gap(2.0)
            .child(
                text(clean_name.to_owned())
                    .dir(Direction::Ltr)
                    .align(Align::Start)
                    .font(TextStyle::new(13.0, 560.0))
                    .color(p.text)
                    .truncate(),
            )
            .child(
                text(short_id.to_owned())
                    .dir(Direction::Ltr)
                    .align(Align::Start)
                    .font(TextStyle::new(11.0, 420.0))
                    .color(p.muted)
                    .truncate(),
            );
        rows.push(
            row()
                .key(format!("pm-row-{}", m.key))
                .dir(Direction::Ltr)
                .w_full()
                .min_w(0.0)
                .justify_between()
                .center_y()
                .gap(10.0)
                .px(12.0)
                .py(9.0)
                .radius(8.0)
                .fill(p.bg_base)
                .box_shadow(Pal::ring_in(p.border_muted))
                .child(left)
                .child(right),
        );
    }

    let list_el = if rows.is_empty() {
        col().w_full().py(16.0).child(
            text(if models.is_empty() {
                loc("مدلی بارگذاری نشده است. مطمئن شوید حساب پاستاکلود متصل است.", "No models loaded yet. Make sure your PaastaCloud account is connected.")
            } else {
                loc("مدلی با این جستجو پیدا نشد.", "No models match your filter.")
            })
            .dir(d)
            .font(TextStyle::new(12.5, 440.0))
            .color(p.muted),
        )
    } else {
        col().w_full().gap(6.0).children(rows)
    };

    Some(
        col()
            .key("settings-paasta-models-live")
            .dir(d)
            .w_full()
            .min_w(0.0)
            .gap(10.0)
            .child(summary)
            .child(search)
            .child(counts)
            .child(list_el),
    )
}

/// Settings › Providers: Connected PaastaCloud + in-app optional API key form.
pub(crate) fn providers_body(s: &App, p: &Pal, connected: bool) -> Option<El> {
    if !crate::paasta_brand::enabled() {
        return None;
    }
    let st = s.kernel.slots.try_get(&GUI_SETTINGS)?;
    let d = dir();
    let masked = read_masked_api_key();

    let primary = card(
        p,
        col()
            .w_full()
            .gap(6.0)
            .child(
                row()
                    .dir(d)
                    .w_full()
                    .justify_between()
                    .center_y()
                    .gap(8.0)
                    .child(
                        text(loc("پاستاکلود (اشتراک حساب)", "PaastaCloud (Account Subscription)"))
                            .dir(d)
                            .font(TextStyle::new(14.0, 600.0))
                            .color(p.text),
                    )
                    .child(badge(
                        p,
                        if connected { loc("متصل", "Connected") } else { loc("قطع", "Disconnected") },
                        connected,
                    )),
            )
            .child(
                text(loc(
                    "ارائه‌دهندهٔ اختصاصی پاستاکد. تمام مدل‌های چت، کدنویسی و ابزارهای MCP از طریق حساب پاستای شما متصل می‌شوند.",
                    "Dedicated PaastaCode provider. Chat, coding models, and MCP tools run through your Paasta account.",
                ))
                .dir(d)
                .w_full()
                .wrap()
                .font(TextStyle::new(12.5, 430.0))
                .color(p.muted),
            ),
    );

    let key_badge = masked
        .as_deref()
        .map(|m| format!("{} ({m})", loc("ذخیره شده", "Saved")))
        .unwrap_or_else(|| loc("تنظیم نشده", "Not set").to_owned());

    let key_input = field_box(
        p,
        rune::text_input(&st.api_key_input, TextStyle::new(13.0, 440.0))
            .placeholder(loc("کلید API پاستاکلود را اینجا وارد کنید...", "Paste your PaastaCloud API key..."), p.faint)
            .color(p.text)
            .on_edit(|app: &mut App| &mut app.kernel.slots.get_mut(&GUI_SETTINGS).api_key_input),
    );

    let save_btn = widgets::button(loc("ذخیره کلید API", "Save API key"), ButtonVariant::Neutral)
        .on_press(|app: &mut App, tx: &mut Tx| {
            let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
            let val = st.api_key_input.text.trim().to_owned();
            if !valid_api_key(&val) {
                st.api_key_status = Some(loc("فرمت کلید API نامعتبر است (حداقل ۱۶ نویسه مجاز).", "Invalid API key format (16-255 safe characters).").to_owned());
                tx.instant();
                return;
            }
            match api_key_path().and_then(|path| {
                if let Some(parent) = path.parent() {
                    let _ = std::fs::create_dir_all(parent);
                }
                std::fs::write(path, format!("{val}\n")).ok()
            }) {
                Some(()) => {
                    st.api_key_input = TextEdit::new("");
                    st.api_key_status = Some(loc("کلید ذخیره شد. کاتالوگ کامل AI API (۳۷۴ مدل شامل رایگان و کیف پول) در حال همگام‌سازی است.", "Key saved. Syncing the full AI API catalog (374 models incl. free & wallet).").to_owned());
                    #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
                    crate::paasta_direct_auth::notify_config_changed();
                }
                None => {
                    st.api_key_status = Some(loc("ذخیره کلید ناموفق بود.", "Failed to save API key.").to_owned());
                }
            }
            tx.instant();
        })
        .build(&kit(p))
        .key("paasta-api-key-save");

    let clear_btn = masked.is_some().then(|| {
        widgets::button(loc("حذف کلید", "Clear key"), ButtonVariant::Neutral)
            .on_press(|app: &mut App, tx: &mut Tx| {
                if let Some(path) = api_key_path() {
                    let _ = std::fs::remove_file(path);
                }
                let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                st.api_key_status = Some(loc("کلید API اختصاصی حذف شد. کاتالوگ در حال به‌روزرسانی است.", "Custom API key removed. Refreshing catalog.").to_owned());
                #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
                crate::paasta_direct_auth::notify_config_changed();
                tx.instant();
            })
            .build(&kit(p))
            .key("paasta-api-key-clear")
    });

    let console_btn = widgets::button(loc("باز کردن مدیریت کلیدها در کنسول پاستا", "Manage keys in Paasta Console"), ButtonVariant::Neutral)
        .on_press(|_app: &mut App, tx: &mut Tx| {
            let _ = tx.open_url("https://console.paasta.cloud/ai/keys");
        })
        .build(&kit(p))
        .key("paasta-api-key-console");

    let key_card = card(
        p,
        col()
            .w_full()
            .gap(8.0)
            .child(
                row()
                    .dir(d)
                    .w_full()
                    .justify_between()
                    .center_y()
                    .gap(8.0)
                    .child(
                        text(loc("کلید API جداگانه پاستاکلود (اختیاری)", "Separate PaastaCloud API Key (Optional)"))
                            .dir(d)
                            .font(TextStyle::new(14.0, 600.0))
                            .color(p.text),
                    )
                    .child(badge(p, &key_badge, masked.is_some())),
            )
            .child(
                text(loc(
                    "برای دسترسی به کاتالوگ کامل AI API (۳۷۴ مدل شامل مدل‌های رایگان و کیف پول) در کنار ۱۸ مدل اشتراک کدنویسی، کلید API معمولی کنسول پاستا را ذخیره کنید. کلید هرگز نمایش داده نمی‌شود.",
                    "Save a regular Console AI API key to unlock the full 374-model catalog (free & wallet) alongside your 18-model AI Coding subscription. The raw key is never shown again.",
                ))
                .dir(d)
                .w_full()
                .wrap()
                .font(TextStyle::new(12.0, 430.0))
                .color(p.muted),
            )
            .child(key_input)
            .child(row().dir(d).gap(8.0).wrap().child(save_btn).children(clear_btn).child(console_btn))
            .children(st.api_key_status.as_ref().map(|msg| {
                text(msg.clone())
                    .dir(d)
                    .w_full()
                    .wrap()
                    .font(TextStyle::new(12.0, 500.0))
                    .color(p.accent)
            })),
    );

    Some(
        col()
            .key("settings-paasta-providers-live")
            .dir(d)
            .w_full()
            .min_w(0.0)
            .gap(12.0)
            .child(primary)
            .child(key_card),
    )
}

/// Settings › Extensions › MCPs GUI manager (writes custom-mcps.json, no raw JSON).
pub(crate) fn mcps_panel(s: &App, p: &Pal) -> Option<El> {
    if !crate::paasta_brand::enabled() {
        return None;
    }
    let st = s.kernel.slots.try_get(&GUI_SETTINGS)?;
    let d = dir();
    let list = if st.loaded { st.mcps.clone() } else { load_mcps() };

    let mut items = Vec::new();
    for m in list {
        let name_tog = m.name.clone();
        let name_edit = m.name.clone();
        let name_del = m.name.clone();
        let edit_copy = m.clone();
        let kind_label = if m.kind == "local" { loc("محلی", "Local") } else { loc("راه‌دور", "Remote") };
        items.push(
            row()
                .key(format!("gui-mcp-{}", m.name))
                .dir(d)
                .w_full()
                .min_w(0.0)
                .justify_between()
                .center_y()
                .gap(8.0)
                .padding(10.0)
                .radius(8.0)
                .fill(p.bg_base)
                .box_shadow(Pal::ring_in(p.border_muted))
                .child(
                    col()
                        .grow(1.0)
                        .min_w(0.0)
                        .gap(2.0)
                        .child(
                            row()
                                .dir(d)
                                .gap(6.0)
                                .center_y()
                                .child(text(m.name.clone()).dir(Direction::Ltr).font(TextStyle::new(13.0, 600.0)).color(p.text))
                                .child(badge(p, kind_label, m.enabled))
                                .child(badge(p, if m.enabled { loc("فعال", "On") } else { loc("غیرفعال", "Off") }, m.enabled))
                                .children((!m.env_key.is_empty() && m.token.trim().is_empty()).then(|| {
                                    badge(p, loc("نیاز به توکن", "Needs token"), false)
                                })),
                        )
                        .children((!m.description.is_empty()).then(|| {
                            text(m.description.clone()).dir(d).font(TextStyle::new(11.5, 430.0)).color(p.muted).wrap()
                        }))
                        .child(text(m.target.clone()).dir(Direction::Ltr).font(TextStyle::new(11.0, 420.0)).color(p.faint).truncate()),
                )
                .child(
                    row()
                        .gap(6.0)
                        .child(
                            widgets::button(if m.enabled { loc("خاموش", "Off") } else { loc("روشن", "On") }, ButtonVariant::Neutral)
                                .on_press(move |app: &mut App, tx: &mut Tx| {
                                    ensure_loaded(app);
                                    let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                                    if let Some(x) = st.mcps.iter_mut().find(|x| x.name == name_tog) {
                                        x.enabled = !x.enabled;
                                    }
                                    st.mcp_status = Some(match save_mcps(&st.mcps) {
                                        Ok(()) => loc("ذخیره شد — برای اعمال، پاستاکد را مجدداً باز کنید.", "Saved — restart PaastaCode to apply.").to_owned(),
                                        Err(e) => e,
                                    });
                                    tx.instant();
                                })
                                .build(&kit(p))
                                .key(format!("gui-mcp-tog-{}", m.name)),
                        )
                        .child(
                            widgets::button(loc("ویرایش", "Edit"), ButtonVariant::Neutral)
                                .on_press(move |app: &mut App, tx: &mut Tx| {
                                    ensure_loaded(app);
                                    let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                                    st.mcp_editing = Some(name_edit.clone());
                                    st.mcp_name = TextEdit::new(&edit_copy.name);
                                    st.mcp_kind_local = edit_copy.kind == "local";
                                    st.mcp_target = TextEdit::new(&edit_copy.target);
                                    st.mcp_token = TextEdit::new(&edit_copy.token);
                                    tx.instant();
                                })
                                .build(&kit(p))
                                .key(format!("gui-mcp-edit-{}", m.name)),
                        )
                        .child(
                            widgets::button(loc("حذف", "Delete"), ButtonVariant::Neutral)
                                .on_press(move |app: &mut App, tx: &mut Tx| {
                                    ensure_loaded(app);
                                    let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                                    st.mcps.retain(|x| x.name != name_del);
                                    st.mcp_status = Some(match save_mcps(&st.mcps) {
                                        Ok(()) => loc("سرور حذف شد.", "Server removed.").to_owned(),
                                        Err(e) => e,
                                    });
                                    tx.instant();
                                })
                                .build(&kit(p))
                                .key(format!("gui-mcp-del-{}", m.name)),
                        ),
                ),
        );
    }

    let form_title = if st.mcp_editing.is_some() {
        loc("ویرایش سرور MCP", "Edit MCP Server")
    } else {
        loc("افزودن سرور MCP جدید (بدون JSON)", "Add New MCP Server (No JSON)")
    };

    let form = card(
        p,
        col()
            .w_full()
            .gap(8.0)
            .child(
                row()
                    .dir(d)
                    .gap(6.0)
                    .center_y()
                    .child(icon(&ic::PLUS, 14.0).color(p.accent))
                    .child(text(form_title).dir(d).font(TextStyle::new(13.5, 600.0)).color(p.text)),
            )
            .child(
                row()
                    .dir(d)
                    .gap(8.0)
                    .child(
                        pill(p, "gui-mcp-kind-remote".into(), loc("راه‌دور (URL)", "Remote (URL)"), !st.mcp_kind_local)
                            .on_press(|app: &mut App, tx: &mut Tx| {
                                app.kernel.slots.get_mut(&GUI_SETTINGS).mcp_kind_local = false;
                                tx.instant();
                            }),
                    )
                    .child(
                        pill(p, "gui-mcp-kind-local".into(), loc("محلی (دستور)", "Local (Command)"), st.mcp_kind_local)
                            .on_press(|app: &mut App, tx: &mut Tx| {
                                app.kernel.slots.get_mut(&GUI_SETTINGS).mcp_kind_local = true;
                                tx.instant();
                            }),
                    ),
            )
            .child(field_box(
                p,
                rune::text_input(&st.mcp_name, TextStyle::new(13.0, 440.0))
                    .placeholder(loc("نام کوتاه (مثلاً github یا my-mcp)", "Short name (e.g. github or my-mcp)"), p.faint)
                    .color(p.text)
                    .on_edit(|app: &mut App| &mut app.kernel.slots.get_mut(&GUI_SETTINGS).mcp_name),
            ))
            .child(field_box(
                p,
                rune::text_input(&st.mcp_target, TextStyle::new(13.0, 440.0))
                    .placeholder(
                        if st.mcp_kind_local {
                            loc("دستور اجرا (مثلاً npx -y @modelcontextprotocol/server-filesystem .)", "Command (e.g. npx -y ...)")
                        } else {
                            loc("آدرس سرور (https://...)", "Server URL (https://...)")
                        },
                        p.faint,
                    )
                    .color(p.text)
                    .on_edit(|app: &mut App| &mut app.kernel.slots.get_mut(&GUI_SETTINGS).mcp_target),
            ))
            .child(field_box(
                p,
                rune::text_input(&st.mcp_token, TextStyle::new(13.0, 440.0))
                    .placeholder(
                        if st.mcp_kind_local {
                            loc("توکن ربات / API (برای بله، ایتا، روبیکا، سروش، گپ)", "Bot / API token (optional for local MCP)")
                        } else {
                            loc("توکن Bearer (اختیاری)", "Bearer token (optional)")
                        },
                        p.faint,
                    )
                    .color(p.text)
                    .on_edit(|app: &mut App| &mut app.kernel.slots.get_mut(&GUI_SETTINGS).mcp_token),
            ))
            .child(
                row()
                    .dir(d)
                    .gap(8.0)
                    .child(
                        widgets::button(loc("ذخیره سرور MCP", "Save MCP server"), ButtonVariant::Neutral)
                            .on_press(|app: &mut App, tx: &mut Tx| {
                                ensure_loaded(app);
                                let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                                let name = st.mcp_name.text.trim().to_owned();
                                let target = st.mcp_target.text.trim().to_owned();
                                if !valid_slug(&name) || target.is_empty() {
                                    st.mcp_status = Some(loc("نام معتبر (حروف انگلیسی، عدد، خط تیره) و آدرس/دستور را وارد کنید.", "Enter a valid slug name and URL/command.").to_owned());
                                    tx.instant();
                                    return;
                                }
                                let existing = st.mcp_editing.as_deref()
                                    .and_then(|prev| st.mcps.iter().find(|x| x.name == prev))
                                    .or_else(|| st.mcps.iter().find(|x| x.name == name));
                                let env_key = existing.map(|x| x.env_key.clone()).unwrap_or_default();
                                let description = existing.map(|x| x.description.clone()).unwrap_or_default();
                                let token = st.mcp_token.text.trim().to_owned();
                                let item = CustomMcp {
                                    name: name.clone(),
                                    kind: if st.mcp_kind_local { "local" } else { "remote" }.to_owned(),
                                    target,
                                    token,
                                    env_key,
                                    description,
                                    enabled: true,
                                };
                                if let Some(prev) = st.mcp_editing.take() {
                                    st.mcps.retain(|x| x.name != prev && x.name != name);
                                } else {
                                    st.mcps.retain(|x| x.name != name);
                                }
                                st.mcps.push(item);
                                st.mcps.sort_by(|a, b| a.name.cmp(&b.name));
                                st.mcp_name = TextEdit::new("");
                                st.mcp_target = TextEdit::new("");
                                st.mcp_token = TextEdit::new("");
                                st.mcp_status = Some(match save_mcps(&st.mcps) {
                                    Ok(()) => loc("سرور MCP ذخیره شد. برای فعال‌سازی روی موتور، برنامه را مجدداً باز کنید.", "MCP server saved. Restart PaastaCode to activate it.").to_owned(),
                                    Err(e) => e,
                                });
                                tx.instant();
                            })
                            .build(&kit(p))
                            .key("gui-mcp-save"),
                    )
                    .children(st.mcp_editing.is_some().then(|| {
                        widgets::button(loc("لغو", "Cancel"), ButtonVariant::Neutral)
                            .on_press(|app: &mut App, tx: &mut Tx| {
                                let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                                st.mcp_editing = None;
                                st.mcp_name = TextEdit::new("");
                                st.mcp_target = TextEdit::new("");
                                st.mcp_token = TextEdit::new("");
                                tx.instant();
                            })
                            .build(&kit(p))
                            .key("gui-mcp-cancel")
                    })),
            )
            .children(st.mcp_status.as_ref().map(|msg| {
                text(msg.clone()).dir(d).w_full().wrap().font(TextStyle::new(12.0, 500.0)).color(p.accent)
            })),
    );

    Some(
        col()
            .key("settings-paasta-mcps-gui")
            .dir(d)
            .w_full()
            .min_w(0.0)
            .gap(12.0)
            .child(form)
            .children((!items.is_empty()).then(|| card(p, col().w_full().gap(6.0).child(text(loc("سرورهای سفارشی ذخیره‌شده", "Saved custom servers")).dir(d).font(TextStyle::new(13.0, 600.0)).color(p.text)).children(items)))),
    )
}

/// Settings › Extensions › Skills manual add/edit/delete manager.
pub(crate) fn skills_panel(s: &App, p: &Pal) -> Option<El> {
    if !crate::paasta_brand::enabled() {
        return None;
    }
    let st = s.kernel.slots.try_get(&GUI_SETTINGS)?;
    let d = dir();
    let list = if st.loaded { st.skills.clone() } else { load_skills() };

    let mut items = Vec::new();
    for sk in list {
        let slug_edit = sk.slug.clone();
        let slug_del = sk.slug.clone();
        let sk_copy = sk.clone();
        items.push(
            row()
                .key(format!("gui-skill-{}", sk.slug))
                .dir(d)
                .w_full()
                .min_w(0.0)
                .justify_between()
                .center_y()
                .gap(8.0)
                .padding(10.0)
                .radius(8.0)
                .fill(p.bg_base)
                .box_shadow(Pal::ring_in(p.border_muted))
                .child(
                    col()
                        .grow(1.0)
                        .min_w(0.0)
                        .gap(2.0)
                        .child(text(sk.slug.clone()).dir(Direction::Ltr).font(TextStyle::new(13.0, 600.0)).color(p.text))
                        .child(text(sk.description.clone()).dir(d).font(TextStyle::new(11.5, 420.0)).color(p.muted).truncate()),
                )
                .child(
                    row()
                        .gap(6.0)
                        .child(
                            widgets::button(loc("ویرایش", "Edit"), ButtonVariant::Neutral)
                                .on_press(move |app: &mut App, tx: &mut Tx| {
                                    ensure_loaded(app);
                                    let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                                    st.skill_editing = Some(slug_edit.clone());
                                    st.skill_name = TextEdit::new(&sk_copy.slug);
                                    st.skill_desc = TextEdit::new(&sk_copy.description);
                                    st.skill_body = TextEdit::new(&sk_copy.instructions);
                                    tx.instant();
                                })
                                .build(&kit(p))
                                .key(format!("gui-skill-edit-{}", sk.slug)),
                        )
                        .child(
                            widgets::button(loc("حذف", "Delete"), ButtonVariant::Neutral)
                                .on_press(move |app: &mut App, tx: &mut Tx| {
                                    ensure_loaded(app);
                                    if let Some(dir) = skills_dir() {
                                        let _ = std::fs::remove_dir_all(dir.join(&slug_del));
                                    }
                                    let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                                    st.skills.retain(|x| x.slug != slug_del);
                                    st.skill_status = Some(loc("مهارت حذف شد.", "Skill deleted.").to_owned());
                                    tx.instant();
                                })
                                .build(&kit(p))
                                .key(format!("gui-skill-del-{}", sk.slug)),
                        ),
                ),
        );
    }

    let form = card(
        p,
        col()
            .w_full()
            .gap(8.0)
            .child(
                text(if st.skill_editing.is_some() {
                    loc("ویرایش مهارت", "Edit Skill")
                } else {
                    loc("افزودن مهارت دستی (SKILL.md)", "Add Skill Manually (SKILL.md)")
                })
                .dir(d)
                .font(TextStyle::new(13.5, 600.0))
                .color(p.text),
            )
            .child(field_box(
                p,
                rune::text_input(&st.skill_name, TextStyle::new(13.0, 440.0))
                    .placeholder(loc("نام کوتاه مهارت (مثلاً persian-reviewer)", "Skill slug (e.g. persian-reviewer)"), p.faint)
                    .color(p.text)
                    .on_edit(|app: &mut App| &mut app.kernel.slots.get_mut(&GUI_SETTINGS).skill_name),
            ))
            .child(field_box(
                p,
                rune::text_input(&st.skill_desc, TextStyle::new(13.0, 440.0))
                    .placeholder(loc("توضیح کوتاه (چه زمانی این مهارت فعال شود)", "Short description"), p.faint)
                    .color(p.text)
                    .on_edit(|app: &mut App| &mut app.kernel.slots.get_mut(&GUI_SETTINGS).skill_desc),
            ))
            .child(field_box(
                p,
                rune::text_input(&st.skill_body, TextStyle::new(13.0, 440.0))
                    .placeholder(loc("دستورالعمل‌های مهارت برای هوش مصنوعی...", "Skill instructions for the AI..."), p.faint)
                    .color(p.text)
                    .on_edit(|app: &mut App| &mut app.kernel.slots.get_mut(&GUI_SETTINGS).skill_body),
            ))
            .child(
                row()
                    .dir(d)
                    .gap(8.0)
                    .child(
                        widgets::button(loc("ذخیره مهارت", "Save skill"), ButtonVariant::Neutral)
                            .on_press(|app: &mut App, tx: &mut Tx| {
                                ensure_loaded(app);
                                let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                                let slug = st.skill_name.text.trim().to_owned();
                                let desc = st.skill_desc.text.trim().to_owned();
                                let body = st.skill_body.text.trim().to_owned();
                                if !valid_slug(&slug) || body.is_empty() {
                                    st.skill_status = Some(loc("نام کوتاه انگلیسی و متن دستورالعمل الزامی است.", "A valid slug name and instructions are required.").to_owned());
                                    tx.instant();
                                    return;
                                }
                                let content = format!("---\nname: {slug}\ndescription: {desc}\n---\n\n{body}\n");
                                let res = skills_dir()
                                    .ok_or_else(|| "مسیر مهارت‌ها پیدا نشد".to_owned())
                                    .and_then(|dir| {
                                        let target = dir.join(&slug);
                                        std::fs::create_dir_all(&target).map_err(|e| e.to_string())?;
                                        std::fs::write(target.join("SKILL.md"), content).map_err(|e| e.to_string())
                                    });
                                match res {
                                    Ok(()) => {
                                        st.skill_editing = None;
                                        st.skill_name = TextEdit::new("");
                                        st.skill_desc = TextEdit::new("");
                                        st.skill_body = TextEdit::new("");
                                        st.skills = load_skills();
                                        st.skill_status = Some(loc("مهارت ذخیره شد.", "Skill saved.").to_owned());
                                    }
                                    Err(e) => st.skill_status = Some(e),
                                }
                                tx.instant();
                            })
                            .build(&kit(p))
                            .key("gui-skill-save"),
                    )
                    .children(st.skill_editing.is_some().then(|| {
                        widgets::button(loc("لغو", "Cancel"), ButtonVariant::Neutral)
                            .on_press(|app: &mut App, tx: &mut Tx| {
                                let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                                st.skill_editing = None;
                                st.skill_name = TextEdit::new("");
                                st.skill_desc = TextEdit::new("");
                                st.skill_body = TextEdit::new("");
                                tx.instant();
                            })
                            .build(&kit(p))
                            .key("gui-skill-cancel")
                    })),
            )
            .children(st.skill_status.as_ref().map(|msg| {
                text(msg.clone()).dir(d).w_full().wrap().font(TextStyle::new(12.0, 500.0)).color(p.accent)
            })),
    );

    Some(
        col()
            .key("settings-paasta-skills-gui")
            .dir(d)
            .w_full()
            .min_w(0.0)
            .gap(12.0)
            .child(form)
            .children((!items.is_empty()).then(|| card(p, col().w_full().gap(6.0).child(text(loc("مهارت‌های شخصی ذخیره‌شده", "Saved custom skills")).dir(d).font(TextStyle::new(13.0, 600.0)).color(p.text)).children(items)))),
    )
}

/// Settings › Extensions › Plugins manual add/toggle/delete manager.
pub(crate) fn plugins_panel(s: &App, p: &Pal) -> Option<El> {
    if !crate::paasta_brand::enabled() {
        return None;
    }
    let st = s.kernel.slots.try_get(&GUI_SETTINGS)?;
    let d = dir();
    let list = if st.loaded { st.plugins.clone() } else { load_plugins() };

    let mut items = Vec::new();
    for pl in list {
        let spec_tog = pl.spec.clone();
        let spec_del = pl.spec.clone();
        items.push(
            row()
                .key(format!("gui-plugin-{}", pl.spec))
                .dir(d)
                .w_full()
                .min_w(0.0)
                .justify_between()
                .center_y()
                .gap(8.0)
                .padding(10.0)
                .radius(8.0)
                .fill(p.bg_base)
                .box_shadow(Pal::ring_in(p.border_muted))
                .child(
                    row()
                        .grow(1.0)
                        .min_w(0.0)
                        .gap(6.0)
                        .center_y()
                        .child(text(pl.spec.clone()).dir(Direction::Ltr).font(TextStyle::new(13.0, 560.0)).color(p.text).truncate())
                        .child(badge(p, if pl.enabled { loc("فعال", "On") } else { loc("غیرفعال", "Off") }, pl.enabled)),
                )
                .child(
                    row()
                        .gap(6.0)
                        .child(
                            widgets::button(if pl.enabled { loc("خاموش", "Off") } else { loc("روشن", "On") }, ButtonVariant::Neutral)
                                .on_press(move |app: &mut App, tx: &mut Tx| {
                                    ensure_loaded(app);
                                    let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                                    if let Some(x) = st.plugins.iter_mut().find(|x| x.spec == spec_tog) {
                                        x.enabled = !x.enabled;
                                    }
                                    st.plugin_status = Some(match save_plugins(&st.plugins) {
                                        Ok(()) => loc("ذخیره شد — برای اعمال، پاستاکد را مجدداً باز کنید.", "Saved — restart PaastaCode to apply.").to_owned(),
                                        Err(e) => e,
                                    });
                                    tx.instant();
                                })
                                .build(&kit(p))
                                .key(format!("gui-plugin-tog-{}", pl.spec)),
                        )
                        .child(
                            widgets::button(loc("حذف", "Delete"), ButtonVariant::Neutral)
                                .on_press(move |app: &mut App, tx: &mut Tx| {
                                    ensure_loaded(app);
                                    let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                                    st.plugins.retain(|x| x.spec != spec_del);
                                    st.plugin_status = Some(match save_plugins(&st.plugins) {
                                        Ok(()) => loc("افزونه حذف شد.", "Plugin removed.").to_owned(),
                                        Err(e) => e,
                                    });
                                    tx.instant();
                                })
                                .build(&kit(p))
                                .key(format!("gui-plugin-del-{}", pl.spec)),
                        ),
                ),
        );
    }

    let form = card(
        p,
        col()
            .w_full()
            .gap(8.0)
            .child(
                text(loc("افزودن افزونه دستی (نام بسته یا مسیر فایل)", "Add Plugin Manually (Package or Local Path)"))
                    .dir(d)
                    .font(TextStyle::new(13.5, 600.0))
                    .color(p.text),
            )
            .child(field_box(
                p,
                rune::text_input(&st.plugin_spec, TextStyle::new(13.0, 440.0))
                    .placeholder(loc("مثلاً my-paasta-plugin یا file:///...", "e.g. my-paasta-plugin or file:///..."), p.faint)
                    .color(p.text)
                    .on_edit(|app: &mut App| &mut app.kernel.slots.get_mut(&GUI_SETTINGS).plugin_spec),
            ))
            .child(
                widgets::button(loc("افزودن افزونه", "Add plugin"), ButtonVariant::Neutral)
                    .on_press(|app: &mut App, tx: &mut Tx| {
                        ensure_loaded(app);
                        let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                        let spec = st.plugin_spec.text.trim().to_owned();
                        if spec.is_empty() {
                            st.plugin_status = Some(loc("نام بسته یا مسیر افزونه را وارد کنید.", "Enter a package name or local path.").to_owned());
                            tx.instant();
                            return;
                        }
                        st.plugins.retain(|x| x.spec != spec);
                        st.plugins.push(CustomPlugin { spec, enabled: true });
                        st.plugin_spec = TextEdit::new("");
                        st.plugin_status = Some(match save_plugins(&st.plugins) {
                            Ok(()) => loc("افزونه ذخیره شد. پس از راه‌اندازی مجدد فعال می‌شود.", "Plugin saved. Restart PaastaCode to activate it.").to_owned(),
                            Err(e) => e,
                        });
                        tx.instant();
                    })
                    .build(&kit(p))
                    .key("gui-plugin-add"),
            )
            .children(st.plugin_status.as_ref().map(|msg| {
                text(msg.clone()).dir(d).w_full().wrap().font(TextStyle::new(12.0, 500.0)).color(p.accent)
            })),
    );

    Some(
        col()
            .key("settings-paasta-plugins-gui")
            .dir(d)
            .w_full()
            .min_w(0.0)
            .gap(12.0)
            .child(form)
            .children((!items.is_empty()).then(|| card(p, col().w_full().gap(6.0).child(text(loc("افزونه‌های اضافه‌شده", "Added plugins")).dir(d).font(TextStyle::new(13.0, 600.0)).color(p.text)).children(items)))),
    )
}
