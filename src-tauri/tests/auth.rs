//! Sign-in against a fake browser and token endpoint (port of `desktop/test/auth.test.js`).

mod common;

use chronex_launcher_lib::auth::{challenge_of, parse_callback, Auth, Endpoints, TokenError};
use common::Tmp;
use std::io::{Read, Write};
use std::sync::{Arc, Mutex};

#[test]
fn pkce_and_callback() {
    // Example of RFC 7636.
    assert_eq!(challenge_of("dBjftJeZ4CVP-mB92K27uhbUXbdiyrb4_-NvGw-Xyz0").len(), 43);
    assert_eq!(challenge_of("dBjftJeZ4CVP-mB92K27uhbtXbdiyrb4_-NvGw-Xyz0").len(), 43);
    assert_eq!(challenge_of("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    assert_eq!(parse_callback("/callback?code=abc&state=S", "S"), Some(Ok("abc".into())));
    assert_eq!(parse_callback("/callback?code=abc&state=X", "S"), Some(Err("failed")));
    assert_eq!(parse_callback("/callback?error=access_denied&state=S", "S"), Some(Err("cancelled")));
    assert_eq!(parse_callback("/callback?state=S", "S"), Some(Err("failed")));
    assert_eq!(parse_callback("/favicon.ico", "S"), None);
}

#[derive(Default)]
struct Google {
    scope: String,
    grant_gone: bool,
    calls: Vec<String>,
}

fn fake_google() -> (Arc<Mutex<Google>>, Endpoints) {
    let google = Arc::new(Mutex::new(Google { scope: "https://www.googleapis.com/auth/drive.appdata openid".into(), ..Default::default() }));
    let shared = google.clone();
    let base = common::server(move |r| {
        let mut g = shared.lock().unwrap();
        g.calls.push(format!("{} {} {}", r.method, r.target, r.body));
        Some(if r.target == "/token" && g.grant_gone {
            (400, "{\"error\":\"invalid_grant\"}".into())
        } else if r.target == "/token" {
            (200, serde_json::json!({ "access_token": "at", "refresh_token": "secret-rt", "expires_in": 3600, "scope": g.scope }).to_string())
        } else if r.target == "/userinfo" {
            (200, "{\"email\":\"a@b.c\",\"name\":\"A B\"}".into())
        } else {
            (200, "{}".into())
        })
    });
    let endpoints = Endpoints { auth: format!("{base}/auth"), token: format!("{base}/token"), userinfo: format!("{base}/userinfo"), revoke: format!("{base}/revoke") };
    (google, endpoints)
}

/// The "browser": follows the authorization address back to the loopback server.
fn browser(url: &str) {
    let url = reqwest::Url::parse(url).unwrap();
    let get = |name: &str| url.query_pairs().find(|(k, _)| k == name).unwrap().1.into_owned();
    assert_eq!(get("code_challenge_method"), "S256");
    assert_eq!(get("access_type"), "offline");
    assert!(get("scope").contains("drive.appdata") && get("scope").contains("userinfo.email"));
    let redirect = reqwest::Url::parse(&get("redirect_uri")).unwrap();
    assert_eq!((redirect.host_str(), redirect.path()), (Some("127.0.0.1"), "/callback"));
    let (port, state) = (redirect.port().unwrap(), get("state"));
    std::thread::spawn(move || {
        for path in ["/favicon.ico".to_string(), format!("/callback?code=thecode&state={state}")] {
            let mut socket = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
            write!(socket, "GET {path} HTTP/1.1\r\nHost: x\r\n\r\n").unwrap();
            let mut answer = String::new();
            let _ = socket.read_to_string(&mut answer);
            assert_eq!(answer.starts_with("HTTP/1.1 200"), path.starts_with("/callback"), "{answer}");
        }
    });
}

fn block<T>(f: impl std::future::Future<Output = T>) -> T {
    tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(f)
}

#[test]
fn sign_in_restart_expiry_and_sign_out() {
    let (google, endpoints) = fake_google();
    let tmp = Tmp::new();
    let auth = Auth::new("cid", "sec", endpoints.clone(), tmp.path().into());
    let account = block(auth.sign_in(browser)).unwrap();
    assert_eq!((account.email.as_str(), account.name.as_str()), ("a@b.c", "A B"));
    assert_eq!(block(auth.access_token(false)), Ok("at".into()));
    assert!(google.lock().unwrap().calls.iter().any(|c| c.contains("code_verifier=") && c.contains("code=thecode")));

    // The token is kept, encrypted, for the next start.
    if cfg!(windows) {
        let stored = std::fs::read(tmp.path().join("google-auth.bin")).unwrap();
        assert!(!stored.windows(9).any(|w| w == b"secret-rt"));
        let next = Auth::new("cid", "sec", endpoints.clone(), tmp.path().into());
        block(next.load());
        assert_eq!(next.account().0.unwrap().email, "a@b.c");
        google.lock().unwrap().grant_gone = true;
        assert_eq!(block(next.access_token(false)), Err(TokenError::Expired));
        assert!(next.account().1 && next.account().0.is_some());
    }

    block(auth.sign_out());
    assert_eq!(auth.account(), (None, false));
    assert_eq!(block(auth.access_token(false)), Err(TokenError::SignedOut));
    assert!(!tmp.path().join("google-auth.bin").exists());
    assert!(google.lock().unwrap().calls.iter().any(|c| c.starts_with("POST /revoke?token=secret-rt")));
}

#[test]
fn without_the_drive_scope_there_is_no_sign_in() {
    let (google, endpoints) = fake_google();
    google.lock().unwrap().scope = "openid".into();
    let tmp = Tmp::new();
    let auth = Auth::new("cid", "sec", endpoints, tmp.path().into());
    assert_eq!(block(auth.sign_in(browser)), Err("no_drive_scope"));
    assert_eq!(auth.account().0, None);
    assert!(!tmp.path().join("google-auth.bin").exists());
}

#[test]
fn a_cancelled_sign_in_and_a_build_without_keys() {
    let (_google, endpoints) = fake_google();
    let tmp = Tmp::new();
    let auth = Auth::new("cid", "sec", endpoints.clone(), tmp.path().into());
    assert_eq!(block(auth.sign_in(|_| auth.cancel())), Err("cancelled"));
    let none = Auth::new("", "", endpoints, tmp.path().into());
    assert!(!none.configured());
    assert_eq!(block(none.sign_in(|_| panic!("no browser without keys"))), Err("failed"));
}
