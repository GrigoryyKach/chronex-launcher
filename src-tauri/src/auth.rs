//! Google sign-in (port of `desktop/src/auth.js`): the system browser, PKCE and a loopback redirect.
//! The page never sees the code or a token.

use crate::data::now_ms;
use crate::secret;
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::oneshot;

/// Same scopes as `auth.ts` of the website.
const DRIVE_SCOPE: &str = "https://www.googleapis.com/auth/drive.appdata";
const SCOPES: &str = "https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/userinfo.email";
const CALLBACK_PATH: &str = "/callback";
const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(5 * 60);
const REFRESH_MARGIN_MS: i64 = 60_000;

/// Addresses are fields only so that tests can point them at a fake server.
#[derive(Clone)]
pub struct Endpoints {
    pub auth: String,
    pub token: String,
    pub userinfo: String,
    pub revoke: String,
}

impl Endpoints {
    pub fn google() -> Self {
        Endpoints {
            auth: "https://accounts.google.com/o/oauth2/v2/auth".into(),
            token: "https://oauth2.googleapis.com/token".into(),
            userinfo: "https://openidconnect.googleapis.com/v1/userinfo".into(),
            revoke: "https://oauth2.googleapis.com/revoke".into(),
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Account {
    pub email: String,
    pub name: String,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Stored {
    refresh_token: String,
    user: Account,
}

#[derive(Debug, PartialEq)]
pub enum TokenError {
    SignedOut,
    /// The grant was revoked or expired: sign in again.
    Expired,
    Offline,
    Failed,
}

#[derive(Default)]
struct State {
    stored: Option<Stored>,
    access: Option<(String, i64)>,
    expired: bool,
}

pub struct Auth {
    client_id: String,
    client_secret: String,
    endpoints: Endpoints,
    http: reqwest::Client,
    dir: PathBuf,
    state: tokio::sync::Mutex<State>,
    /// What the views show, readable without waiting.
    shown: Mutex<(Option<Account>, bool)>,
    cancel: Mutex<Option<oneshot::Sender<()>>>,
}

fn b64url(bytes: &[u8]) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

fn random(n: usize) -> String {
    let mut bytes = vec![0; n];
    getrandom::fill(&mut bytes).expect("the system gives no random numbers");
    b64url(&bytes)
}

pub fn challenge_of(verifier: &str) -> String {
    b64url(&Sha256::digest(verifier.as_bytes()))
}

fn auth_url(base: &str, client_id: &str, redirect: &str, challenge: &str, state: &str) -> String {
    let params = [
        ("client_id", client_id),
        ("redirect_uri", redirect),
        ("response_type", "code"),
        ("scope", SCOPES),
        ("code_challenge", challenge),
        ("code_challenge_method", "S256"),
        ("state", state),
        ("access_type", "offline"),
        ("prompt", "consent"),
        ("include_granted_scopes", "true"),
    ];
    reqwest::Url::parse_with_params(base, params).map(String::from).unwrap_or_default()
}

/// The browser's request to the loopback server: the code, an error, or None when it is not ours.
pub fn parse_callback(path: &str, state: &str) -> Option<Result<String, &'static str>> {
    let url = reqwest::Url::parse("http://127.0.0.1").ok()?.join(path).ok()?;
    if url.path() != CALLBACK_PATH {
        return None;
    }
    let get = |name: &str| url.query_pairs().find(|(k, _)| k == name).map(|(_, v)| v.into_owned());
    Some(if get("state").as_deref() != Some(state) {
        Err("failed")
    } else if let Some(error) = get("error") {
        Err(if error == "access_denied" { "cancelled" } else { "failed" })
    } else {
        get("code").ok_or("failed")
    })
}

fn page(title: &str, text: &str) -> String {
    format!(
        "<!doctype html><html><head><meta charset=\"utf-8\"><title>Chronex</title><style>html,body{{height:100%;margin:0}}body{{display:flex;align-items:center;justify-content:center;background:#0F1115;color:#e2e8f0;font-family:Segoe UI,sans-serif}}div{{text-align:center;padding:32px;border:1px solid #1f2937;border-radius:16px;background:#151821;max-width:420px}}h1{{font-size:18px;margin:0 0 8px}}p{{margin:0;color:#94a3b8;font-size:14px}}</style></head><body><div><h1>{title}</h1><p>{text}</p></div></body></html>"
    )
}

async fn wait_for_code(listener: TcpListener, state: &str) -> Result<String, &'static str> {
    loop {
        let (mut socket, _) = listener.accept().await.map_err(|_| "failed")?;
        let mut buf = [0u8; 8192];
        let mut len = 0;
        // Only the request line is needed.
        while len < buf.len() && !buf[..len].windows(2).any(|w| w == b"\r\n") {
            match tokio::time::timeout(Duration::from_secs(5), socket.read(&mut buf[len..])).await {
                Ok(Ok(n)) if n > 0 => len += n,
                _ => break,
            }
        }
        let request = String::from_utf8_lossy(&buf[..len]);
        let parsed = request.split_whitespace().nth(1).and_then(|path| parse_callback(path, state));
        let (status, body) = match &parsed {
            None => ("404 Not Found", String::new()),
            Some(Ok(_)) => ("200 OK", page("You are signed in", "You can close this tab and return to Chronex Launcher.")),
            Some(Err(_)) => ("400 Bad Request", page("Sign-in was not completed", "Return to Chronex Launcher and try again.")),
        };
        let response = format!(
            "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}",
            body.len()
        );
        let _ = socket.write_all(response.as_bytes()).await;
        let _ = socket.shutdown().await;
        if let Some(result) = parsed {
            return result;
        }
    }
}

impl Auth {
    pub fn new(client_id: &str, client_secret: &str, endpoints: Endpoints, dir: PathBuf) -> Self {
        Auth {
            client_id: client_id.into(),
            client_secret: client_secret.into(),
            endpoints,
            http: crate::sync::client(),
            dir,
            state: Default::default(),
            shown: Default::default(),
            cancel: Default::default(),
        }
    }

    pub fn configured(&self) -> bool {
        !self.client_id.is_empty() && !self.client_secret.is_empty()
    }

    /// The signed-in account and whether its session expired.
    pub fn account(&self) -> (Option<Account>, bool) {
        self.shown.lock().unwrap().clone()
    }

    fn show(&self, state: &State) {
        *self.shown.lock().unwrap() = (state.stored.as_ref().map(|s| s.user.clone()), state.expired);
    }

    /// At startup.
    pub async fn load(&self) {
        let mut state = self.state.lock().await;
        state.stored = secret::load(&self.dir, &secret::GOOGLE).await.and_then(|bytes| serde_json::from_slice(&bytes).ok());
        self.show(&state);
    }

    async fn token_request(&self, params: &[(&str, &str)]) -> Result<Value, TokenError> {
        let mut form = vec![("client_id", self.client_id.as_str()), ("client_secret", self.client_secret.as_str())];
        form.extend_from_slice(params);
        let response = self.http.post(&self.endpoints.token).form(&form).send().await.map_err(|_| TokenError::Offline)?;
        let ok = response.status().is_success();
        let data: Value = response.json().await.unwrap_or_default();
        match (ok, data.get("error").and_then(Value::as_str)) {
            (true, _) => Ok(data),
            // Revoked or expired grant. Anything else (offline, 5xx) is not a reason to forget the account.
            (false, Some("invalid_grant")) => Err(TokenError::Expired),
            (false, _) => Err(TokenError::Failed),
        }
    }

    fn lifetime(data: &Value) -> i64 {
        now_ms() + data.get("expires_in").and_then(Value::as_i64).unwrap_or(3600) * 1000
    }

    /// A valid access token. `fresh`: the one at hand was refused.
    pub async fn access_token(&self, fresh: bool) -> Result<String, TokenError> {
        let mut state = self.state.lock().await;
        if state.expired {
            return Err(TokenError::Expired);
        }
        let Some(stored) = state.stored.clone() else { return Err(TokenError::SignedOut) };
        if let Some((token, expires)) = &state.access {
            if !fresh && expires - now_ms() > REFRESH_MARGIN_MS {
                return Ok(token.clone());
            }
        }
        match self.token_request(&[("grant_type", "refresh_token"), ("refresh_token", &stored.refresh_token)]).await {
            Ok(data) => {
                let token = data.get("access_token").and_then(Value::as_str).ok_or(TokenError::Failed)?.to_string();
                state.access = Some((token.clone(), Self::lifetime(&data)));
                if let Some(new) = data.get("refresh_token").and_then(Value::as_str).filter(|n| *n != stored.refresh_token) {
                    let stored = Stored { refresh_token: new.into(), ..stored };
                    self.persist(&stored).await;
                    state.stored = Some(stored);
                }
                Ok(token)
            }
            Err(e) => {
                if e == TokenError::Expired {
                    state.expired = true;
                    state.access = None;
                    self.show(&state);
                }
                Err(e)
            }
        }
    }

    async fn persist(&self, stored: &Stored) {
        if let Ok(bytes) = serde_json::to_vec(stored) {
            secret::save(&self.dir, &secret::GOOGLE, &bytes).await;
        }
    }

    pub async fn revoke(&self, token: &str) {
        // Best effort.
        let _ = self.http.post(&self.endpoints.revoke).query(&[("token", token)]).header("Content-Length", "0").send().await;
    }

    pub fn cancel(&self) {
        if let Some(tx) = self.cancel.lock().unwrap().take() {
            let _ = tx.send(());
        }
    }

    /// Opens the browser and waits for the redirect. Errors: `cancelled`, `no_drive_scope`, `failed`.
    pub async fn sign_in(&self, open: impl FnOnce(&str)) -> Result<Account, &'static str> {
        if !self.configured() {
            return Err("failed");
        }
        self.cancel();
        let (tx, rx) = oneshot::channel();
        *self.cancel.lock().unwrap() = Some(tx);
        let listener = TcpListener::bind("127.0.0.1:0").await.map_err(|_| "failed")?;
        let redirect = format!("http://127.0.0.1:{}{CALLBACK_PATH}", listener.local_addr().map_err(|_| "failed")?.port());
        let (verifier, state) = (random(64), random(24));
        open(&auth_url(&self.endpoints.auth, &self.client_id, &redirect, &challenge_of(&verifier), &state));
        let code = tokio::select! {
            result = tokio::time::timeout(SIGN_IN_TIMEOUT, wait_for_code(listener, &state)) => result.map_err(|_| "cancelled")??,
            _ = rx => return Err("cancelled"),
        };
        let params = [("grant_type", "authorization_code"), ("code", &code), ("code_verifier", &verifier), ("redirect_uri", &redirect)];
        let data = self.token_request(&params).await.map_err(|_| "failed")?;
        let text = |key: &str| data.get(key).and_then(Value::as_str).unwrap_or_default().to_string();
        let (refresh, access) = (text("refresh_token"), text("access_token"));
        if refresh.is_empty() {
            return Err("failed");
        }
        // Google's consent screen lets the user untick Drive: then every Drive call would fail.
        if !text("scope").split_whitespace().any(|s| s == DRIVE_SCOPE) {
            self.revoke(&refresh).await;
            return Err("no_drive_scope");
        }
        let info: Value = match self.http.get(&self.endpoints.userinfo).bearer_auth(&access).send().await {
            Ok(response) => response.json().await.unwrap_or_default(),
            Err(_) => Value::Null,
        };
        let field = |key: &str| info.get(key).and_then(Value::as_str).unwrap_or_default().to_string();
        let user = Account { email: field("email"), name: field("name") };
        let stored = Stored { refresh_token: refresh, user: user.clone() };
        self.persist(&stored).await;
        let mut current = self.state.lock().await;
        *current = State { stored: Some(stored), access: Some((access, Self::lifetime(&data))), expired: false };
        self.show(&current);
        Ok(user)
    }

    pub async fn sign_out(&self) {
        if let Some(token) = self.forget().await {
            self.revoke(&token).await;
        }
    }

    /// Signs out on this computer only; returns the token to revoke.
    pub async fn forget(&self) -> Option<String> {
        self.cancel();
        let mut state = self.state.lock().await;
        let old = state.stored.take();
        *state = State::default();
        self.show(&state);
        secret::clear(&self.dir, &secret::GOOGLE).await;
        old.map(|o| o.refresh_token)
    }
}
