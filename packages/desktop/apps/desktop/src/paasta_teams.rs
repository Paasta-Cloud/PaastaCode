//! Standalone PaastaCode Agent Teams workspace (List -> AI Team Builder -> Leader Chat).
//! Persists custom teams and leader chat histories locally in `PaastaCode/state/teams.json`.
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use base64::Engine as _;
use opencode_kernel::Slot;
use opencode_ui::palette::Pal;
use rune::{Align, Direction, El, TextEdit, TextStyle, Tx, col, el, icon, row, text};
use rune_theme_opencode::icons as ic;
use serde::{Deserialize, Serialize};

use crate::App;

pub(crate) static TEAMS_STATE: Slot<TeamsUi> = Slot::new();

#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct TeamMember {
    pub name: String,
    pub role: String,
    pub model_id: String,
    #[serde(default)]
    pub prompt: String,
}

#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct TeamMessage {
    pub sender: String, // "user" | "leader" | "system"
    pub text: String,
}

#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct Team {
    pub id: String,
    pub name: String,
    pub summary: String,
    #[serde(default)]
    pub icon_idx: u8,
    #[serde(default)]
    pub color_idx: u8,
    pub leader: TeamMember,
    #[serde(default)]
    pub members: Vec<TeamMember>,
    #[serde(default)]
    pub session_id: Option<String>,
    #[serde(default)]
    pub messages: Vec<TeamMessage>,
}

#[derive(Clone, Copy, PartialEq, Eq, Default)]
pub(crate) enum Screen {
    #[default]
    List,
    Builder,
    Workspace,
}

pub(crate) struct TeamsUi {
    pub loaded: bool,
    pub screen: Screen,
    pub teams: Vec<Team>,
    pub selected_id: Option<String>,
    pub settings_open: bool,
    pub builder_input: TextEdit,
    pub builder_model: String,
    pub builder_effort: String,
    pub model_modal_open: bool,
    pub model_modal_search: TextEdit,
    pub model_modal_target: u8, // 0 = builder, 1 = leader
    pub builder_busy: bool,
    pub builder_error: Option<String>,
    pub builder_preview: Option<Team>,
    pub chat_input: TextEdit,
    pub chat_busy: bool,
    pub chat_error: Option<String>,
    pub rename_input: TextEdit,
    pub models: Vec<String>,
    pub version: u64,
}

impl Default for TeamsUi {
    fn default() -> Self {
        Self {
            loaded: false,
            screen: Screen::List,
            teams: Vec::new(),
            selected_id: None,
            settings_open: false,
            builder_input: TextEdit::new(""),
            builder_model: "qwen/qwen4-35b-a3b".to_owned(),
            builder_effort: "medium".to_owned(),
            model_modal_open: false,
            model_modal_search: TextEdit::new(""),
            model_modal_target: 0,
            builder_busy: false,
            builder_error: None,
            builder_preview: None,
            chat_input: TextEdit::new(""),
            chat_busy: false,
            chat_error: None,
            rename_input: TextEdit::new(""),
            models: vec![
                "qwen/qwen4-35b-a3b".to_owned(),
                "deepseek/deepseek-v4.1-flash-1214".to_owned(),
                "google/gemini-3.1-flash-lite".to_owned(),
                "google/gemini-4-carbon".to_owned(),
                "moonshotai/kimi-k3".to_owned(),
            ],
            version: 0,
        }
    }
}

enum BgEvent {
    Models(Vec<String>),
    Built(Result<Team, String>),
    Reply { team_id: String, session_id: Option<String>, result: Result<String, String> },
}

static BG_QUEUE: OnceLock<Mutex<Vec<BgEvent>>> = OnceLock::new();
static MODELS_FETCHED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn queue() -> &'static Mutex<Vec<BgEvent>> {
    BG_QUEUE.get_or_init(|| Mutex::new(Vec::new()))
}

fn push_event(ev: BgEvent) {
    if let Ok(mut g) = queue().lock() {
        g.push(ev);
    }
}

fn storage_path() -> Option<PathBuf> {
    if let Some(home) = std::env::var_os("PAASTACODE_HOME") {
        return Some(PathBuf::from(home).join("teams.json"));
    }
    if cfg!(windows) {
        std::env::var_os("PAASTA_CLI_LOCALAPPDATA")
            .or_else(|| std::env::var_os("LOCALAPPDATA"))
            .map(|p| PathBuf::from(p).join("PaastaCode").join("state").join("teams.json"))
    } else if cfg!(target_os = "macos") {
        std::env::var_os("HOME").map(|p| {
            PathBuf::from(p)
                .join("Library")
                .join("Application Support")
                .join("PaastaCode")
                .join("state")
                .join("teams.json")
        })
    } else {
        std::env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local").join("share")))
            .map(|p| p.join("PaastaCode").join("state").join("teams.json"))
    }
}

fn load_teams() -> Vec<Team> {
    let Some(path) = storage_path() else { return Vec::new() };
    let Ok(raw) = std::fs::read_to_string(path) else { return Vec::new() };
    serde_json::from_str::<Vec<Team>>(&raw).unwrap_or_default()
}

fn save_teams(teams: &[Team]) {
    let Some(path) = storage_path() else { return };
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let Ok(json) = serde_json::to_string_pretty(teams) else { return };
    let tmp = path.with_extension("json.tmp");
    if std::fs::write(&tmp, json).is_ok() {
        let _ = std::fs::rename(&tmp, &path);
    }
}

pub(crate) fn server_endpoint() -> Option<(String, String)> {
    if let Some(s) = crate::servers::sidecar::current() {
        let base = s.base.trim_end_matches('/').to_owned();
        let auth = s.auth_header().unwrap_or("").to_owned();
        if !base.is_empty() {
            return Some((base, auth));
        }
    }
    let args: Vec<String> = std::env::args().collect();
    let idx = args.iter().position(|a| a == "--server")?;
    let url = args.get(idx + 1)?.trim_end_matches('/').to_owned();
    let pass = std::env::var("OPENCODE_SERVER_PASSWORD").unwrap_or_default();
    let auth = format!(
        "Basic {}",
        base64::engine::general_purpose::STANDARD.encode(format!("opencode:{pass}"))
    );
    Some((url, auth))
}

fn http_agent(secs: u64) -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(secs)))
        .build()
        .into()
}

fn fetch_models_bg() {
    if MODELS_FETCHED.swap(true, std::sync::atomic::Ordering::AcqRel) {
        return;
    }
    let Some((base, auth)) = server_endpoint() else { return };
    std::thread::spawn(move || {
        let agent = http_agent(10);
        let Ok(mut resp) = agent.get(&format!("{base}/api/model"))
            .header("Authorization", &auth)
            .call()
        else {
            return;
        };
        let Ok(raw) = resp.body_mut().read_to_string() else { return };
        let Ok(json) = serde_json::from_str::<serde_json::Value>(&raw) else { return };
        let mut ids: Vec<String> = json["data"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|m| m["id"].as_str())
            .filter(|id| !id.ends_with(":image") && !id.ends_with(":video"))
            .map(ToOwned::to_owned)
            .collect();
        ids.sort();
        ids.dedup();
        if !ids.is_empty() {
            push_event(BgEvent::Models(ids));
        }
    });
}

fn call_engine_prompt(
    existing_session: Option<String>,
    model_id: &str,
    prompt_text: &str,
) -> Result<(String, String), String> {
    let (base, auth) = server_endpoint().ok_or_else(|| "سرویس هوش مصنوعی پاستاکد در دسترس نیست.".to_owned())?;
    let sid = match existing_session {
        Some(s) if !s.is_empty() => s,
        _ => {
            let cwd = std::env::current_dir()
                .ok()
                .map(|p| p.to_string_lossy().into_owned())
                .unwrap_or_else(|| ".".to_owned());
            let body = serde_json::json!({
                "location": { "directory": cwd },
                "model": { "providerID": "paasta", "id": model_id },
            });
            let agent = http_agent(15);
            let mut resp = agent.post(&format!("{base}/api/session"))
                .header("Authorization", &auth)
                .header("Content-Type", "application/json")
                .send(serde_json::to_vec(&body).map_err(|e| e.to_string())?)
                .map_err(|e| format!("خطا در ساخت جلسه: {e}"))?;
            let raw = resp.body_mut().read_to_string().map_err(|e| e.to_string())?;
            let val = serde_json::from_str::<serde_json::Value>(&raw).map_err(|e| e.to_string())?;
            val["data"]["id"]
                .as_str()
                .or_else(|| val["id"].as_str())
                .ok_or_else(|| "شناسهٔ جلسه دریافت نشد.".to_owned())?
                .to_owned()
        }
    };

    let sent_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    let req_body = serde_json::json!({ "text": prompt_text });
    let agent = http_agent(20);
    agent.post(&format!("{base}/api/session/{sid}/prompt"))
        .header("Authorization", &auth)
        .header("Content-Type", "application/json")
        .send(serde_json::to_vec(&req_body).map_err(|e| e.to_string())?)
        .map_err(|e| format!("خطا در ارسال پیام: {e}"))?;

    let deadline = Instant::now() + Duration::from_secs(90);
    let poll_agent = http_agent(10);
    while Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(1200));
        let Ok(mut resp) = poll_agent.get(&format!("{base}/api/session/{sid}/message?limit=12&order=desc"))
            .header("Authorization", &auth)
            .call()
        else {
            continue;
        };
        let Ok(raw) = resp.body_mut().read_to_string() else { continue };
        let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else { continue };
        let Some(rows) = val["data"].as_array() else { continue };
        if let Some(asst) = rows.iter().find(|m| {
            m["type"].as_str() == Some("assistant")
                && m["time"]["created"].as_i64().unwrap_or(0) >= sent_ms - 2_000
        }) {
            if let Some(err) = asst.get("error").filter(|v| !v.is_null()) {
                let msg = err["message"].as_str().unwrap_or("خطای مدل");
                return Err(msg.to_owned());
            }
            let done = asst["time"]["completed"].as_i64().is_some();
            if done {
                let out: String = asst["content"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter(|p| p["type"].as_str() == Some("text"))
                    .filter_map(|p| p["text"].as_str())
                    .collect::<Vec<_>>()
                    .join("\n");
                if !out.trim().is_empty() {
                    return Ok((sid, out.trim().to_owned()));
                }
            }
        }
    }
    Err("پاسخ مدل در زمان مقرر نرسید؛ دوباره تلاش کنید.".to_owned())
}

fn extract_json_object(raw: &str) -> Option<serde_json::Value> {
    let trimmed = raw.trim();
    if let Ok(v) = serde_json::from_str::<serde_json::Value>(trimmed) {
        return Some(v);
    }
    let start = trimmed.find('{')?;
    let end = trimmed.rfind('}')?;
    serde_json::from_str::<serde_json::Value>(&trimmed[start..=end]).ok()
}

fn make_team_id() -> String {
    let ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    format!("team-{ms}")
}

pub(crate) static MODEL_PICK_TARGET: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(0);

pub(crate) fn intercept_model_pick(app: &mut App, key: &str, tx: &mut Tx) -> bool {
    let target = MODEL_PICK_TARGET.swap(0, std::sync::atomic::Ordering::Relaxed);
    if target == 0 {
        return false;
    }
    let resolved = app
        .composer_ext
        .pickers
        .catalog
        .models
        .find_key(key)
        .map(|m| m.id().to_owned())
        .unwrap_or_else(|| {
            key.split_once(':')
                .map(|(_, id)| id.to_owned())
                .or_else(|| key.strip_prefix("paasta/").map(ToOwned::to_owned))
                .unwrap_or_else(|| key.to_owned())
        });
    let model_id = resolved
        .strip_suffix(":image")
        .or_else(|| resolved.strip_suffix(":video"))
        .unwrap_or(&resolved)
        .to_owned();
    let st = app.kernel.slots.get_mut(&TEAMS_STATE);
    if target == 1 {
        st.builder_model = model_id;
    } else if target == 2 {
        if let Some(sel) = st.selected_id.clone() {
            if let Some(t) = st.teams.iter_mut().find(|x| x.id == sel) {
                t.leader.model_id = model_id;
            }
            save_teams(&st.teams);
        }
    } else if target >= 10 {
        let idx = (target - 10) as usize;
        if let Some(sel) = st.selected_id.clone() {
            if let Some(t) = st.teams.iter_mut().find(|x| x.id == sel) {
                if let Some(mem) = t.members.get_mut(idx) {
                    mem.model_id = model_id;
                }
            }
            save_teams(&st.teams);
        }
    }
    st.version = st.version.wrapping_add(1);
    tx.instant();
    true
}

fn build_team_from_ai(request: String, model_id: String, effort: String) -> Result<Team, String> {
    let effort_note = match effort.as_str() {
        "low" => "ساختار ساده، سریع و کم‌تعداد پیشنهاد بده.",
        "high" => "ساختار تخصصی، دقیق و کامل با شرح وظایف عمیق برای هر عضو طراحی کن.",
        _ => "ساختار متعادل و کاربردی طراحی کن.",
    };
    let prompt = format!(
        "کاربر می‌خواهد یک تیم ایجنتی هوش مصنوعی بسازد. {effort_note}\nدرخواست کاربر:\n\"{request}\"\n\n\
        فقط یک JSON معتبر (بدون متن اضافه) برگردان با ساختار:\n\
        {{\"name\":\"نام کوتاه تیم\",\"summary\":\"توضیح یک خطی\",\"icon_idx\":0,\"color_idx\":0,\
        \"leader\":{{\"name\":\"نام رهبر\",\"role\":\"تیم لیدر\",\"prompt\":\"دستور رهبری\"}},\
        \"members\":[{{\"name\":\"نام\",\"role\":\"نقش\",\"prompt\":\"تخصص\"}}]}}\n\
        icon_idx عددی بین 0 تا 5 و color_idx بین 0 تا 3 باشد. تعداد اعضا مطابق درخواست کاربر باشد."
    );
    let (_sid, reply) = call_engine_prompt(None, &model_id, &prompt)?;
    let v = extract_json_object(&reply)
        .ok_or_else(|| "خروجی مدل JSON معتبر نبود؛ توضیح دقیق‌تری بنویسید و دوباره امتحان کنید.".to_owned())?;
    let name = v["name"].as_str().unwrap_or("تیم جدید").trim().to_owned();
    let summary = v["summary"].as_str().unwrap_or("تیم ایجنتی سفارشی").trim().to_owned();
    let icon_idx = v["icon_idx"].as_u64().unwrap_or(0) as u8 % 6;
    let color_idx = v["color_idx"].as_u64().unwrap_or(0) as u8 % 4;
    let leader = TeamMember {
        name: v["leader"]["name"].as_str().unwrap_or("رهبر تیم").trim().to_owned(),
        role: v["leader"]["role"].as_str().unwrap_or("تیم لیدر").trim().to_owned(),
        model_id: model_id.clone(),
        prompt: v["leader"]["prompt"].as_str().unwrap_or("هماهنگی کل تیم و گزارش نهایی به کاربر").trim().to_owned(),
    };
    let members: Vec<TeamMember> = v["members"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|m| TeamMember {
            name: m["name"].as_str().unwrap_or("عضو").trim().to_owned(),
            role: m["role"].as_str().unwrap_or("متخصص").trim().to_owned(),
            model_id: model_id.clone(),
            prompt: m["prompt"].as_str().unwrap_or("").trim().to_owned(),
        })
        .collect();
    Ok(Team {
        id: make_team_id(),
        name,
        summary,
        icon_idx,
        color_idx,
        leader,
        members,
        session_id: None,
        messages: vec![TeamMessage {
            sender: "system".to_owned(),
            text: "تیم ساخته شد! تمام گفت‌وگوها اینجا فقط با «تیم لیدر» انجام می‌شود تا کار را بین اعضا هماهنگ کند.".to_owned(),
        }],
    })
}

pub(crate) fn poll(s: &mut App, tx: &mut Tx) -> bool {
    let mut changed = false;
    if !s.kernel.slots.get(&TEAMS_STATE).loaded {
        let loaded = load_teams();
        let st = s.kernel.slots.get_mut(&TEAMS_STATE);
        st.loaded = true;
        st.teams = loaded;
        st.version = st.version.wrapping_add(1);
        fetch_models_bg();
        changed = true;
    }
    let drained: Vec<BgEvent> = queue().lock().map(|mut g| std::mem::take(&mut *g)).unwrap_or_default();
    if drained.is_empty() {
        return changed;
    }
    let st = s.kernel.slots.get_mut(&TEAMS_STATE);
    for ev in drained {
        changed = true;
        st.version = st.version.wrapping_add(1);
        match ev {
            BgEvent::Models(list) => {
                if !list.contains(&st.builder_model) {
                    if let Some(first) = list.first() {
                        st.builder_model = first.clone();
                    }
                }
                st.models = list;
            }
            BgEvent::Built(res) => {
                st.builder_busy = false;
                match res {
                    Ok(team) => {
                        st.builder_preview = Some(team);
                        st.builder_error = None;
                    }
                    Err(e) => st.builder_error = Some(e),
                }
            }
            BgEvent::Reply { team_id, session_id, result } => {
                st.chat_busy = false;
                if let Some(t) = st.teams.iter_mut().find(|t| t.id == team_id) {
                    if session_id.is_some() {
                        t.session_id = session_id;
                    }
                    match result {
                        Ok(reply) => {
                            t.messages.push(TeamMessage { sender: "leader".to_owned(), text: reply });
                            st.chat_error = None;
                        }
                        Err(e) => st.chat_error = Some(e),
                    }
                }
                save_teams(&st.teams);
            }
        }
    }
    if changed {
        tx.instant();
    }
    changed
}

fn team_icon(idx: u8) -> &'static rune::Icon {
    match idx % 6 {
        1 => &ic::SERVER,
        2 => &ic::OUTLINE_GLOBE,
        3 => &ic::OUTLINE_CONSOLE,
        4 => &ic::OUTLINE_SLIDERS,
        5 => &ic::TERMINAL,
        _ => &ic::OUTLINE_BRAIN,
    }
}

#[allow(dead_code)]
fn team_tint(p: &Pal, idx: u8) -> rune::Color {
    match idx % 4 {
        1 => p.warning,
        2 => p.muted,
        3 => p.text,
        _ => p.accent,
    }
}

fn short_model(id: &str) -> String {
    id.rsplit('/').next().unwrap_or(id).to_owned()
}

fn next_model(models: &[String], current: &str) -> String {
    if models.is_empty() {
        return current.to_owned();
    }
    let idx = models.iter().position(|m| m == current).map(|i| (i + 1) % models.len()).unwrap_or(0);
    models[idx].clone()
}

fn submit_builder(s: &mut App, tx: &mut Tx) {
    let st = s.kernel.slots.get_mut(&TEAMS_STATE);
    if st.builder_busy { return; }
    let req = st.builder_input.text.trim().to_owned();
    if req.is_empty() { return; }
    let model = st.builder_model.clone();
    let effort = st.builder_effort.clone();
    st.builder_busy = true;
    st.builder_error = None;
    st.builder_preview = None;
    st.version = st.version.wrapping_add(1);
    tx.instant();
    std::thread::spawn(move || {
        push_event(BgEvent::Built(build_team_from_ai(req, model, effort)));
    });
}

fn confirm_built_team(s: &mut App, tx: &mut Tx) {
    let st = s.kernel.slots.get_mut(&TEAMS_STATE);
    let Some(team) = st.builder_preview.take() else { return };
    let id = team.id.clone();
    st.rename_input = TextEdit::new(&team.name);
    st.teams.insert(0, team);
    save_teams(&st.teams);
    st.selected_id = Some(id);
    st.screen = Screen::Workspace;
    st.settings_open = false;
    st.builder_input = TextEdit::new("");
    st.builder_error = None;
    st.version = st.version.wrapping_add(1);
    tx.instant();
}

fn submit_leader_chat(s: &mut App, tx: &mut Tx) {
    let st = s.kernel.slots.get_mut(&TEAMS_STATE);
    if st.chat_busy { return; }
    let msg = st.chat_input.text.trim().to_owned();
    if msg.is_empty() { return; }
    let Some(sel_id) = st.selected_id.clone() else { return };
    let Some(team) = st.teams.iter_mut().find(|t| t.id == sel_id) else { return };
    let model_id = team.leader.model_id.clone();
    let existing_sid = team.session_id.clone();
    let roster = team
        .members
        .iter()
        .map(|m| format!("- {} ({}): {}", m.name, m.role, m.prompt))
        .collect::<Vec<_>>()
        .join("\n");
    let full_prompt = if existing_sid.is_none() {
        format!(
            "تو «{}» ({}) در تیم «{}» هستی. دستور رهبری: {}\nاعضای تیم تو:\n{}\n\n\
            کاربر فقط با تو چت می‌کند. در صورت نیاز نقش اعضا را در پاسخ هماهنگ کن و نتیجهٔ یکپارچه و دقیق تحویل بده.\n\nپیام کاربر:\n{}",
            team.leader.name, team.leader.role, team.name, team.leader.prompt, roster, msg
        )
    } else {
        msg.clone()
    };
    team.messages.push(TeamMessage { sender: "user".to_owned(), text: msg });
    save_teams(&st.teams);
    st.chat_input = TextEdit::new("");
    st.chat_busy = true;
    st.chat_error = None;
    st.version = st.version.wrapping_add(1);
    tx.instant();
    std::thread::spawn(move || {
        let res = call_engine_prompt(existing_sid, &model_id, &full_prompt);
        match res {
            Ok((sid, text)) => push_event(BgEvent::Reply { team_id: sel_id, session_id: Some(sid), result: Ok(text) }),
            Err(e) => push_event(BgEvent::Reply { team_id: sel_id, session_id: None, result: Err(e) }),
        }
    });
}

pub(crate) fn view(s: &App, p: &Pal, size: [f32; 2]) -> El {
    let st = s.kernel.slots.try_get(&TEAMS_STATE);
    let fa = opencode_i18n::locale().id() == "fa";
    let d = if fa { Direction::Rtl } else { Direction::Ltr };
    let local = |farsi: &'static str, eng: &'static str| if fa { farsi } else { eng };
    let Some(st) = st else {
        return col().w_full().h_full().fill(p.bg_base);
    };
    let avatar = |idx: u8, _cidx: u8, sz: f32| {
        row().size(sz, sz).radius(8.0).fill(p.layer2).border(1.0, p.border_muted).center()
            .child(icon(team_icon(idx), sz * 0.46).color(p.icon_muted))
    };

    match st.screen {
        Screen::List => {
            let header = row().dir(d).w_full().justify_between().center_y().gap(12.0)
                .child(col().gap(2.0)
                    .child(text(local("تیم‌های من", "My Teams")).dir(d).role("heading").level(1).font(TextStyle::new(22.0, 650.0)).color(p.text))
                    .child(text(local("هر تیم را با یک پیام بسازید و فقط با «تیم لیدر» چت کنید.", "Build custom AI teams with one prompt and chat directly with the Team Leader.")).dir(d).font(TextStyle::new(13.0, 420.0)).color(p.muted)))
                .child(opencode_ui::widgets::button(local("+ ساخت تیم جدید", "+ New team"), rune_kit::ButtonVariant::Neutral)
                    .on_press(|app: &mut App, tx: &mut Tx| {
                        let st = app.kernel.slots.get_mut(&TEAMS_STATE);
                        st.screen = Screen::Builder;
                        st.builder_preview = None;
                        st.builder_error = None;
                        st.version = st.version.wrapping_add(1);
                        fetch_models_bg();
                        tx.instant();
                    })
                    .build(&crate::palette::kit(p)).key("teams-new-btn"));

            let cards: Vec<El> = st.teams.iter().map(|t| {
                let open_id = t.id.clone();
                let open_name = t.name.clone();
                let del_id = t.id.clone();
                let count = t.members.len() + 1;
                col().key(format!("tcard-{}", t.id)).w_full().max_w(360.0).min_w(240.0).grow(1.0).padding(14.0).gap(10.0).radius(10.0)
                    .fill(p.standard.surface).border(1.0, p.border_muted)
                    .child(row().dir(d).w_full().justify_between().center_y().gap(10.0)
                        .child(row().dir(d).gap(10.0).center_y().grow(1.0).min_w(0.0)
                            .child(avatar(t.icon_idx, t.color_idx, 34.0))
                            .child(col().gap(2.0).grow(1.0).min_w(0.0)
                                .child(text(t.name.clone()).dir(d).font(TextStyle::new(13.5, 600.0)).color(p.text).truncate())
                                .child(text(format!("{} {} · {} {}", count, local("عضو", "members"), local("رهبر:", "Leader:"), t.leader.name))
                                    .dir(d).font(TextStyle::new(11.5, 430.0)).color(p.muted).truncate())))
                        .child(row().px(7.0).py(2.0).radius(6.0).fill(p.layer2).border(1.0, p.border_muted)
                            .child(text(short_model(&t.leader.model_id)).dir(Direction::Ltr).font(TextStyle::new(10.5, 500.0)).color(p.muted))))
                    .child(text(t.summary.clone()).dir(d).align(Align::Start).w_full().wrap().font(TextStyle::new(12.5, 430.0)).color(p.muted))
                    .child(row().dir(d).w_full().justify_between().gap(8.0)
                        .child(opencode_ui::widgets::button(local("باز کردن تیم", "Open team"), rune_kit::ButtonVariant::Neutral)
                            .on_press(move |app: &mut App, tx: &mut Tx| {
                                let st = app.kernel.slots.get_mut(&TEAMS_STATE);
                                st.selected_id = Some(open_id.clone());
                                st.rename_input = TextEdit::new(&open_name);
                                st.screen = Screen::Workspace;
                                st.settings_open = false;
                                st.chat_error = None;
                                st.version = st.version.wrapping_add(1);
                                tx.instant();
                            })
                            .build(&crate::palette::kit(p)).key(format!("topen-{}", t.id)))
                        .child(row().key(format!("tdel-{}", t.id)).role("button").label(local("حذف", "Delete")).h(28.0).px(10.0).radius(6.0)
                            .hover(p.hover).center()
                            .on_press(move |app: &mut App, tx: &mut Tx| {
                                let st = app.kernel.slots.get_mut(&TEAMS_STATE);
                                st.teams.retain(|x| x.id != del_id);
                                save_teams(&st.teams);
                                st.version = st.version.wrapping_add(1);
                                tx.instant();
                            })
                            .child(icon(&ic::CLOSE, 13.0).color(p.muted))))
            }).collect();

            let empty = st.teams.is_empty().then(|| {
                col().w_full().max_w(460.0).py(40.0).px(24.0).gap(10.0).radius(10.0).items_center()
                    .fill(p.standard.surface).border(1.0, p.border_muted)
                    .child(avatar(0, 0, 44.0))
                    .child(text(local("هنوز تیمی نساخته‌اید", "No teams yet")).dir(d).font(TextStyle::new(15.0, 600.0)).color(p.text))
                    .child(text(local("با یک پیام تیم دلخواهتان را طراحی کنید و مستقیماً با «تیم لیدر» چت کنید.", "Describe the team you want and chat directly with the Team Leader.")).dir(d).align(Align::Center).wrap().font(TextStyle::new(12.5, 430.0)).color(p.muted))
                    .child(opencode_ui::widgets::button(local("+ ساخت اولین تیم", "+ Create first team"), rune_kit::ButtonVariant::Neutral)
                        .on_press(|app: &mut App, tx: &mut Tx| {
                            let st = app.kernel.slots.get_mut(&TEAMS_STATE);
                            st.screen = Screen::Builder;
                            st.version = st.version.wrapping_add(1);
                            fetch_models_bg();
                            tx.instant();
                        })
                        .build(&crate::palette::kit(p)).key("teams-empty-new"))
            });

            col().key("teams-list-screen").role("main").dir(d).w_full().h_full().min_h(0.0).fill(p.bg_base)
                .scroll(rune::ScrollSpec { stick_bottom: false })
                .py(28.0).px(if size[0] < 640.0 { 16.0 } else { 36.0 }).gap(20.0)
                .child(header)
                .children(empty)
                .child(row().dir(d).w_full().gap(12.0).wrap().children(cards))
        }
        Screen::Builder => {
            let back = opencode_ui::widgets::button(local("← بازگشت به لیست", "← Back to teams"), rune_kit::ButtonVariant::Neutral)
                .on_press(|app: &mut App, tx: &mut Tx| {
                    let st = app.kernel.slots.get_mut(&TEAMS_STATE);
                    st.screen = Screen::List;
                    st.version = st.version.wrapping_add(1);
                    tx.instant();
                })
                .build(&crate::palette::kit(p)).key("tb-back");
            let model_btn = opencode_ui::widgets::button(
                format!("{}: {}", local("مدل", "Model"), short_model(&st.builder_model)),
                rune_kit::ButtonVariant::Neutral,
            )
            .on_press(|app: &mut App, tx: &mut Tx| {
                use crate::pickers::PickerHost as _;
                MODEL_PICK_TARGET.store(1, std::sync::atomic::Ordering::Relaxed);
                app.open_picker_with(
                    crate::pickers::Kind::Model,
                    crate::pickers::menu::Gesture::Pointer,
                    tx,
                );
            })
            .build(&crate::palette::kit(p)).key("tb-model");
            let eff_label = match st.builder_effort.as_str() {
                "low" => local("تفکر: کم", "Effort: Low"),
                "high" => local("تفکر: زیاد", "Effort: High"),
                "default" => local("تفکر: پیش‌فرض", "Effort: Default"),
                _ => local("تفکر: متوسط", "Effort: Medium"),
            };
            let effort_btn = opencode_ui::widgets::button(eff_label, rune_kit::ButtonVariant::Neutral)
                .on_press(|app: &mut App, tx: &mut Tx| {
                    let st = app.kernel.slots.get_mut(&TEAMS_STATE);
                    st.builder_effort = match st.builder_effort.as_str() {
                        "low" => "medium",
                        "medium" => "high",
                        "high" => "default",
                        _ => "low",
                    }.to_owned();
                    st.version = st.version.wrapping_add(1);
                    tx.instant();
                })
                .build(&crate::palette::kit(p)).key("tb-effort");

            let field = rune::text_input(&st.builder_input, TextStyle::new(14.0, 440.0))
                .placeholder(local("مثلاً: یه تیم ۵ نفره برای پروژهٔ دیکد بساز با رهبر و متخصص UI/Backend/QA...", "e.g. Build a 5-agent team for my Dicode project with leader, UI, Backend, and QA..."), p.faint)
                .color(p.text)
                .on_edit(|app: &mut App| &mut app.kernel.slots.get_mut(&TEAMS_STATE).builder_input)
                .on_submit(submit_builder);

            let preview = st.builder_preview.as_ref().map(|t| {
                col().key("tb-preview").w_full().max_w(680.0).padding(16.0).gap(10.0).radius(10.0)
                    .fill(p.standard.surface).border(1.0, p.border_muted)
                    .child(row().dir(d).w_full().justify_between().center_y()
                        .child(row().dir(d).gap(10.0).center_y()
                            .child(avatar(t.icon_idx, t.color_idx, 34.0))
                            .child(col().gap(2.0)
                                .child(text(t.name.clone()).dir(d).font(TextStyle::new(14.5, 600.0)).color(p.text))
                                .child(text(t.summary.clone()).dir(d).font(TextStyle::new(12.0, 430.0)).color(p.muted))))
                        .child(opencode_ui::widgets::button(local("تأیید و ساخت تیم", "Confirm & create team"), rune_kit::ButtonVariant::Neutral)
                            .on_press(confirm_built_team)
                            .build(&crate::palette::kit(p)).key("tb-confirm")))
                    .child(el().w_full().h(1.0).fill(p.border_muted))
                    .child(row().dir(d).gap(8.0).center_y()
                        .child(row().px(7.0).py(2.0).radius(5.0).fill(p.layer2).border(1.0, p.border_muted)
                            .child(text(local("تیم لیدر", "Leader")).dir(d).font(TextStyle::new(10.5, 560.0)).color(p.text)))
                        .child(text(format!("{} — {}", t.leader.name, t.leader.role)).dir(d).font(TextStyle::new(12.5, 580.0)).color(p.text)))
                    .children(t.members.iter().map(|m| {
                        row().dir(d).w_full().px(10.0).py(6.0).radius(6.0).fill(p.bg_base).border(1.0, p.border_muted).gap(8.0).center_y()
                            .child(icon(&ic::OUTLINE_SLIDERS, 12.0).color(p.muted))
                            .child(text(format!("{} — {}", m.name, m.role)).dir(d).font(TextStyle::new(12.0, 480.0)).color(p.text))
                    }))
            });

            col().key("teams-builder-screen").role("main").dir(d).w_full().h_full().min_h(0.0).fill(p.bg_base)
                .scroll(rune::ScrollSpec { stick_bottom: false })
                .py(28.0).px(24.0).gap(18.0).items_center()
                .child(row().dir(d).w_full().max_w(680.0).justify_between().center_y().child(back)
                    .child(row().dir(d).gap(6.0).center_y().child(effort_btn).child(model_btn)))
                .child(col().w_full().max_w(680.0).gap(6.0).items_center().pt(20.0)
                    .child(avatar(0, 0, 52.0))
                    .child(text(local("چه تیمی برایتان بسازم؟", "What team should I build?")).dir(d).font(TextStyle::new(22.0, 650.0)).color(p.text))
                    .child(text(local("تعداد اعضا، پروژه و نقش‌ها را بنویسید؛ مدل انتخاب‌شده ساختار تیم و رهبر را می‌سازد.", "Describe the project, team size, and roles; the selected model generates the blueprint.")).dir(d).align(Align::Center).wrap().font(TextStyle::new(13.0, 430.0)).color(p.muted)))
                .child(row().dir(d).w_full().max_w(680.0).px(14.0).py(10.0).gap(10.0).radius(14.0)
                    .fill(p.standard.surface).border(1.0, p.hover).center_y()
                    .child(col().grow(1.0).min_w(0.0).child(field))
                    .child(opencode_ui::widgets::button(
                        if st.builder_busy { local("در حال ساخت...", "Building...") } else { local("ساخت تیم", "Build") },
                        rune_kit::ButtonVariant::Neutral,
                    )
                    .disabled(st.builder_busy)
                    .on_press(submit_builder)
                    .build(&crate::palette::kit(p)).key("tb-submit")))
                .children(st.builder_error.as_ref().map(|e| text(e.clone()).dir(d).color(p.warning).wrap()))
                .children(preview)
        }
        Screen::Workspace => {
            let Some(team) = st.selected_id.as_ref().and_then(|id| st.teams.iter().find(|t| &t.id == id)) else {
                return col().w_full().h_full().fill(p.bg_base).center()
                    .child(opencode_ui::widgets::button(local("← بازگشت به تیم‌ها", "← Back to teams"), rune_kit::ButtonVariant::Neutral)
                        .on_press(|app: &mut App, tx: &mut Tx| {
                            app.kernel.slots.get_mut(&TEAMS_STATE).screen = Screen::List;
                            tx.instant();
                        })
                        .build(&crate::palette::kit(p)).key("tw-empty-back"));
            };
            let tid = team.id.clone();
            let tid_av = tid.clone();
            let tid_ic = tid.clone();
            let tid_lm = tid.clone();
            let members_pane = col().key("tw-members").w(250.0).h_full().py(16.0).px(12.0).gap(8.0).fill(p.bg_base)
                .scroll(rune::ScrollSpec { stick_bottom: false })
                .child(opencode_ui::widgets::button(local("← همهٔ تیم‌ها", "← All teams"), rune_kit::ButtonVariant::Neutral)
                    .on_press(|app: &mut App, tx: &mut Tx| {
                        let st = app.kernel.slots.get_mut(&TEAMS_STATE);
                        st.screen = Screen::List;
                        st.settings_open = false;
                        st.version = st.version.wrapping_add(1);
                        tx.instant();
                    })
                    .build(&crate::palette::kit(p)).key("tw-back"))
                .child(el().w_full().h(1.0).fill(p.hover))
                .child(text(local("تیم لیدر (چت مستقیم)", "Team Leader (Direct Chat)")).dir(d).font(TextStyle::new(11.0, 600.0)).color(p.accent))
                .child(row().dir(d).w_full().px(10.0).py(9.0).gap(9.0).radius(10.0).fill(team_tint(p, team.color_idx).alpha(0.14)).border(1.0, team_tint(p, team.color_idx)).center_y()
                    .child(avatar(team.icon_idx, team.color_idx, 32.0))
                    .child(col().grow(1.0).min_w(0.0).gap(2.0)
                        .child(text(team.leader.name.clone()).dir(d).font(TextStyle::new(13.0, 640.0)).color(p.text).truncate())
                        .child(text(short_model(&team.leader.model_id)).dir(Direction::Ltr).font(TextStyle::new(10.5, 500.0)).color(p.accent).truncate())))
                .child(text(format!("{} ({})", local("سایر اعضای تیم", "Members"), team.members.len())).dir(d).font(TextStyle::new(11.0, 560.0)).color(p.faint).pt(6.0))
                .children(team.members.iter().enumerate().map(|(i, m)| {
                    row().key(format!("tw-mem-{i}")).role("button").w_full().px(9.0).py(7.0).gap(8.0).radius(8.0).fill(p.standard.surface).border(1.0, p.hover).hover(p.pressed).center_y()
                        .on_press(move |app: &mut App, tx: &mut Tx| {
                            use crate::pickers::PickerHost as _;
                            MODEL_PICK_TARGET.store(10u8.saturating_add(i as u8), std::sync::atomic::Ordering::Relaxed);
                            app.open_picker_with(
                                crate::pickers::Kind::Model,
                                crate::pickers::menu::Gesture::Pointer,
                                tx,
                            );
                        })
                        .child(avatar((i as u8 + 1) % 6, (i as u8 + 1) % 4, 26.0))
                        .child(col().grow(1.0).min_w(0.0).gap(1.0)
                            .child(text(format!("{} · {}", m.name, m.role)).dir(d).font(TextStyle::new(12.0, 520.0)).color(p.text).truncate())
                            .child(text(short_model(&m.model_id)).dir(Direction::Ltr).font(TextStyle::new(10.0, 440.0)).color(p.faint).truncate()))
                }));

            let settings_panel = st.settings_open.then(|| {
                col().key("tw-settings").w_full().px(20.0).py(12.0).gap(10.0).fill(p.standard.surface).border(1.0, p.accent.alpha(0.4))
                    .child(row().dir(d).w_full().gap(8.0).center_y().wrap()
                        .child(opencode_ui::widgets::button(local("تغییر آیکون", "Cycle icon"), rune_kit::ButtonVariant::Neutral)
                            .on_press(move |app: &mut App, tx: &mut Tx| {
                                let st = app.kernel.slots.get_mut(&TEAMS_STATE);
                                if let Some(t) = st.teams.iter_mut().find(|x| x.id == tid_ic) { t.icon_idx = (t.icon_idx + 1) % 6; }
                                save_teams(&st.teams);
                                st.version = st.version.wrapping_add(1);
                                tx.instant();
                            })
                            .build(&crate::palette::kit(p)).key("tw-cycle-icon"))
                        .child(opencode_ui::widgets::button(local("تغییر رنگ", "Cycle color"), rune_kit::ButtonVariant::Neutral)
                            .on_press(move |app: &mut App, tx: &mut Tx| {
                                let st = app.kernel.slots.get_mut(&TEAMS_STATE);
                                if let Some(t) = st.teams.iter_mut().find(|x| x.id == tid_av) { t.color_idx = (t.color_idx + 1) % 4; }
                                save_teams(&st.teams);
                                st.version = st.version.wrapping_add(1);
                                tx.instant();
                            })
                            .build(&crate::palette::kit(p)).key("tw-cycle-color"))
                        .child(opencode_ui::widgets::button(local("تغییر مدل رهبر", "Change leader model"), rune_kit::ButtonVariant::Neutral)
                            .on_press(move |app: &mut App, tx: &mut Tx| {
                                use crate::pickers::PickerHost as _;
                                let _ = &tid_lm;
                                MODEL_PICK_TARGET.store(2, std::sync::atomic::Ordering::Relaxed);
                                app.open_picker_with(
                                    crate::pickers::Kind::Model,
                                    crate::pickers::menu::Gesture::Pointer,
                                    tx,
                                );
                            })
                            .build(&crate::palette::kit(p)).key("tw-cycle-lm")))
                    .child(text(local("برای انتخاب مدل هر عضو از مدال اصلی، روی کارت همان عضو در ستون کناری کلیک کنید.", "Click any member card in the sidebar to choose its model from the main modal.")).dir(d).font(TextStyle::new(11.5, 430.0)).color(p.muted))
            });

            let chat_field = rune::text_input(&st.chat_input, TextStyle::new(13.5, 440.0))
                .placeholder(local("پیام مستقیم به تیم لیدر...", "Message the Team Leader..."), p.faint)
                .color(p.text)
                .on_edit(|app: &mut App| &mut app.kernel.slots.get_mut(&TEAMS_STATE).chat_input)
                .on_submit(submit_leader_chat);

            let chat_pane = col().key("tw-chat").grow(1.0).min_w(0.0).h_full().fill(p.bg_base)
                .child(row().dir(d).w_full().h(56.0).px(20.0).justify_between().center_y()
                    .child(row().dir(d).gap(10.0).center_y()
                        .child(avatar(team.icon_idx, team.color_idx, 32.0))
                        .child(col().gap(1.0)
                            .child(text(team.name.clone()).dir(d).font(TextStyle::new(14.5, 640.0)).color(p.text))
                            .child(text(format!("{} {} · {}", local("چت مستقیم با", "Direct chat with"), team.leader.name, short_model(&team.leader.model_id))).dir(d).font(TextStyle::new(11.0, 440.0)).color(p.faint))))
                    .child(opencode_ui::widgets::button(local("تنظیمات تیم", "Team settings"), rune_kit::ButtonVariant::Neutral)
                        .on_press(|app: &mut App, tx: &mut Tx| {
                            let st = app.kernel.slots.get_mut(&TEAMS_STATE);
                            st.settings_open = !st.settings_open;
                            st.version = st.version.wrapping_add(1);
                            tx.instant();
                        })
                        .build(&crate::palette::kit(p)).key("tw-settings-btn")))
                .child(el().w_full().h(1.0).fill(p.hover))
                .children(settings_panel)
                .child(col().grow(1.0).min_h(0.0).w_full().px(20.0).py(16.0).gap(12.0).scroll(rune::ScrollSpec { stick_bottom: true })
                    .children(team.messages.iter().map(|msg| {
                        if msg.sender == "user" {
                            row().dir(d).w_full().justify_end()
                                .child(col().max_w(520.0).px(14.0).py(10.0).radius(12.0).fill(p.accent.alpha(0.16)).border(1.0, p.accent.alpha(0.35))
                                    .child(text(msg.text.clone()).dir(d).align(Align::Start).wrap().font(TextStyle::new(13.0, 460.0)).color(p.text)))
                        } else if msg.sender == "leader" {
                            col().w_full().gap(4.0)
                                .child(row().dir(d).gap(6.0).center_y()
                                    .child(avatar(team.icon_idx, team.color_idx, 20.0))
                                    .child(text(team.leader.name.clone()).dir(d).font(TextStyle::new(11.5, 620.0)).color(team_tint(p, team.color_idx))))
                                .child(col().max_w(600.0).px(14.0).py(10.0).radius(12.0).fill(p.standard.surface).border(1.0, p.hover)
                                    .child(text(msg.text.clone()).dir(d).align(Align::Start).wrap().font(TextStyle::new(13.0, 430.0)).color(p.text)))
                        } else {
                            row().w_full().justify_center()
                                .child(text(msg.text.clone()).dir(d).font(TextStyle::new(11.5, 430.0)).color(p.faint).wrap().align(Align::Center))
                        }
                    }))
                    .children(st.chat_error.as_ref().map(|e| text(e.clone()).dir(d).color(p.warning).wrap())))
                .child(row().dir(d).w_full().px(20.0).py(12.0).gap(8.0).center_y()
                    .child(row().dir(d).grow(1.0).min_w(0.0).px(14.0).py(8.0).radius(999.0).fill(p.standard.surface).border(1.0, p.hover).center_y()
                        .child(col().grow(1.0).min_w(0.0).child(chat_field)))
                    .child(opencode_ui::widgets::button(
                        if st.chat_busy { local("در حال پاسخ...", "Thinking...") } else { local("ارسال", "Send") },
                        rune_kit::ButtonVariant::Neutral,
                    )
                    .disabled(st.chat_busy)
                    .on_press(submit_leader_chat)
                    .build(&crate::palette::kit(p)).key("tw-send")));

            row().key("teams-workspace-screen").role("main").dir(d).w_full().h_full().min_h(0.0).fill(p.bg_base)
                .child(members_pane)
                .child(el().w(1.0).h_full().fill(p.hover))
                .child(chat_pane)
        }
    }
}
