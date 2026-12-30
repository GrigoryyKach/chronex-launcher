//! Sync with `chronex-backup.json` in the Drive `appDataFolder`. The site writes the file as a whole,
//! so the launcher never sends an old copy over a newer one: it downloads, adds its own changes to what
//! it downloaded and checks right before the upload that nobody wrote in between.

use crate::data::now_ms;
use crate::engine::Engine;
use crate::library as lib;
use crate::profile::{self, Profile};
use reqwest::{RequestBuilder, StatusCode};
use serde::Deserialize;
use std::sync::Mutex;

pub const FILE_NAME: &str = "chronex-backup.json";

#[derive(Debug, PartialEq)]
pub enum SyncError {
    Offline,
    /// The access token was not accepted.
    Unauthorized,
    /// The file is of a newer version than this build.
    Newer,
    Invalid,
    /// The file was there and is not any more (deleted on purpose?): only a manual sync creates it again.
    Gone,
    Failed(String),
}

/// Addresses are fields only so that tests can point them at a fake server.
#[derive(Clone)]
pub struct Drive {
    pub http: reqwest::Client,
    pub api: String,
    pub upload: String,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Meta {
    pub id: String,
    pub modified_time: String,
}

#[derive(Deserialize)]
struct Files {
    #[serde(default)]
    files: Vec<Meta>,
}

/// Every HTTP client starts here.
pub fn builder() -> reqwest::ClientBuilder {
    let builder = reqwest::Client::builder();
    // Android: rustls with Mozilla's roots. The system's verifier would need its own Kotlin library.
    #[cfg(target_os = "android")]
    #[allow(deprecated)] // ring: aws-lc would need cmake to cross-compile
    let builder = {
        let roots = rustls::RootCertStore { roots: webpki_roots::TLS_SERVER_ROOTS.to_vec() };
        let tls = rustls::ClientConfig::builder_with_provider(std::sync::Arc::new(rustls::crypto::ring::default_provider()))
            .with_safe_default_protocol_versions()
            .expect("TLS versions")
            .with_root_certificates(roots)
            .with_no_client_auth();
        builder.tls_backend_preconfigured(tls)
    };
    builder
}

pub fn client() -> reqwest::Client {
    builder()
        .connect_timeout(std::time::Duration::from_secs(10))
        .timeout(std::time::Duration::from_secs(60))
        .build()
        .expect("HTTP client")
}

fn network(e: reqwest::Error) -> SyncError {
    if e.is_decode() { SyncError::Failed("bad response".into()) } else { SyncError::Offline }
}

async fn send(request: RequestBuilder) -> Result<reqwest::Response, SyncError> {
    let response = request.send().await.map_err(network)?;
    match response.status() {
        s if s.is_success() => Ok(response),
        StatusCode::UNAUTHORIZED => Err(SyncError::Unauthorized),
        s => Err(SyncError::Failed(format!("HTTP {}", s.as_u16()))),
    }
}

impl Drive {
    pub fn google() -> Self {
        Drive { http: client(), api: "https://www.googleapis.com/drive/v3".into(), upload: "https://www.googleapis.com/upload/drive/v3".into() }
    }

    async fn find(&self, token: &str, name: &str) -> Result<Option<Meta>, SyncError> {
        let url = format!("{}/files?spaces=appDataFolder&q=name%3D%22{name}%22&fields=files(id%2CmodifiedTime)&pageSize=1", self.api);
        let files: Files = send(self.http.get(url).bearer_auth(token)).await?.json().await.map_err(network)?;
        Ok(files.files.into_iter().next())
    }

    async fn download(&self, token: &str, id: &str) -> Result<String, SyncError> {
        let url = format!("{}/files/{id}?alt=media", self.api);
        send(self.http.get(url).bearer_auth(token)).await?.text().await.map_err(network)
    }

    async fn update(&self, token: &str, id: &str, body: String) -> Result<Meta, SyncError> {
        let url = format!("{}/files/{id}?uploadType=media&fields=id%2CmodifiedTime", self.upload);
        let request = self.http.patch(url).bearer_auth(token).header("Content-Type", "application/json").body(body);
        send(request).await?.json().await.map_err(network)
    }

    async fn create(&self, token: &str, name: &str, body: String) -> Result<Meta, SyncError> {
        let boundary = format!("chronex-{}", uuid::Uuid::new_v4().simple());
        let metadata = serde_json::json!({ "name": name, "parents": ["appDataFolder"] });
        let multipart = format!(
            "--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{metadata}\r\n\
             --{boundary}\r\nContent-Type: application/json\r\n\r\n{body}\r\n--{boundary}--"
        );
        let url = format!("{}/files?uploadType=multipart&fields=id%2CmodifiedTime", self.upload);
        let request = self.http.post(url).bearer_auth(token).header("Content-Type", format!("multipart/related; boundary={boundary}")).body(multipart);
        send(request).await?.json().await.map_err(network)
    }
}

#[derive(Debug, Default, PartialEq)]
pub struct Report {
    /// The library on this computer changed or something was sent.
    pub changed: bool,
    /// An imported library gave way to the file on Drive.
    pub replaced: bool,
}

fn disk(e: std::io::Error) -> SyncError {
    SyncError::Failed(e.to_string())
}

/// One sync: the library, then the profile. A trouble with the profile is not told: it is tried again next
/// time, and the library has been synced.
pub async fn sync(engine: &Mutex<Engine>, drive: &Drive, token: &str, manual: bool) -> Result<Report, SyncError> {
    let generation = engine.lock().unwrap().generation;
    let report = library(engine, drive, token, manual).await?;
    let _ = sync_profile(engine, drive, token, manual, generation).await;
    Ok(report)
}

/// The newer profile wins as a whole.
async fn sync_profile(engine: &Mutex<Engine>, drive: &Drive, token: &str, manual: bool, generation: u64) -> Result<(), SyncError> {
    let found = drive.find(token, profile::FILE_NAME).await?;
    if let Some(meta) = &found {
        let need = {
            let e = engine.lock().unwrap();
            // The second: `profile.json` was lost or broke.
            e.cursor.profile.modified_time.as_deref() != Some(&meta.modified_time) || e.profile.updated_at < e.cursor.profile.sent
        };
        if need {
            let text = drive.download(token, &meta.id).await?;
            if text.len() > profile::MAX_FILE {
                return Ok(());
            }
            // Broken: as if never saved, and written over. Newer than this build: left alone.
            let Some(file) = Profile::read(&serde_json::from_str(&text).unwrap_or_default()) else { return Ok(()) };
            let mut e = engine.lock().unwrap();
            if e.generation != generation {
                return Ok(());
            }
            e.adopt_profile(file, &meta.modified_time).map_err(disk)?;
        }
    }
    let (body, at) = {
        let mut e = engine.lock().unwrap();
        if e.generation != generation {
            return Ok(());
        }
        if !e.cursor.profile.checked {
            e.cursor.profile.checked = true;
            e.save_cursor().map_err(disk)?;
        }
        let mark = &e.cursor.profile;
        let there = found.as_ref().map_or(0, |_| mark.sent);
        if !(manual || e.settings.auto_backup) || e.profile.updated_at <= there.max(mark.held.unwrap_or(0)) {
            return Ok(());
        }
        let out = Profile { asked: false, ..e.profile.clone() };
        (serde_json::to_string(&out).map_err(|e| SyncError::Failed(e.to_string()))?, out.updated_at)
    };
    let meta = match found {
        Some(meta) => drive.update(token, &meta.id, body).await?,
        None => drive.create(token, profile::FILE_NAME, body).await?,
    };
    let mut e = engine.lock().unwrap();
    if e.generation == generation {
        e.cursor.profile = profile::Mark { modified_time: Some(meta.modified_time), sent: at, held: None, checked: true };
        e.save_cursor().map_err(disk)?;
    }
    Ok(())
}

/// One sync of the library. The engine is locked only between network calls; an import or a sign-out in the meantime
/// (`generation`) makes it give up. With auto backup off, only a `manual` sync writes to Drive.
async fn library(engine: &Mutex<Engine>, drive: &Drive, token: &str, manual: bool) -> Result<Report, SyncError> {
    let mut report = Report::default();
    let generation = engine.lock().unwrap().generation;
    let stale = |e: &Engine| e.generation != generation;
    // Asked again under each lock: the switch may be turned off while a sync runs.
    let sends = |e: &Engine| manual || e.settings.auto_backup;
    for _ in 0..3 {
        let found = drive.find(token, FILE_NAME).await?;
        let Some(meta) = found else {
            // No file yet: create it, but only out of a library this computer really has.
            let upload = {
                let e = engine.lock().unwrap();
                if !manual && !stale(&e) && e.cursor.file_id.is_some() {
                    return Err(SyncError::Gone);
                }
                if stale(&e) || !sends(&e) || !e.has_content() {
                    None
                } else {
                    let mut body = e.merged();
                    body["exportedAt"] = serde_json::json!(now_ms());
                    let ids = e.build_upload(now_ms()).map(|(_, ids)| ids).unwrap_or_default();
                    Some((body, ids))
                }
            };
            let Some((body, ids)) = upload else { return done(engine, generation, report) };
            if drive.find(token, FILE_NAME).await?.is_some() {
                continue;
            }
            {
                let mut e = engine.lock().unwrap();
                if stale(&e) || !sends(&e) {
                    return Ok(report);
                }
                if !e.still_has(&ids) {
                    continue; // deleted while we looked: build the file again
                }
                e.attempt(&body, &ids).map_err(disk)?;
            }
            let created = drive.create(token, FILE_NAME, body.to_string()).await?;
            let mut e = engine.lock().unwrap();
            if stale(&e) && e.library.is_none() {
                return Ok(report); // cleared meanwhile
            }
            let keep = !stale(&e);
            e.commit(body, &ids, &created.id, &created.modified_time, keep).map_err(disk)?;
            report.changed = true;
            drop(e);
            return done(engine, generation, report);
        };

        // With something to send, always start from a fresh download, whatever the cached copy claims to be.
        let need = {
            let e = engine.lock().unwrap();
            (sends(&e) && (e.pending_count() > 0 || e.beat_waiting()))
                || e.cursor.file_id.as_deref() != Some(&meta.id)
                || e.cursor.modified_time.as_deref() != Some(&meta.modified_time)
        };
        if !need {
            return done(engine, generation, report);
        }
        let text = drive.download(token, &meta.id).await?;
        let library = lib::validate(&text).map_err(|code| if code == "newer" { SyncError::Newer } else { SyncError::Invalid })?;
        let upload = {
            let mut e = engine.lock().unwrap();
            if stale(&e) {
                return Ok(report);
            }
            report.changed |= e.cursor.modified_time.as_deref() != Some(&meta.modified_time);
            report.replaced |= e.adopt(&text, library, &meta.id, &meta.modified_time).map_err(disk)?;
            sends(&e).then(|| e.build_upload(now_ms())).flatten()
        };
        let Some((body, ids)) = upload else { return done(engine, generation, report) };
        // Right before the upload: did the site write meanwhile?
        if drive.find(token, FILE_NAME).await?.as_ref() != Some(&meta) {
            continue;
        }
        {
            let mut e = engine.lock().unwrap();
            if stale(&e) || !sends(&e) {
                return Ok(report);
            }
            if !e.still_has(&ids) {
                continue; // deleted while we looked: build the file again
            }
            e.attempt(&body, &ids).map_err(disk)?;
        }
        let updated = drive.update(token, &meta.id, body.to_string()).await?;
        let mut e = engine.lock().unwrap();
        if stale(&e) && e.cursor.file_id.is_none() {
            return Ok(report); // cleared meanwhile: nothing of that sync is written down
        }
        let keep = !stale(&e);
        e.commit(body, &ids, &updated.id, &updated.modified_time, keep).map_err(disk)?;
        report.changed = true;
        drop(e);
        return done(engine, generation, report);
    }
    Err(SyncError::Failed("the file on Drive keeps changing".into()))
}

fn done(engine: &Mutex<Engine>, generation: u64, report: Report) -> Result<Report, SyncError> {
    let mut e = engine.lock().unwrap();
    if e.generation == generation {
        e.cursor.last_sync_at = Some(now_ms());
        e.save_cursor().map_err(disk)?;
    }
    Ok(report)
}
