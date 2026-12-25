//! What the phone reads about a newer release: `android.json`, published next to the APK.

use serde::Deserialize;

fn numbers(version: &str) -> Option<[u64; 3]> {
    let mut parts = version.trim().trim_start_matches('v').split('.').map(|p| p.parse().ok());
    let out = [parts.next()??, parts.next()??, parts.next()??];
    parts.next().is_none().then_some(out)
}

pub fn newer(tag: &str, current: &str) -> bool {
    matches!((numbers(tag), numbers(current)), (Some(t), Some(c)) if t > c)
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Offer {
    pub version: String,
    pub url: String,
    pub size: u64,
    pub sha256: String,
}

/// The offer of `android.json`, if it is newer than this build and can be checked. `plain`: a test
/// server without TLS is accepted (debug builds only).
pub fn offer(json: &str, current: &str, plain: bool) -> Result<Option<Offer>, ()> {
    let mut o: Offer = serde_json::from_str(json).map_err(|_| ())?;
    let safe = o.url.starts_with("https://") || (plain && o.url.starts_with("http://"));
    let sum = o.sha256.len() == 64 && o.sha256.bytes().all(|b| b.is_ascii_hexdigit());
    if !safe || !sum || o.size == 0 || numbers(&o.version).is_none() {
        return Err(());
    }
    o.version = o.version.trim().trim_start_matches('v').into();
    Ok(newer(&o.version, current).then_some(o))
}

/// The text of `android.json`. `update_none`: the server answered, there is just no release to read
/// (a 404 until the first one is published).
pub async fn fetch(http: &reqwest::Client, url: &str) -> Result<String, &'static str> {
    let answer = http.get(url).send().await.map_err(|_| "update_network")?;
    let answer = answer.error_for_status().map_err(|_| "update_none")?;
    answer.text().await.map_err(|_| "update_network")
}
