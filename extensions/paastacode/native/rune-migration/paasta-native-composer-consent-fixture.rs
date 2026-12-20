//! Synthetic Windows-only contract helper. Never link this into the application
//! or add its mode strings to native UI/CLI production paths.
#[path = "paasta-native-composer-consent.rs"]
mod consent;

use consent::{Consent, Exact, Funding, Origin, Scope};
use std::time::{Duration, Instant};

const DIGEST: &str = "aac72745c31b4cbed34bdbd8e71aa81027318ce162b1dcb27ab5a068d8182360";
const SESSION: &str = "ses_OfflineFixture";
const MESSAGE: &str = "msg_native_fixture";
const MODEL: &str = "z-ai/glm-5.3-flash";

fn exact() -> Exact {
    let digest = std::array::from_fn(|i|
        u8::from_str_radix(&DIGEST[2*i..2*i+2],16).expect("fixed fixture hex"));
    Exact {session: SESSION.into(), message: MESSAGE.into(), model: MODEL.into(), digest}
}

fn main() {
    let mut args=std::env::args().skip(1);
    let Some(mode)=args.next() else { std::process::exit(2) };
    if args.next().is_some() { std::process::exit(2) }
    let mut scope=Scope {
        window_epoch:7,workspace_epoch:11,account_revision:17,funding:Funding::Subscription,
        active:true,wallet_fallback:false,official_ready:true,
    };
    let mut origin=Origin::DirectSendButton;
    match mode.as_str() {
        "wallet" => scope.funding=Funding::Wallet,
        "unknown" => scope.funding=Funding::Unknown,
        "queue" => origin=Origin::Queue,
        "deferred" => origin=Origin::Deferred,
        "outbox" => origin=Origin::Outbox,
        "programmatic" => origin=Origin::Programmatic,
        "direct"|"stale"|"expired" => {}
        _=>std::process::exit(2),
    }
    let now=Instant::now();
    if let Some(grant)=Consent::begin(origin,&scope,exact(),now) {
        if mode=="stale" { scope.account_revision+=1; }
        let elapsed=if mode=="expired" { Duration::from_secs(8) } else { Duration::ZERO };
        if grant.consume(&scope,&exact(),now+elapsed) {
            println!("{{\"sessionID\":\"{SESSION}\",\"messageID\":\"{MESSAGE}\",\"modelID\":\"{MODEL}\",\"textDigest\":\"{DIGEST}\"}}");
            return;
        }
    }
    std::process::exit(3)
}
