//! Offline native send-consent core. This is intentionally not wired to a
//! window, socket, private panel or runtime. There is no billing/dispatch API.
use std::time::{Duration, Instant};

const VALID_FOR: Duration = Duration::from_secs(8);

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Funding { Subscription, Wallet, Unknown }

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Origin {
    DirectSendButton,
    Programmatic,
    Deferred,
    Outbox,
    Queue,
}

#[derive(Clone, PartialEq, Eq)]
pub(crate) struct Scope {
    pub window_epoch: u64,
    pub workspace_epoch: u64,
    pub account_revision: u64,
    pub funding: Funding,
    pub active: bool,
    pub wallet_fallback: bool,
    pub official_ready: bool,
}

impl Scope {
    fn authorized(&self) -> bool {
        self.window_epoch > 0 && self.workspace_epoch > 0 && self.official_ready &&
          self.active && self.funding == Funding::Subscription && !self.wallet_fallback
    }
}

#[derive(PartialEq, Eq)]
pub(crate) struct Exact {
    pub session: String,
    pub message: String,
    pub model: String,
    pub digest: [u8; 32],
}

fn labeled(id: &str, prefix: &str, allow_underscore: bool) -> bool {
    id.strip_prefix(prefix).is_some_and(|tail| {
        (1..=120).contains(&tail.len()) &&
            tail.bytes().all(|c| c.is_ascii_alphanumeric() || allow_underscore && matches!(c,b'_'|b'-'))
    })
}

impl Exact {
    fn legal(&self) -> bool {
        labeled(&self.session,"ses_",false) && labeled(&self.message,"msg_",true) &&
        (1..=160).contains(&self.model.len()) &&
        self.model.as_bytes().first().is_some_and(u8::is_ascii_alphanumeric) &&
        self.model.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c,b'_'|b'-'|b':'|b'/'|b'.')) &&
        self.digest != [0; 32]
    }
}

// Consent is never cloneable, serializable, persisted, queued or made by replay.
// The final binding must call begin only inside the native Send button handler
// and consume synchronously against the final canonical plain prompt.
pub(crate) struct Consent {
    minted: Instant,
    scope: Scope,
    exact: Exact,
}

impl Consent {
    pub(crate) fn begin(origin: Origin, mode: &Scope, exact: Exact, now: Instant) -> Option<Self> {
        (origin == Origin::DirectSendButton && mode.authorized() && exact.legal())
            .then(|| Self {minted:now,scope:mode.clone(),exact})
    }

    pub(crate) fn consume(self, current: &Scope, exact: &Exact, now: Instant) -> bool {
        current.authorized() && *current == self.scope && exact == &self.exact &&
         now.checked_duration_since(self.minted).is_some_and(|age| age < VALID_FOR)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn scope()->Scope {
        Scope { window_epoch:1,workspace_epoch:2,account_revision:3,funding:Funding::Subscription,
            active:true,wallet_fallback:false,official_ready:true }
    }
    fn exact()->Exact {
        Exact { session:"ses_Abc123".into(), message:"msg_user-1".into(), model:"z-ai/glm-5.3-flash".into(), digest:[17;32] }
    }
    #[test] fn only_direct_button_mints() {
        let now=Instant::now();
        for origin in [Origin::Programmatic,Origin::Deferred,Origin::Outbox,Origin::Queue] {
            assert!(Consent::begin(origin,&scope(),exact(),now).is_none());
        }
        let one=Consent::begin(Origin::DirectSendButton,&scope(),exact(),now).unwrap();
        assert!(one.consume(&scope(),&exact(),now));
    }
    #[test] fn wallet_unknown_or_unready_cannot_grant() {
        let now=Instant::now();
        for mode in [
            Scope {funding:Funding::Wallet,..scope()}, Scope {funding:Funding::Unknown,..scope()},
            Scope {wallet_fallback:true,..scope()}, Scope {active:false,..scope()},
            Scope {official_ready:false,..scope()}, Scope {window_epoch:0,..scope()},
        ] {
            assert!(Consent::begin(Origin::DirectSendButton,&mode,exact(),now).is_none());
            assert!(!Consent::begin(Origin::DirectSendButton,&scope(),exact(),now).unwrap().consume(&mode,&exact(),now));
        }
    }
    #[test] fn context_changes_and_expiry_invalidate() {
        let now=Instant::now();
        for mode in [Scope {workspace_epoch:10,..scope()},Scope {window_epoch:10,..scope()},Scope {account_revision:4,..scope()}] {
            assert!(!Consent::begin(Origin::DirectSendButton,&scope(),exact(),now).unwrap().consume(&mode,&exact(),now));
        }
        let grant=||Consent::begin(Origin::DirectSendButton,&scope(),exact(),now).unwrap();
        assert!(!grant().consume(&scope(),&exact(),now+VALID_FOR));
        assert!(grant().consume(&scope(),&exact(),now+Duration::from_secs(7)));
        assert!(!grant().consume(&scope(),&exact(),now-Duration::from_secs(1)));
    }
    #[test] fn only_exact_ids_model_and_utf8_digest_match() {
        let now=Instant::now();
        for other in [Exact {session:"ses_Other".into(),..exact()}, Exact {message:"msg_Other".into(),..exact()},
            Exact {model:"Other".into(),..exact()}, Exact {digest:[18;32],..exact()}] {
            assert!(!Consent::begin(Origin::DirectSendButton,&scope(),exact(),now).unwrap().consume(&scope(),&other,now));
        }
        for bad in [Exact {session:"ses_Bad/".into(),..exact()},Exact {model:"http://\u{202e}".into(),..exact()},
            Exact {digest:[0;32],..exact()}] {
            assert!(Consent::begin(Origin::DirectSendButton,&scope(),bad,now).is_none());
        }
    }
}
