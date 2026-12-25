//! Google sign-in on the phone. Google Play services keeps the grant and hands out access tokens, so there
//! is no client secret in the APK and no refresh token on the disk: only who is signed in. The interface is
//! the one of `auth::Auth`, so the shell does not care which of the two it has.

use crate::auth::{Account, TokenError};
use crate::data;
use std::path::PathBuf;
use std::sync::Mutex;

/// What `AuthorizationClient` of Google Play services does; a test puts its own in its place.
/// Errors are codes: `needs_consent`, `cancelled`, `no_client`, `offline`, `failed`.
pub trait Gis: Send + Sync {
    /// An access token and the granted scopes. `interactive`: Google's own screens may be shown.
    fn authorize(&self, interactive: bool, email: Option<&str>) -> Result<(String, Vec<String>), String>;
    /// Drops a token that was refused from the cache of Play services.
    fn clear_token(&self, token: &str);
    fn revoke(&self, email: &str);
}

const DRIVE_SCOPE: &str = "https://www.googleapis.com/auth/drive.appdata";

#[derive(Default)]
struct State {
    user: Option<Account>,
    token: Option<String>,
    expired: bool,
}

pub struct PhoneAuth {
    gis: std::sync::Arc<dyn Gis>,
    userinfo: String,
    http: reqwest::Client,
    file: PathBuf,
    state: Mutex<State>,
}

fn code(error: &str) -> &'static str {
    match error {
        "cancelled" => "cancelled",
        "no_client" => "no_client",
        "offline" => "offline",
        _ => "failed",
    }
}

impl PhoneAuth {
    pub fn new(gis: std::sync::Arc<dyn Gis>, userinfo: &str, dir: PathBuf) -> Self {
        PhoneAuth { gis, userinfo: userinfo.into(), http: crate::sync::client(), file: dir.join("google-account.json"), state: Default::default() }
    }

    /// Nothing is baked into the build: whether Google knows the app shows when it signs in.
    pub fn configured(&self) -> bool {
        true
    }

    pub fn account(&self) -> (Option<Account>, bool) {
        let state = self.state.lock().unwrap();
        (state.user.clone(), state.expired)
    }

    pub async fn load(&self) {
        self.state.lock().unwrap().user = data::read_json(&self.file).ok().flatten();
    }

    async fn authorize(&self, interactive: bool, email: Option<String>) -> Result<(String, Vec<String>), String> {
        // Blocks until Play services (or the person at its screen) answers.
        let gis = self.gis.clone();
        tokio::task::spawn_blocking(move || gis.authorize(interactive, email.as_deref())).await.unwrap_or_else(|_| Err("failed".into()))
    }

    pub async fn access_token(&self, fresh: bool) -> Result<String, TokenError> {
        let (email, old) = {
            let state = self.state.lock().unwrap();
            let Some(user) = &state.user else { return Err(TokenError::SignedOut) };
            if state.expired {
                return Err(TokenError::Expired);
            }
            (user.email.clone(), state.token.clone())
        };
        if let Some(old) = old.filter(|_| fresh) {
            self.gis.clear_token(&old);
        }
        let answer = self.authorize(false, Some(email)).await;
        let mut state = self.state.lock().unwrap();
        match answer {
            Ok((token, _)) => {
                state.token = Some(token.clone());
                Ok(token)
            }
            // The grant was taken back: the person has to agree again.
            Err(e) if e == "needs_consent" => {
                state.expired = true;
                Err(TokenError::Expired)
            }
            Err(e) if e == "offline" => Err(TokenError::Offline),
            Err(_) => Err(TokenError::Failed),
        }
    }

    pub async fn sign_in(&self) -> Result<Account, &'static str> {
        let (token, scopes) = self.authorize(true, None).await.map_err(|e| code(&e))?;
        // Google's consent screen lets the user untick Drive: then every Drive call would fail.
        if !scopes.iter().any(|s| s == DRIVE_SCOPE) {
            self.gis.clear_token(&token);
            return Err("no_drive_scope");
        }
        let answer = self.http.get(&self.userinfo).bearer_auth(&token).send().await.map_err(|_| "offline")?;
        let info: serde_json::Value = answer.error_for_status().map_err(|_| "failed")?.json().await.map_err(|_| "failed")?;
        let field = |key: &str| info.get(key).and_then(serde_json::Value::as_str).unwrap_or_default().to_string();
        let user = Account { email: field("email"), name: field("name") };
        if user.email.is_empty() {
            return Err("failed");
        }
        data::write_json(&self.file, &user).map_err(|_| "failed")?;
        *self.state.lock().unwrap() = State { user: Some(user.clone()), token: Some(token), expired: false };
        Ok(user)
    }

    pub async fn sign_out(&self) {
        if let Some(email) = self.forget().await {
            self.revoke(&email).await;
        }
    }

    /// Signs out on this phone only; returns the account to revoke.
    pub async fn forget(&self) -> Option<String> {
        let old = std::mem::take(&mut *self.state.lock().unwrap());
        let _ = std::fs::remove_file(&self.file);
        old.user.map(|u| u.email)
    }

    pub async fn revoke(&self, email: &str) {
        self.gis.revoke(email);
    }
}
