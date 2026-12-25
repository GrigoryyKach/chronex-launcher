//! What only the phone uses, as far as it runs without Android: the sign-in through Play services (with a
//! stand-in for them) and the check for a newer release.

mod common;

use chronex_launcher_lib::auth::TokenError;
use chronex_launcher_lib::phone_auth::{Gis, PhoneAuth};
use chronex_launcher_lib::release::{newer, offer};
use common::Tmp;
use std::sync::{Arc, Mutex};

#[derive(Default)]
struct Fake {
    /// What the next `authorize` answers; `None`: a token with the Drive scope.
    error: Mutex<Option<&'static str>>,
    no_drive: Mutex<bool>,
    calls: Mutex<Vec<String>>,
}

impl Gis for Fake {
    fn authorize(&self, interactive: bool, email: Option<&str>) -> Result<(String, Vec<String>), String> {
        self.calls.lock().unwrap().push(format!("authorize {interactive} {}", email.unwrap_or("-")));
        if let Some(error) = *self.error.lock().unwrap() {
            return Err(error.into());
        }
        let scope = if *self.no_drive.lock().unwrap() { "openid" } else { "https://www.googleapis.com/auth/drive.appdata" };
        Ok(("at".into(), vec![scope.into()]))
    }
    fn clear_token(&self, token: &str) {
        self.calls.lock().unwrap().push(format!("clear {token}"));
    }
    fn revoke(&self, email: &str) {
        self.calls.lock().unwrap().push(format!("revoke {email}"));
    }
}

fn block<T>(f: impl std::future::Future<Output = T>) -> T {
    tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(f)
}

fn userinfo() -> String {
    format!("{}/userinfo", common::server(|r| {
        assert_eq!(r.auth, "Bearer at");
        Some((200, "{\"email\":\"a@b.c\",\"name\":\"A B\"}".into()))
    }))
}

#[test]
fn sign_in_restart_a_withdrawn_grant_and_sign_out() {
    let (gis, tmp, url) = (Arc::new(Fake::default()), Tmp::new(), userinfo());
    let auth = PhoneAuth::new(gis.clone(), &url, tmp.path().into());
    assert_eq!(block(auth.access_token(false)), Err(TokenError::SignedOut));
    assert_eq!(block(auth.sign_in()).unwrap().email, "a@b.c");
    // Only who is signed in is kept: no token on the disk.
    let kept = std::fs::read_to_string(tmp.path().join("google-account.json")).unwrap();
    assert!(kept.contains("a@b.c") && !kept.contains("\"at\""));

    let next = PhoneAuth::new(gis.clone(), &url, tmp.path().into());
    block(next.load());
    assert_eq!(next.account().0.unwrap().name, "A B");
    assert_eq!(block(next.access_token(false)), Ok("at".into()));
    // A refused token is dropped from the cache of Play services before a new one is asked for.
    assert_eq!(block(next.access_token(true)), Ok("at".into()));
    assert!(gis.calls.lock().unwrap().contains(&"clear at".to_string()));
    assert_eq!(gis.calls.lock().unwrap().last().unwrap(), "authorize false a@b.c");

    *gis.error.lock().unwrap() = Some("offline");
    assert_eq!(block(next.access_token(false)), Err(TokenError::Offline));
    assert!(!next.account().1);
    *gis.error.lock().unwrap() = Some("needs_consent");
    assert_eq!(block(next.access_token(false)), Err(TokenError::Expired));
    assert!(next.account().1 && next.account().0.is_some());

    *gis.error.lock().unwrap() = None;
    assert!(block(next.sign_in()).is_ok() && !next.account().1);
    block(next.sign_out());
    assert_eq!(next.account(), (None, false));
    assert!(!tmp.path().join("google-account.json").exists());
    assert_eq!(gis.calls.lock().unwrap().last().unwrap(), "revoke a@b.c");
}

#[test]
fn refusals_have_codes_and_leave_no_account() {
    let (gis, tmp) = (Arc::new(Fake::default()), Tmp::new());
    let auth = PhoneAuth::new(gis.clone(), &userinfo(), tmp.path().into());
    for (from, code) in [("no_client", "no_client"), ("cancelled", "cancelled"), ("offline", "offline"), ("boom", "failed")] {
        *gis.error.lock().unwrap() = Some(from);
        assert_eq!(block(auth.sign_in()), Err(code));
    }
    *gis.error.lock().unwrap() = None;
    *gis.no_drive.lock().unwrap() = true;
    assert_eq!(block(auth.sign_in()), Err("no_drive_scope"));
    assert_eq!(auth.account().0, None);
    assert!(!tmp.path().join("google-account.json").exists());
}

#[test]
fn a_release_is_newer_by_numbers() {
    assert!(newer("v0.9.11", "0.9.10"));
    assert!(newer("1.0.0", "0.9.10"));
    assert!(!newer("v0.9.10", "0.9.10"));
    assert!(!newer("v0.9.9", "0.9.10"));
    assert!(!newer("desktop-v2.0.0", "0.9.10"));
    assert!(!newer("v0.9", "0.9.10"));
}

#[test]
fn an_update_is_offered_only_when_it_is_newer_and_can_be_checked() {
    let json = |version: &str, url: &str, size: u64, sha: &str| format!(r#"{{"version":"{version}","versionCode":1,"url":"{url}","size":{size},"sha256":"{sha}"}}"#);
    let sum = "a".repeat(64);
    let good = json("0.9.12", "https://example.test/a.apk", 5, &sum);
    assert_eq!(offer(&good, "0.9.11", false).unwrap().unwrap().version, "0.9.12");
    assert_eq!(offer(&good, "0.9.12", false), Ok(None));
    assert_eq!(offer(&good, "0.9.13", false), Ok(None));
    let plain = json("0.9.12", "http://10.0.2.2/a.apk", 5, &sum);
    assert_eq!(offer(&plain, "0.9.11", false), Err(()));
    assert!(offer(&plain, "0.9.11", true).unwrap().is_some());
    assert_eq!(offer(&json("0.9.12", "file:///a.apk", 5, &sum), "0.9.11", true), Err(()));
    assert_eq!(offer(&json("0.9.12", "https://x/a.apk", 0, &sum), "0.9.11", false), Err(()));
    assert_eq!(offer(&json("0.9.12", "https://x/a.apk", 5, "abc"), "0.9.11", false), Err(()));
    assert_eq!(offer("<html>", "0.9.11", false), Err(()));
}
