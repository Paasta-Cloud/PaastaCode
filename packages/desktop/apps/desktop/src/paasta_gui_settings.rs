//! PaastaCode GUI Settings panels (Live Models, Separate API Key, GUI MCPs, Manual Skills & Plugins).
//! All forms persist cleanly to cross-platform local state files with zero raw JSON required.
use std::path::PathBuf;

use opencode_kernel::Slot;
use opencode_ui::palette::{Elevate, Pal, kit};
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

#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct TokenOptConfig {
    #[serde(default = "default_true")]
    pub auto_compact: bool,
    #[serde(default = "default_true")]
    pub background_compact: bool,
    #[serde(default = "default_true")]
    pub eco_context_cap: bool,
    #[serde(default = "default_true")]
    pub web_search_auto: bool,
    #[serde(default = "default_buffer_pct")]
    pub buffer_pct: u8,
    #[serde(default = "default_keep_tokens")]
    pub keep_tokens: u32,
}

fn default_buffer_pct() -> u8 {
    25
}
fn default_keep_tokens() -> u32 {
    12_000
}

impl Default for TokenOptConfig {
    fn default() -> Self {
        Self {
            auto_compact: true,
            background_compact: true,
            eco_context_cap: true,
            web_search_auto: true,
            buffer_pct: 25,
            keep_tokens: 12_000,
        }
    }
}

pub(crate) struct GuiSettingsState {
    loaded: bool,
    // Models filter
    pub models_cat: u8, // 0=all, 1=chat, 2=image, 3=video
    pub models_search: TextEdit,
    // Providers API key
    pub api_key_input: TextEdit,
    pub api_key_status: Option<String>,
    // Token optimization & support report
    pub token_opt: TokenOptConfig,
    pub support_status: Option<String>,
    pub support_last_path: Option<String>,
    // MCPs GUI
    pub mcps: Vec<CustomMcp>,
    pub mcp_modal_open: bool,
    pub mcp_editing: Option<String>,
    pub mcp_name: TextEdit,
    pub mcp_kind_local: bool,
    pub mcp_target: TextEdit,
    pub mcp_token: TextEdit,
    pub mcp_status: Option<String>,
    // Skills GUI
    pub skills: Vec<LocalSkill>,
    pub skill_modal_open: bool,
    pub skill_editing: Option<String>,
    pub skill_name: TextEdit,
    pub skill_desc: TextEdit,
    pub skill_body: TextEdit,
    pub skill_status: Option<String>,
    // Plugins GUI
    pub plugins: Vec<CustomPlugin>,
    pub plugin_modal_open: bool,
    pub plugin_editing: Option<String>,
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
            token_opt: load_token_opt(),
            support_status: None,
            support_last_path: None,
            mcps: Vec::new(),
            mcp_modal_open: false,
            mcp_editing: None,
            mcp_name: TextEdit::new(""),
            mcp_kind_local: false,
            mcp_target: TextEdit::new(""),
            mcp_token: TextEdit::new(""),
            mcp_status: None,
            skills: Vec::new(),
            skill_modal_open: false,
            skill_editing: None,
            skill_name: TextEdit::new(""),
            skill_desc: TextEdit::new(""),
            skill_body: TextEdit::new(""),
            skill_status: None,
            plugins: Vec::new(),
            plugin_modal_open: false,
            plugin_editing: None,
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
    if let Some(home) = std::env::var_os("PAASTACODE_HOME") {
        return Some(PathBuf::from(home).join("engine-config").join("skills"));
    }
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
fn token_opt_path() -> Option<PathBuf> {
    state_dir().map(|d| d.join("token-opt.json"))
}

pub(crate) fn load_token_opt() -> TokenOptConfig {
    token_opt_path()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_token_opt(cfg: &TokenOptConfig) -> Result<(), String> {
    let path = token_opt_path().ok_or_else(|| "مسیر ذخیره پیدا نشد".to_owned())?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| e.to_string())?;
    #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
    crate::paasta_direct_auth::notify_config_changed();
    Ok(())
}

fn support_report_path() -> Option<PathBuf> {
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"));
    let desktop = home.as_ref().map(|h| PathBuf::from(h).join("Desktop"));
    let dir = match desktop {
        Some(d) if d.is_dir() => d,
        _ => {
            if let Some(p_home) = std::env::var_os("PAASTACODE_HOME") {
                PathBuf::from(p_home).join("support-reports")
            } else {
                PathBuf::from(home?).join(".paastacode").join("support-reports")
            }
        }
    };
    Some(dir.join(format!("paasta-support-report-{ts}.json")))
}

fn open_local_path(target: &std::path::Path, reveal_parent: bool) {
    let path = if reveal_parent {
        target.parent().unwrap_or(target)
    } else {
        target
    };
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("explorer")
            .arg(path)
            .creation_flags(0x0800_0000)
            .spawn();
    }
    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("open").arg(path).spawn();
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let _ = std::process::Command::new("xdg-open").arg(path).spawn();
    }
}

/// Builds a 100%-sanitized structural JSON report for PaastaCloud support tickets.
/// Never includes API keys, auth headers, raw user messages, or tool arguments/outputs.
fn export_sanitized_support_report(target_session_id: Option<&str>) -> Result<(PathBuf, String), String> {
    use serde_json::{Value, json};
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(std::time::Duration::from_secs(8)))
        .build()
        .into();
    let mut incidents: Vec<Value> = Vec::new();
    let mut sessions_checked = 0usize;
    let Some((base, auth)) = crate::paasta_teams::server_endpoint() else {
        return Err(loc("سرویس داخلی پاستاکد در دسترس نیست.", "Local PaastaCode service is unavailable.").to_owned());
    };
    let mut session_ids: Vec<String> = Vec::new();
    if let Some(sid) = target_session_id {
        session_ids.push(sid.to_owned());
    } else if let Ok(mut resp) = {
        let mut req = agent.get(&format!("{base}/api/session"));
        if !auth.is_empty() {
            req = req.header("Authorization", &auth);
        }
        req.call()
    } {
        if let Ok(body) = resp.body_mut().read_to_string() {
            if let Ok(val) = serde_json::from_str::<Value>(&body) {
                let list = val.as_array()
                    .or_else(|| val.get("data").and_then(Value::as_array))
                    .cloned()
                    .unwrap_or_default();
                for sess in list.iter().take(6) {
                    if let Some(sid) = sess.get("id").and_then(Value::as_str) {
                        session_ids.push(sid.to_owned());
                    }
                }
            }
        }
    }
    for sid in session_ids {
        sessions_checked += 1;
        let url = format!("{base}/api/session/{sid}/message?limit=40&order=desc");
        let mut req = agent.get(&url);
        if !auth.is_empty() {
            req = req.header("Authorization", &auth);
        }
        let Ok(mut mresp) = req.call() else { continue };
        let Ok(mbody) = mresp.body_mut().read_to_string() else { continue };
        let Ok(mval) = serde_json::from_str::<Value>(&mbody) else { continue };
        let msgs = mval.as_array()
            .or_else(|| mval.get("data").and_then(Value::as_array))
            .cloned()
            .unwrap_or_default();
        for msg in msgs {
            let info = msg.get("info").unwrap_or(&msg);
            let Some(err) = info.get("error").filter(|v| !v.is_null()) else { continue };
            let parts_summary: Vec<Value> = msg.get("parts")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter().map(|pt| {
                        let kind = pt.get("type").and_then(Value::as_str).unwrap_or("unknown");
                        match kind {
                            "tool" => json!({
                                "type": "tool",
                                "tool": pt.get("tool").or_else(|| pt.get("name")),
                                "status": pt.pointer("/state/status"),
                                "hasAttachments": pt.pointer("/state/attachments").is_some_and(|v| !v.is_null()),
                            }),
                            "file" => json!({
                                "type": "file",
                                "mime": pt.get("mime"),
                            }),
                            "text" | "reasoning" => json!({
                                "type": kind,
                                "length": pt.get("text").and_then(Value::as_str).map(str::len).unwrap_or(0),
                            }),
                            _ => json!({ "type": kind }),
                        }
                    }).collect()
                })
                .unwrap_or_default();
            let err_body = err.pointer("/response/body")
                .and_then(Value::as_str)
                .and_then(|s| serde_json::from_str::<Value>(s).ok());
            incidents.push(json!({
                "sessionId": sid,
                "model": info.get("model"),
                "errorType": err.get("type"),
                "httpStatus": err.get("status"),
                "errorBody": err_body,
                "tokens": info.get("tokens"),
                "finish": info.get("finish"),
                "time": info.get("time"),
                "parts": parts_summary,
            }));
        }
    }
    let opt = load_token_opt();
    let cfg_path = std::env::var_os("PAASTACODE_HOME")
        .map(|h| PathBuf::from(h).join("engine-config").join("opencode.json"))
        .or_else(|| {
            std::env::var_os("USERPROFILE")
                .or_else(|| std::env::var_os("HOME"))
                .map(|h| PathBuf::from(h).join(".paastacode").join("engine-config").join("opencode.json"))
        });
    let compaction_cfg = cfg_path
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|d| d.get("compaction").cloned());
    let report = json!({
        "schema": "paastacode.support.sanitized_report.v1",
        "client": {
            "app": "PaastaCode",
            "version": env!("CARGO_PKG_VERSION"),
            "endpoint": "/api/ai/v1/chat/completions",
            "sdk": "@opencode/ai/providers/openai-compatible",
        },
        "privacyGuarantee": {
            "containsApiKeysOrTokens": false,
            "containsRawUserMessages": false,
            "containsToolArgumentsOrOutputs": false,
            "containsProjectFileContents": false,
        },
        "scope": target_session_id.unwrap_or("recent-sessions"),
        "tokenOptimization": {
            "autoCompact": opt.auto_compact,
            "backgroundCompact": opt.background_compact,
            "ecoContextCap": opt.eco_context_cap,
            "webSearchAuto": opt.web_search_auto,
            "bufferPct": opt.buffer_pct,
            "keepTokens": opt.keep_tokens,
            "appliedCompaction": compaction_cfg,
        },
        "sessionsChecked": sessions_checked,
        "incidentCount": incidents.len(),
        "incidents": incidents,
    });
    let out_path = support_report_path().ok_or_else(|| "مسیر ذخیرهٔ گزارش پیدا نشد.".to_owned())?;
    if let Some(parent) = out_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let pretty = serde_json::to_string_pretty(&report).map_err(|e| e.to_string())?;
    std::fs::write(&out_path, pretty).map_err(|e| e.to_string())?;
    let summary = format!(
        "گزارش پشتیبانی پاک‌سازی‌شده پاستاکد آماده است ({} رخداد در {} جلسه، بدون کلید API یا متن پروژه).\nفایل پیوست: {}",
        incidents.len(),
        sessions_checked,
        out_path.display()
    );
    Ok((out_path, summary))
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

fn pill(p: &Pal, key: String, label: &str, active: bool) -> El {
    row()
        .key(key)
        .role("button")
        .px(10.0)
        .py(5.0)
        .radius(999.0)
        .fill(if active { p.accent.alpha(0.18) } else { p.bg_base })
        .box_shadow(Pal::ring_in(if active { p.accent } else { p.border_muted }))
        .child(
            text(label.to_owned())
                .dir(dir())
                .font(TextStyle::new(12.0, if active { 600.0 } else { 460.0 }))
                .color(if active { p.accent } else { p.muted }),
        )
}

fn model_category(id: &str) -> u8 {
    let lower = id.to_ascii_lowercase();
    if lower.ends_with(":image")
        || ["/flux", "/imagen", "/seedream", "/ideogram", "/recraft", "nano-banana"]
            .iter()
            .any(|p| lower.contains(p))
    {
        2
    } else if lower.ends_with(":video")
        || ["/veo", "/kling", "/sora", "/runway", "/hailuo", "happyhorse"]
            .iter()
            .any(|p| lower.contains(p))
    {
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
        )
        .child(
            opencode_ui::widgets::button(loc("به‌روزرسانی مدل‌ها", "Refresh models"), rune_kit::ButtonVariant::Neutral)
                .on_press(|app: &mut App, tx: &mut Tx| {
                    #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
                    crate::paasta_direct_auth::notify_config_changed();
                    crate::status_toast::say(
                        app,
                        loc("در حال دریافت مدل‌های پاستاکلود...", "Refreshing PaastaCloud models..."),
                        loc("فهرست مدل‌های کریدیتی و کیف پول به‌روزرسانی می‌شود.", "Syncing live credit & wallet models from PaastaCloud."),
                    );
                    tx.instant();
                })
                .build(&crate::palette::kit(p))
                .key("pm-refresh-models"),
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
        let empty_msg = if models.is_empty() {
            #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
            let detail = crate::paasta_direct_auth::last_sync_status().unwrap_or_default();
            #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]
            let detail = String::new();
            if detail.is_empty() {
                loc("مدلی بارگذاری نشده است. دکمهٔ «به‌روزرسانی مدل‌ها» را بزنید یا اتصال حساب را بررسی کنید.", "No models loaded yet. Click Refresh models or check your PaastaCloud connection.").to_owned()
            } else {
                format!("{} ({detail})", loc("مدلی بارگذاری نشده است.", "No models loaded yet."))
            }
        } else {
            loc("مدلی با این جستجو پیدا نشد.", "No models match your filter.").to_owned()
        };
        col().w_full().py(16.0).child(
            text(empty_msg)
            .dir(d)
            .wrap()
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

    let opt = st.token_opt.clone();
    let setting_row = |title: &'static str, desc: &'static str, control: El| {
        row()
            .dir(d)
            .w_full()
            .justify_between()
            .center_y()
            .gap(16.0)
            .py(10.0)
            .child(
                col()
                    .grow(1.0)
                    .min_w(0.0)
                    .gap(2.0)
                    .child(text(title).dir(d).font(TextStyle::new(13.5, 550.0)).color(p.text))
                    .child(text(desc).dir(d).w_full().wrap().font(TextStyle::new(12.0, 420.0)).color(p.muted)),
            )
            .child(control)
    };
    let toggle_btn = |key: String, on: bool| -> El {
        let track = row()
            .key(key)
            .role("switch")
            .checked(on)
            .dir(Direction::Ltr)
            .w(40.0)
            .h(22.0)
            .px(3.0)
            .radius(999.0)
            .center_y()
            .fill(if on { p.accent } else { p.layer3 })
            .border(1.0, if on { p.accent } else { p.border_muted });
        let track = if on { track.justify_end() } else { track.justify_start() };
        track.child(
            rune::el()
                .size(16.0, 16.0)
                .radius(999.0)
                .fill(if on { p.bg_base } else { p.muted }),
        )
    };
    let divider = || rune::el().w_full().h(1.0).fill(p.border_muted);
    let opt_card = card(
        p,
        col()
            .w_full()
            .gap(0.0)
            .child(setting_row(
                loc("فشرده‌سازی خودکار", "Automatic compaction"),
                loc("وقتی گفتگو طولانی می‌شود، به‌صورت خودکار خلاصه می‌شود.", "Automatically summarizes long conversations to save tokens."),
                toggle_btn("gui-opt-auto".into(), opt.auto_compact).on_press(|app: &mut App, tx: &mut Tx| {
                    let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                    st.token_opt.auto_compact = !st.token_opt.auto_compact;
                    let _ = save_token_opt(&st.token_opt);
                    tx.instant();
                }),
            ))
            .child(divider())
            .child(setting_row(
                loc("خلاصه‌سازی در پس‌زمینه", "Background compaction"),
                loc("در زمان بیکاری آماده می‌شود تا بدون معطلی اعمال شود.", "Prepares summaries while idle with zero wait time."),
                toggle_btn("gui-opt-bg".into(), opt.background_compact).on_press(|app: &mut App, tx: &mut Tx| {
                    let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                    st.token_opt.background_compact = !st.token_opt.background_compact;
                    let _ = save_token_opt(&st.token_opt);
                    tx.instant();
                }),
            ))
            .child(divider())
            .child(setting_row(
                loc("سقف محافظ زمینه", "Safe context limit"),
                loc("جلوگیری از خطای ۴۰۰ مدل و قفل سهمیه ۵ ساعته در گفتگوهای سنگین.", "Prevents provider 400 errors and 5-hour quota locks."),
                toggle_btn("gui-opt-cap".into(), opt.eco_context_cap).on_press(|app: &mut App, tx: &mut Tx| {
                    let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                    st.token_opt.eco_context_cap = !st.token_opt.eco_context_cap;
                    let _ = save_token_opt(&st.token_opt);
                    tx.instant();
                }),
            ))
            .child(divider())
            .child(setting_row(
                loc("جست‌وجوی وب خودکار", "Automatic web search"),
                loc("بدون نمایش پیام اجازهٔ انگلیسی برای دریافت اطلاعات به‌روز.", "Enables web search directly without English permission prompts."),
                toggle_btn("gui-opt-web".into(), opt.web_search_auto).on_press(|app: &mut App, tx: &mut Tx| {
                    let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                    st.token_opt.web_search_auto = !st.token_opt.web_search_auto;
                    let _ = save_token_opt(&st.token_opt);
                    tx.instant();
                }),
            ))
            .child(divider())
            .child(setting_row(
                loc("فضای آزاد قبل از خلاصه‌سازی", "Compaction headroom"),
                loc("درصد باقی‌مانده از زمینه پیش از شروع فشرده‌سازی.", "Share of context kept free before auto-compaction runs."),
                row().dir(d).gap(4.0).children([20u8, 25, 30].into_iter().map(|pct| {
                    pill(p, format!("gui-opt-buf-{pct}"), &format!("{pct}%"), opt.buffer_pct == pct)
                        .on_press(move |app: &mut App, tx: &mut Tx| {
                            let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                            st.token_opt.buffer_pct = pct;
                            let _ = save_token_opt(&st.token_opt);
                            tx.instant();
                        })
                })),
            )),
    );

    let session_rows: Vec<El> = s.sessions
        .iter()
        .take(5)
        .map(|sess| {
            let sid = sess.id.to_string();
            let title = if sess.title.trim().is_empty() {
                loc("جلسهٔ بدون عنوان", "Untitled session").to_owned()
            } else {
                sess.title.to_string()
            };
            row()
                .key(format!("gui-sup-sess-{sid}"))
                .dir(d)
                .w_full()
                .justify_between()
                .center_y()
                .gap(8.0)
                .py(6.0)
                .child(
                    text(title)
                        .dir(Direction::Auto)
                        .grow(1.0)
                        .min_w(0.0)
                        .truncate()
                        .font(TextStyle::new(12.5, 460.0))
                        .color(p.text),
                )
                .child(
                    widgets::button(loc("گزارش JSON", "Export JSON"), ButtonVariant::Neutral)
                        .on_press(move |app: &mut App, tx: &mut Tx| {
                            let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                            match export_sanitized_support_report(Some(&sid)) {
                                Ok((path, summary)) => {
                                    tx.copy(summary);
                                    let ps = path.to_string_lossy().into_owned();
                                    st.support_status = Some(format!("{} {ps}", loc("ذخیره شد و خلاصه کپی شد:", "Saved & copied:")));
                                    st.support_last_path = Some(ps);
                                }
                                Err(e) => {
                                    st.support_status = Some(format!("{} {e}", loc("خطا:", "Error:")));
                                }
                            }
                            tx.instant();
                        })
                        .build(&kit(p))
                        .key(format!("gui-sup-btn-{}", sess.id)),
                )
        })
        .collect();

    let last_actions = st.support_last_path.clone().map(|path_str| {
        let p_copy = path_str.clone();
        let p_open = path_str.clone();
        let p_dir = path_str.clone();
        row()
            .dir(d)
            .gap(6.0)
            .wrap()
            .pt(4.0)
            .child(
                widgets::button(loc("کپی مسیر", "Copy path"), ButtonVariant::Neutral)
                    .on_press(move |_app: &mut App, tx: &mut Tx| {
                        tx.copy(p_copy.clone());
                        tx.instant();
                    })
                    .build(&kit(p))
                    .key("gui-sup-copy-path"),
            )
            .child(
                widgets::button(loc("باز کردن فایل", "Open file"), ButtonVariant::Neutral)
                    .on_press(move |_app: &mut App, tx: &mut Tx| {
                        open_local_path(std::path::Path::new(&p_open), false);
                        tx.instant();
                    })
                    .build(&kit(p))
                    .key("gui-sup-open-file"),
            )
            .child(
                widgets::button(loc("باز کردن پوشه", "Open folder"), ButtonVariant::Neutral)
                    .on_press(move |_app: &mut App, tx: &mut Tx| {
                        open_local_path(std::path::Path::new(&p_dir), true);
                        tx.instant();
                    })
                    .build(&kit(p))
                    .key("gui-sup-open-dir"),
            )
    });

    let support_card = card(
        p,
        col()
            .w_full()
            .gap(6.0)
            .child(setting_row(
                loc("گزارش پشتیبانی (JSON)", "Support report (JSON)"),
                loc("برای هر جلسه جداگانه یا همه جلسات (بدون کلید یا متن پروژه).", "Per-session or combined sanitized JSON (no keys or code)."),
                widgets::button(loc("همه جلسات", "All sessions"), ButtonVariant::Neutral)
                    .on_press(|app: &mut App, tx: &mut Tx| {
                        let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                        match export_sanitized_support_report(None) {
                            Ok((path, summary)) => {
                                tx.copy(summary);
                                let ps = path.to_string_lossy().into_owned();
                                st.support_status = Some(format!("{} {ps}", loc("ذخیره شد و خلاصه کپی شد:", "Saved & copied:")));
                                st.support_last_path = Some(ps);
                            }
                            Err(e) => {
                                st.support_status = Some(format!("{} {e}", loc("خطا:", "Error:")));
                            }
                        }
                        tx.instant();
                    })
                    .build(&kit(p))
                    .key("gui-support-export"),
            ))
            .children((!session_rows.is_empty()).then(|| col().w_full().gap(2.0).child(divider()).children(session_rows)))
            .children(st.support_status.as_ref().map(|msg| {
                text(msg.clone())
                    .dir(Direction::Auto)
                    .w_full()
                    .wrap()
                    .font(TextStyle::new(11.5, 480.0))
                    .color(p.muted)
            }))
            .children(last_actions),
    );

    Some(
        col()
            .key("settings-paasta-providers-live")
            .dir(d)
            .w_full()
            .min_w(0.0)
            .gap(12.0)
            .child(primary)
            .child(key_card)
            .child(opt_card)
            .child(support_card),
    )
}

fn icon_action_btn(p: &Pal, key: String, icon_el: El, label: &str, primary: bool, d: Direction) -> El {
    row()
        .key(key)
        .role("button")
        .label(label.to_owned())
        .dir(d)
        .h(30.0)
        .px(10.0)
        .gap(6.0)
        .radius(7.0)
        .center_y()
        .fill(if primary { p.accent.alpha(0.16) } else { p.layer2 })
        .border(1.0, if primary { p.accent.alpha(0.45) } else { p.border_muted })
        .hover(p.hover)
        .press(p.pressed)
        .child(icon_el)
        .child(
            text(label.to_owned())
                .dir(d)
                .font(TextStyle::new(12.0, if primary { 600.0 } else { 500.0 }))
                .color(if primary { p.accent } else { p.text }),
        )
}

fn close_all_modals(st: &mut GuiSettingsState) {
    st.mcp_modal_open = false;
    st.skill_modal_open = false;
    st.plugin_modal_open = false;
}

fn modal_shell(
    p: &Pal,
    d: Direction,
    key: &'static str,
    title: &str,
    lead_icon: El,
    body: El,
    close_fn: fn(&mut App, &mut Tx),
) -> El {
    let header = col()
        .w_full()
        .gap(10.0)
        .child(
            row()
                .dir(d)
                .w_full()
                .justify_between()
                .center_y()
                .gap(10.0)
                .child(
                    row()
                        .dir(d)
                        .gap(8.0)
                        .center_y()
                        .child(lead_icon)
                        .child(text(title.to_owned()).dir(d).font(TextStyle::new(14.5, 650.0)).color(p.text)),
                )
                .child(
                    row()
                        .key(format!("{key}-close"))
                        .role("button")
                        .label(loc("بستن", "Close").to_owned())
                        .size(28.0, 28.0)
                        .radius(6.0)
                        .center()
                        .hover(p.hover)
                        .press(p.pressed)
                        .on_press(close_fn)
                        .child(icon(&ic::CLOSE, 14.0).color(p.icon_muted)),
                ),
        )
        .child(rune::el().w_full().h(1.0).fill(p.border_muted));
    let dialog = col()
        .key(key)
        .dir(d)
        .w_frac(0.92)
        .max_w(520.0)
        .gap(12.0)
        .padding(18.0)
        .radius(12.0)
        .fill(p.bg_base)
        .border(1.0, p.border_muted)
        .elevate(p.overlay)
        .on_press(|_: &mut App| {})
        .child(header)
        .child(body);
    col()
        .key(format!("{key}-scrim"))
        .absolute(0.0, 0.0)
        .w_full()
        .h_full()
        .px(20.0)
        .py(24.0)
        .center()
        .fill(p.scrim)
        .escape_band(rune::EscapeBand::MODAL)
        .modal_tx(true, move |app: &mut App, tx: &mut Tx| {
            close_fn(app, tx);
        })
        .child(dialog)
}

/// Renders whichever Add/Edit modal is currently open over the Settings page.
pub(crate) fn active_modal(s: &App, p: &Pal) -> Option<El> {
    if !crate::paasta_brand::enabled() {
        return None;
    }
    let st = s.kernel.slots.try_get(&GUI_SETTINGS)?;
    let d = dir();
    if st.mcp_modal_open {
        return Some(mcp_modal(st, p, d));
    }
    if st.skill_modal_open {
        return Some(skill_modal(st, p, d));
    }
    if st.plugin_modal_open {
        return Some(plugin_modal(st, p, d));
    }
    None
}

fn mcp_modal(st: &GuiSettingsState, p: &Pal, d: Direction) -> El {
    let title = if st.mcp_editing.is_some() {
        loc("ویرایش سرور MCP", "Edit MCP Server")
    } else {
        loc("افزودن سرور MCP جدید", "Add New MCP Server")
    };
    let body = col()
        .w_full()
        .gap(10.0)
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
                        loc("توکن ربات / API (اختیاری برای بله، ایتا، روبیکا...)", "Bot / API token (optional)")
                    } else {
                        loc("توکن Bearer (اختیاری)", "Bearer token (optional)")
                    },
                    p.faint,
                )
                .color(p.text)
                .on_edit(|app: &mut App| &mut app.kernel.slots.get_mut(&GUI_SETTINGS).mcp_token),
        ))
        .children(st.mcp_status.as_ref().map(|msg| {
            text(msg.clone()).dir(d).w_full().wrap().font(TextStyle::new(12.0, 500.0)).color(p.accent)
        }))
        .child(
            row()
                .dir(d)
                .w_full()
                .justify_end()
                .gap(8.0)
                .pt(4.0)
                .child(
                    icon_action_btn(p, "gui-mcp-cancel".into(), icon(&ic::CLOSE, 13.0).color(p.muted), loc("لغو", "Cancel"), false, d)
                        .on_press(|app: &mut App, tx: &mut Tx| {
                            let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                            st.mcp_modal_open = false;
                            st.mcp_editing = None;
                            st.mcp_name = TextEdit::new("");
                            st.mcp_target = TextEdit::new("");
                            st.mcp_token = TextEdit::new("");
                            tx.instant();
                        }),
                )
                .child(
                    icon_action_btn(p, "gui-mcp-save".into(), icon(&ic::CHECK, 13.0).color(p.accent), loc("ذخیره سرور", "Save server"), true, d)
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
                            st.mcp_modal_open = false;
                            st.mcp_status = Some(match save_mcps(&st.mcps) {
                                Ok(()) => loc("سرور MCP ذخیره شد و موتور در حال همگام‌سازی است.", "MCP server saved and syncing.").to_owned(),
                                Err(e) => e,
                            });
                            tx.instant();
                        }),
                ),
        );
    modal_shell(p, d, "gui-mcp-modal", title, icon(&ic::SERVER, 16.0).color(p.accent), body, |app, tx| {
        close_all_modals(app.kernel.slots.get_mut(&GUI_SETTINGS));
        tx.instant();
    })
}

fn skill_modal(st: &GuiSettingsState, p: &Pal, d: Direction) -> El {
    let title = if st.skill_editing.is_some() {
        loc("ویرایش مهارت", "Edit Skill")
    } else {
        loc("افزودن مهارت جدید (SKILL.md)", "Add New Skill (SKILL.md)")
    };
    let body = col()
        .w_full()
        .gap(10.0)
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
        .children(st.skill_status.as_ref().map(|msg| {
            text(msg.clone()).dir(d).w_full().wrap().font(TextStyle::new(12.0, 500.0)).color(p.accent)
        }))
        .child(
            row()
                .dir(d)
                .w_full()
                .justify_end()
                .gap(8.0)
                .pt(4.0)
                .child(
                    icon_action_btn(p, "gui-skill-cancel".into(), icon(&ic::CLOSE, 13.0).color(p.muted), loc("لغو", "Cancel"), false, d)
                        .on_press(|app: &mut App, tx: &mut Tx| {
                            let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                            st.skill_modal_open = false;
                            st.skill_editing = None;
                            st.skill_name = TextEdit::new("");
                            st.skill_desc = TextEdit::new("");
                            st.skill_body = TextEdit::new("");
                            tx.instant();
                        }),
                )
                .child(
                    icon_action_btn(p, "gui-skill-save".into(), icon(&ic::CHECK, 13.0).color(p.accent), loc("ذخیره مهارت", "Save skill"), true, d)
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
                                    if let Some(prev) = st.skill_editing.as_deref().filter(|prev| *prev != slug) {
                                        let _ = std::fs::remove_dir_all(dir.join(prev));
                                    }
                                    let target = dir.join(&slug);
                                    std::fs::create_dir_all(&target).map_err(|e| e.to_string())?;
                                    std::fs::write(target.join("SKILL.md"), content).map_err(|e| e.to_string())
                                });
                            match res {
                                Ok(()) => {
                                    st.skill_modal_open = false;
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
                        }),
                ),
        );
    modal_shell(p, d, "gui-skill-modal", title, icon(&ic::OUTLINE_BRAIN, 16.0).color(p.accent), body, |app, tx| {
        close_all_modals(app.kernel.slots.get_mut(&GUI_SETTINGS));
        tx.instant();
    })
}

fn plugin_modal(st: &GuiSettingsState, p: &Pal, d: Direction) -> El {
    let title = if st.plugin_editing.is_some() {
        loc("ویرایش افزونه", "Edit Plugin")
    } else {
        loc("افزودن افزونه جدید", "Add New Plugin")
    };
    let body = col()
        .w_full()
        .gap(10.0)
        .child(
            text(loc("نام بسته npm یا مسیر محلی افزونه (مثل file:///...) را وارد کنید.", "Enter an npm package name or local plugin path (e.g. file:///...)."))
                .dir(d)
                .w_full()
                .wrap()
                .font(TextStyle::new(12.0, 430.0))
                .color(p.muted),
        )
        .child(field_box(
            p,
            rune::text_input(&st.plugin_spec, TextStyle::new(13.0, 440.0))
                .placeholder(loc("مثلاً my-paasta-plugin یا file:///...", "e.g. my-paasta-plugin or file:///..."), p.faint)
                .color(p.text)
                .on_edit(|app: &mut App| &mut app.kernel.slots.get_mut(&GUI_SETTINGS).plugin_spec),
        ))
        .children(st.plugin_status.as_ref().map(|msg| {
            text(msg.clone()).dir(d).w_full().wrap().font(TextStyle::new(12.0, 500.0)).color(p.accent)
        }))
        .child(
            row()
                .dir(d)
                .w_full()
                .justify_end()
                .gap(8.0)
                .pt(4.0)
                .child(
                    icon_action_btn(p, "gui-plugin-cancel".into(), icon(&ic::CLOSE, 13.0).color(p.muted), loc("لغو", "Cancel"), false, d)
                        .on_press(|app: &mut App, tx: &mut Tx| {
                            let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                            st.plugin_modal_open = false;
                            st.plugin_editing = None;
                            st.plugin_spec = TextEdit::new("");
                            tx.instant();
                        }),
                )
                .child(
                    icon_action_btn(p, "gui-plugin-save".into(), icon(&ic::CHECK, 13.0).color(p.accent), loc("ذخیره افزونه", "Save plugin"), true, d)
                        .on_press(|app: &mut App, tx: &mut Tx| {
                            ensure_loaded(app);
                            let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                            let spec = st.plugin_spec.text.trim().to_owned();
                            if spec.is_empty() {
                                st.plugin_status = Some(loc("نام بسته یا مسیر افزونه را وارد کنید.", "Enter a package name or local path.").to_owned());
                                tx.instant();
                                return;
                            }
                            let enabled = st.plugin_editing.as_deref()
                                .and_then(|prev| st.plugins.iter().find(|x| x.spec == prev))
                                .map_or(true, |x| x.enabled);
                            if let Some(prev) = st.plugin_editing.take() {
                                st.plugins.retain(|x| x.spec != prev && x.spec != spec);
                            } else {
                                st.plugins.retain(|x| x.spec != spec);
                            }
                            st.plugins.push(CustomPlugin { spec, enabled });
                            st.plugin_spec = TextEdit::new("");
                            st.plugin_modal_open = false;
                            st.plugin_status = Some(match save_plugins(&st.plugins) {
                                Ok(()) => loc("افزونه ذخیره شد. پس از راه‌اندازی مجدد فعال می‌شود.", "Plugin saved. Restart PaastaCode to activate it.").to_owned(),
                                Err(e) => e,
                            });
                            tx.instant();
                        }),
                ),
        );
    modal_shell(p, d, "gui-plugin-modal", title, icon(&ic::OUTLINE_SLIDERS, 16.0).color(p.accent), body, |app, tx| {
        close_all_modals(app.kernel.slots.get_mut(&GUI_SETTINGS));
        tx.instant();
    })
}

/// Settings › Extensions › MCPs GUI manager (clean icon-driven list + Add/Edit modal).
pub(crate) fn mcps_panel(s: &App, p: &Pal) -> Option<El> {
    if !crate::paasta_brand::enabled() {
        return None;
    }
    let st = s.kernel.slots.try_get(&GUI_SETTINGS)?;
    let d = dir();
    let list = if st.loaded { st.mcps.clone() } else { load_mcps() };
    let count = list.len();

    let mut items = Vec::new();
    for m in list {
        let name_tog = m.name.clone();
        let name_edit = m.name.clone();
        let name_del = m.name.clone();
        let edit_copy = m.clone();
        let kind_label = if m.kind == "local" { loc("محلی", "Local") } else { loc("راه‌دور", "Remote") };
        let lead_ic = if m.kind == "local" {
            icon(&ic::OUTLINE_CONSOLE, 14.0).color(if m.enabled { p.accent } else { p.muted })
        } else {
            icon(&ic::OUTLINE_GLOBE, 14.0).color(if m.enabled { p.accent } else { p.muted })
        };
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
                    row()
                        .grow(1.0)
                        .min_w(0.0)
                        .gap(10.0)
                        .center_y()
                        .child(row().size(30.0, 30.0).radius(7.0).fill(p.layer2).center().child(lead_ic))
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
                                        .wrap()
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
                        ),
                )
                .child(
                    row()
                        .dir(d)
                        .gap(6.0)
                        .child(
                            icon_action_btn(
                                p,
                                format!("gui-mcp-tog-{}", m.name),
                                icon(&ic::CHECK, 12.0).color(if m.enabled { p.accent } else { p.muted }),
                                if m.enabled { loc("خاموش", "Off") } else { loc("روشن", "On") },
                                m.enabled,
                                d,
                            )
                            .on_press(move |app: &mut App, tx: &mut Tx| {
                                ensure_loaded(app);
                                let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                                if let Some(x) = st.mcps.iter_mut().find(|x| x.name == name_tog) {
                                    x.enabled = !x.enabled;
                                }
                                st.mcp_status = Some(match save_mcps(&st.mcps) {
                                    Ok(()) => loc("ذخیره شد و موتور در حال همگام‌سازی است.", "Saved and syncing.").to_owned(),
                                    Err(e) => e,
                                });
                                tx.instant();
                            }),
                        )
                        .child(
                            icon_action_btn(
                                p,
                                format!("gui-mcp-edit-{}", m.name),
                                icon(&ic::OUTLINE_SLIDERS, 12.0).color(p.muted),
                                loc("ویرایش", "Edit"),
                                false,
                                d,
                            )
                            .on_press(move |app: &mut App, tx: &mut Tx| {
                                ensure_loaded(app);
                                let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                                close_all_modals(st);
                                st.mcp_editing = Some(name_edit.clone());
                                st.mcp_name = TextEdit::new(&edit_copy.name);
                                st.mcp_kind_local = edit_copy.kind == "local";
                                st.mcp_target = TextEdit::new(&edit_copy.target);
                                st.mcp_token = TextEdit::new(&edit_copy.token);
                                st.mcp_status = None;
                                st.mcp_modal_open = true;
                                tx.instant();
                            }),
                        )
                        .child(
                            icon_action_btn(
                                p,
                                format!("gui-mcp-del-{}", m.name),
                                icon(&ic::XMARK_SMALL, 12.0).color(p.muted),
                                loc("حذف", "Delete"),
                                false,
                                d,
                            )
                            .on_press(move |app: &mut App, tx: &mut Tx| {
                                ensure_loaded(app);
                                let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                                st.mcps.retain(|x| x.name != name_del);
                                st.mcp_status = Some(match save_mcps(&st.mcps) {
                                    Ok(()) => loc("سرور حذف شد.", "Server removed.").to_owned(),
                                    Err(e) => e,
                                });
                                tx.instant();
                            }),
                        ),
                ),
        );
    }

    let header = card(
        p,
        row()
            .dir(d)
            .w_full()
            .justify_between()
            .center_y()
            .gap(10.0)
            .child(
                row()
                    .dir(d)
                    .gap(8.0)
                    .center_y()
                    .child(icon(&ic::SERVER, 16.0).color(p.accent))
                    .child(text(loc("سرورهای MCP", "MCP Servers")).dir(d).font(TextStyle::new(14.0, 600.0)).color(p.text))
                    .child(badge(p, &format!("{count}"), count > 0)),
            )
            .child(
                icon_action_btn(
                    p,
                    "gui-mcp-open-add".into(),
                    icon(&ic::PLUS, 13.0).color(p.accent),
                    loc("افزودن MCP", "Add MCP"),
                    true,
                    d,
                )
                .on_press(|app: &mut App, tx: &mut Tx| {
                    ensure_loaded(app);
                    let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                    close_all_modals(st);
                    st.mcp_editing = None;
                    st.mcp_kind_local = false;
                    st.mcp_name = TextEdit::new("");
                    st.mcp_target = TextEdit::new("");
                    st.mcp_token = TextEdit::new("");
                    st.mcp_status = None;
                    st.mcp_modal_open = true;
                    tx.instant();
                }),
            ),
    );

    let is_empty = items.is_empty();
    Some(
        col()
            .key("settings-paasta-mcps-gui")
            .dir(d)
            .w_full()
            .min_w(0.0)
            .gap(10.0)
            .child(header)
            .children(st.mcp_status.as_ref().map(|msg| {
                text(msg.clone()).dir(d).w_full().wrap().font(TextStyle::new(12.0, 500.0)).color(p.accent)
            }))
            .children((!is_empty).then(|| card(p, col().w_full().gap(6.0).children(items))))
            .children(is_empty.then(|| {
                card(
                    p,
                    text(loc("هنوز سرور MCP سفارشی اضافه نشده است. روی «افزودن MCP» کلیک کنید.", "No custom MCP servers yet. Click Add MCP."))
                        .dir(d)
                        .font(TextStyle::new(12.5, 430.0))
                        .color(p.muted),
                )
            })),
    )
}

/// Settings › Extensions › Skills manual manager (clean list + Add/Edit modal).
pub(crate) fn skills_panel(s: &App, p: &Pal) -> Option<El> {
    if !crate::paasta_brand::enabled() {
        return None;
    }
    let st = s.kernel.slots.try_get(&GUI_SETTINGS)?;
    let d = dir();
    let list = if st.loaded { st.skills.clone() } else { load_skills() };
    let count = list.len();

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
                    row()
                        .grow(1.0)
                        .min_w(0.0)
                        .gap(10.0)
                        .center_y()
                        .child(row().size(30.0, 30.0).radius(7.0).fill(p.layer2).center().child(icon(&ic::OUTLINE_BRAIN, 14.0).color(p.accent)))
                        .child(
                            col()
                                .grow(1.0)
                                .min_w(0.0)
                                .gap(2.0)
                                .child(text(sk.slug.clone()).dir(Direction::Ltr).font(TextStyle::new(13.0, 600.0)).color(p.text))
                                .child(text(sk.description.clone()).dir(d).font(TextStyle::new(11.5, 420.0)).color(p.muted).truncate()),
                        ),
                )
                .child(
                    row()
                        .dir(d)
                        .gap(6.0)
                        .child(
                            icon_action_btn(
                                p,
                                format!("gui-skill-edit-{}", sk.slug),
                                icon(&ic::OUTLINE_SLIDERS, 12.0).color(p.muted),
                                loc("ویرایش", "Edit"),
                                false,
                                d,
                            )
                            .on_press(move |app: &mut App, tx: &mut Tx| {
                                ensure_loaded(app);
                                let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                                close_all_modals(st);
                                st.skill_editing = Some(slug_edit.clone());
                                st.skill_name = TextEdit::new(&sk_copy.slug);
                                st.skill_desc = TextEdit::new(&sk_copy.description);
                                st.skill_body = TextEdit::new(&sk_copy.instructions);
                                st.skill_status = None;
                                st.skill_modal_open = true;
                                tx.instant();
                            }),
                        )
                        .child(
                            icon_action_btn(
                                p,
                                format!("gui-skill-del-{}", sk.slug),
                                icon(&ic::XMARK_SMALL, 12.0).color(p.muted),
                                loc("حذف", "Delete"),
                                false,
                                d,
                            )
                            .on_press(move |app: &mut App, tx: &mut Tx| {
                                ensure_loaded(app);
                                if let Some(dir) = skills_dir() {
                                    let _ = std::fs::remove_dir_all(dir.join(&slug_del));
                                }
                                let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                                st.skills.retain(|x| x.slug != slug_del);
                                st.skill_status = Some(loc("مهارت حذف شد.", "Skill deleted.").to_owned());
                                tx.instant();
                            }),
                        ),
                ),
        );
    }

    let header = card(
        p,
        row()
            .dir(d)
            .w_full()
            .justify_between()
            .center_y()
            .gap(10.0)
            .child(
                row()
                    .dir(d)
                    .gap(8.0)
                    .center_y()
                    .child(icon(&ic::OUTLINE_BRAIN, 16.0).color(p.accent))
                    .child(text(loc("مهارت‌های شخصی (SKILL.md)", "Custom Skills (SKILL.md)")).dir(d).font(TextStyle::new(14.0, 600.0)).color(p.text))
                    .child(badge(p, &format!("{count}"), count > 0)),
            )
            .child(
                icon_action_btn(
                    p,
                    "gui-skill-open-add".into(),
                    icon(&ic::PLUS, 13.0).color(p.accent),
                    loc("افزودن مهارت", "Add skill"),
                    true,
                    d,
                )
                .on_press(|app: &mut App, tx: &mut Tx| {
                    ensure_loaded(app);
                    let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                    close_all_modals(st);
                    st.skill_editing = None;
                    st.skill_name = TextEdit::new("");
                    st.skill_desc = TextEdit::new("");
                    st.skill_body = TextEdit::new("");
                    st.skill_status = None;
                    st.skill_modal_open = true;
                    tx.instant();
                }),
            ),
    );

    let is_empty = items.is_empty();
    Some(
        col()
            .key("settings-paasta-skills-gui")
            .dir(d)
            .w_full()
            .min_w(0.0)
            .gap(10.0)
            .child(header)
            .children(st.skill_status.as_ref().map(|msg| {
                text(msg.clone()).dir(d).w_full().wrap().font(TextStyle::new(12.0, 500.0)).color(p.accent)
            }))
            .children((!is_empty).then(|| card(p, col().w_full().gap(6.0).children(items))))
            .children(is_empty.then(|| {
                card(
                    p,
                    text(loc("هنوز مهارتی ثبت نشده است. روی «افزودن مهارت» کلیک کنید.", "No custom skills yet. Click Add skill."))
                        .dir(d)
                        .font(TextStyle::new(12.5, 430.0))
                        .color(p.muted),
                )
            })),
    )
}

/// Settings › Extensions › Plugins manual manager (clean list + Add/Edit modal).
pub(crate) fn plugins_panel(s: &App, p: &Pal) -> Option<El> {
    if !crate::paasta_brand::enabled() {
        return None;
    }
    let st = s.kernel.slots.try_get(&GUI_SETTINGS)?;
    let d = dir();
    let list = if st.loaded { st.plugins.clone() } else { load_plugins() };
    let count = list.len();

    let mut items = Vec::new();
    for pl in list {
        let spec_tog = pl.spec.clone();
        let spec_edit = pl.spec.clone();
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
                        .gap(10.0)
                        .center_y()
                        .child(row().size(30.0, 30.0).radius(7.0).fill(p.layer2).center().child(icon(&ic::OUTLINE_SLIDERS, 14.0).color(if pl.enabled { p.accent } else { p.muted })))
                        .child(
                            row()
                                .grow(1.0)
                                .min_w(0.0)
                                .gap(6.0)
                                .center_y()
                                .child(text(pl.spec.clone()).dir(Direction::Ltr).font(TextStyle::new(13.0, 560.0)).color(p.text).truncate())
                                .child(badge(p, if pl.enabled { loc("فعال", "On") } else { loc("غیرفعال", "Off") }, pl.enabled)),
                        ),
                )
                .child(
                    row()
                        .dir(d)
                        .gap(6.0)
                        .child(
                            icon_action_btn(
                                p,
                                format!("gui-plugin-tog-{}", pl.spec),
                                icon(&ic::CHECK, 12.0).color(if pl.enabled { p.accent } else { p.muted }),
                                if pl.enabled { loc("خاموش", "Off") } else { loc("روشن", "On") },
                                pl.enabled,
                                d,
                            )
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
                            }),
                        )
                        .child(
                            icon_action_btn(
                                p,
                                format!("gui-plugin-edit-{}", pl.spec),
                                icon(&ic::OUTLINE_SLIDERS, 12.0).color(p.muted),
                                loc("ویرایش", "Edit"),
                                false,
                                d,
                            )
                            .on_press(move |app: &mut App, tx: &mut Tx| {
                                ensure_loaded(app);
                                let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                                close_all_modals(st);
                                st.plugin_editing = Some(spec_edit.clone());
                                st.plugin_spec = TextEdit::new(&spec_edit);
                                st.plugin_status = None;
                                st.plugin_modal_open = true;
                                tx.instant();
                            }),
                        )
                        .child(
                            icon_action_btn(
                                p,
                                format!("gui-plugin-del-{}", pl.spec),
                                icon(&ic::XMARK_SMALL, 12.0).color(p.muted),
                                loc("حذف", "Delete"),
                                false,
                                d,
                            )
                            .on_press(move |app: &mut App, tx: &mut Tx| {
                                ensure_loaded(app);
                                let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                                st.plugins.retain(|x| x.spec != spec_del);
                                st.plugin_status = Some(match save_plugins(&st.plugins) {
                                    Ok(()) => loc("افزونه حذف شد.", "Plugin removed.").to_owned(),
                                    Err(e) => e,
                                });
                                tx.instant();
                            }),
                        ),
                ),
        );
    }

    let header = card(
        p,
        row()
            .dir(d)
            .w_full()
            .justify_between()
            .center_y()
            .gap(10.0)
            .child(
                row()
                    .dir(d)
                    .gap(8.0)
                    .center_y()
                    .child(icon(&ic::OUTLINE_SLIDERS, 16.0).color(p.accent))
                    .child(text(loc("افزونه‌های سفارشی", "Custom Plugins")).dir(d).font(TextStyle::new(14.0, 600.0)).color(p.text))
                    .child(badge(p, &format!("{count}"), count > 0)),
            )
            .child(
                icon_action_btn(
                    p,
                    "gui-plugin-open-add".into(),
                    icon(&ic::PLUS, 13.0).color(p.accent),
                    loc("افزودن افزونه", "Add plugin"),
                    true,
                    d,
                )
                .on_press(|app: &mut App, tx: &mut Tx| {
                    ensure_loaded(app);
                    let st = app.kernel.slots.get_mut(&GUI_SETTINGS);
                    close_all_modals(st);
                    st.plugin_editing = None;
                    st.plugin_spec = TextEdit::new("");
                    st.plugin_status = None;
                    st.plugin_modal_open = true;
                    tx.instant();
                }),
            ),
    );

    let is_empty = items.is_empty();
    Some(
        col()
            .key("settings-paasta-plugins-gui")
            .dir(d)
            .w_full()
            .min_w(0.0)
            .gap(10.0)
            .child(header)
            .children(st.plugin_status.as_ref().map(|msg| {
                text(msg.clone()).dir(d).w_full().wrap().font(TextStyle::new(12.0, 500.0)).color(p.accent)
            }))
            .children((!is_empty).then(|| card(p, col().w_full().gap(6.0).children(items))))
            .children(is_empty.then(|| {
                card(
                    p,
                    text(loc("هنوز افزونهٔ سفارشی اضافه نشده است. روی «افزودن افزونه» کلیک کنید.", "No custom plugins yet. Click Add plugin."))
                        .dir(d)
                        .font(TextStyle::new(12.5, 430.0))
                        .color(p.muted),
                )
            })),
    )
}
