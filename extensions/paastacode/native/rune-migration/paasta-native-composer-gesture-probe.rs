//! Compile-time-only Rune Send gesture probe. Fixed data, no network or account.
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;
use sha2::{Digest, Sha256};
use crate::App;
use crate::paasta_fixture_consent::{Consent, Exact, Funding, Origin, Scope};

const TEXT: &str = "سلام\nWindows offline fixture";
const SESSION: &str = "ses_OfflineFixture";
const MESSAGE: &str = "msg_native_fixture";
const MODEL: &str = "z-ai/glm-5.3-flash";
const PREFIX: &str = "PAASTA-RUNE-COMPOSER-FIXTURE/1 ";
static EMITTED: AtomicBool = AtomicBool::new(false);

// Exact scratch invocation only: no server, working project, account path, or plugins.
pub(crate) fn allowed_launch() -> bool {
    if !cfg!(debug_assertions) { return false; }
    let expected = ["--paasta-brand", "--paasta-native-composer-consent-fixture",
        "--no-local-server", "--no-plugins", "--scene", "paasta-native-composer-consent"];
    let mut args = std::env::args_os().skip(1);
    expected.into_iter().all(|wanted| args.next().is_some_and(|got| got == wanted))
        && args.next().is_none() && nonce().is_some() && scoped_profile()
}


fn scoped_profile() -> bool {
    let Some(value) = std::env::var_os("PAASTA_RUNE_COMPOSER_FIXTURE_PROFILE") else { return false };
    let path = std::path::PathBuf::from(value);
    if !path.is_absolute() { return false; }
    let Ok(bound) = std::fs::canonicalize(path) else { return false };
    let Some(name) = bound.file_name().and_then(|n| n.to_str()) else { return false };
    let Some(suffix) = name.strip_prefix("paasta-native-composer-gesture-profile-") else { return false };
    if suffix.len() != 32 || !suffix.bytes().all(|c| matches!(c,b'0'..=b'9'|b'a'..=b'f')) { return false; }
    let isolated = [
        ("HOME","home"), ("USERPROFILE","home"), ("APPDATA","roaming"),
        ("LOCALAPPDATA","local"), ("XDG_CONFIG_HOME","config"),
        ("XDG_DATA_HOME","data"), ("XDG_CACHE_HOME","cache"), ("XDG_STATE_HOME","state"),
        ("PAASTACODE_HOME","paasta"),
    ].into_iter().all(|(key,dir)| {
        let Some(value)=std::env::var_os(key) else { return false };
        std::fs::canonicalize(value).is_ok_and(|got| got == bound.join(dir))
    });
    let no_key = [
        "OPENAI_API_KEY","ANTHROPIC_API_KEY","PAASTA_API_KEY","PAASTA_TOKEN",
        "PAASTA_AI_KEY","OPENCODE_SERVER_PASSWORD","OPENCODE_CONFIG","OPENCODE_CONFIG_CONTENT",
    ].into_iter().all(|key| std::env::var_os(key).is_none());
    isolated && no_key
}

fn nonce() -> Option<String> {
    std::env::var("PAASTA_RUNE_COMPOSER_FIXTURE_NONCE").ok().filter(|v| {
        v.len() == 43 && v.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c,b'-'|b'_'))
    })
}

pub(crate) fn scene(s: &mut App) {
    crate::stories::scenes::open_settled(s);
    *s.composer = rune::TextEdit::new(TEXT);
}

fn exact() -> Exact {
    Exact {session:SESSION.into(),message:MESSAGE.into(),model:MODEL.into(),
        digest:Sha256::digest(TEXT.as_bytes()).into()}
}

// Direct toolbar press only. Always handled in this incompatible fixture build,
// even when rejected: no ordinary App submission/queue/transport fallback.
pub(crate) fn direct_click(s: &App, shifted: bool) -> bool {
    if !allowed_launch() || shifted || s.composer.text != TEXT || s.fixture_run.fixture.is_null()
        || !matches!(&*s.source, crate::Source::Fixture) { return true; }
    let Some(token) = nonce() else { return true };
    let synthetic = Scope {window_epoch:7,workspace_epoch:11,account_revision:17,
        funding:Funding::Subscription,active:true,wallet_fallback:false,official_ready:true};
    let now = Instant::now();
    if let Some(ticket) = Consent::begin(Origin::DirectSendButton,&synthetic,exact(),now) {
        let wire = exact();
        if ticket.consume(&synthetic,&wire,Instant::now()) && !EMITTED.swap(true,Ordering::AcqRel) {
            let hash:String=wire.digest.iter().map(|b|format!("{b:02x}")).collect();
            let packet=serde_json::json!({"nonce":token,"sessionID":SESSION,"messageID":MESSAGE,
                "modelID":MODEL,"textDigest":hash});
            let line=format!("{PREFIX}{packet}\n");
            if line.len() <= 384 {
                crate::stdio::write_stdout(format_args!("{line}"),false);
            }
        }
    }
    true
}
