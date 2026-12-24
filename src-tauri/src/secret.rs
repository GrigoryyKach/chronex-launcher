//! Where the Google refresh token, the Steam key and the Twitch secret are kept. Windows: DPAPI-encrypted files. Linux: the
//! Secret Service; without one nothing is written to disk and the secret lasts until the launcher quits.

use std::path::Path;

pub struct Kind {
    file: &'static str,
    #[cfg_attr(not(target_os = "linux"), allow(dead_code))]
    /// The attribute the Secret Service item is found by.
    application: &'static str,
    #[cfg_attr(not(target_os = "linux"), allow(dead_code))]
    label: &'static str,
}

pub const GOOGLE: Kind = Kind { file: "google-auth.bin", application: "chronex-launcher", label: "Chronex Launcher" };
pub const STEAM: Kind = Kind { file: "steam-key.bin", application: "chronex-launcher-steam", label: "Chronex Launcher Steam key" };
pub const IGDB: Kind = Kind { file: "igdb-secret.bin", application: "chronex-launcher-igdb", label: "Chronex Launcher Twitch secret" };

#[cfg(windows)]
mod os {
    use super::Kind;
    use std::path::Path;
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    use windows::Win32::Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB};

    fn crypt(data: &[u8], protect: bool) -> Option<Vec<u8>> {
        let input = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr().cast_mut() };
        let mut out = CRYPT_INTEGER_BLOB::default();
        unsafe {
            if protect {
                CryptProtectData(&input, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut out).ok()?;
            } else {
                CryptUnprotectData(&input, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut out).ok()?;
            }
            let bytes = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
            LocalFree(Some(HLOCAL(out.pbData.cast())));
            Some(bytes)
        }
    }

    pub async fn load(dir: &Path, kind: &Kind) -> Option<Vec<u8>> {
        crypt(&std::fs::read(dir.join(kind.file)).ok()?, false)
    }

    pub async fn save(dir: &Path, kind: &Kind, secret: &[u8]) {
        if let Some(sealed) = crypt(secret, true) {
            let _ = crate::data::write_atomic(&dir.join(kind.file), &sealed);
        }
    }

    pub async fn clear(dir: &Path, kind: &Kind) {
        let _ = std::fs::remove_file(dir.join(kind.file));
    }
}

#[cfg(target_os = "linux")]
mod os {
    use super::Kind;
    use secret_service::{EncryptionType, SecretService};
    use std::collections::HashMap;
    use std::path::Path;

    /// The data folder is part of the key, so a test copy does not touch the real sign-in.
    fn attributes<'a>(kind: &Kind, dir: &'a str) -> HashMap<&'a str, &'a str> {
        HashMap::from([("application", kind.application), ("folder", dir)])
    }

    async fn read(kind: &Kind, dir: &str) -> Option<Vec<u8>> {
        let service = SecretService::connect(EncryptionType::Dh).await.ok()?;
        let found = service.search_items(attributes(kind, dir)).await.ok()?;
        let item = found.unlocked.into_iter().next()?;
        item.get_secret().await.ok()
    }

    async fn write(kind: &Kind, dir: &str, secret: Option<&[u8]>) -> Option<()> {
        let service = SecretService::connect(EncryptionType::Dh).await.ok()?;
        match secret {
            Some(secret) => {
                let collection = service.get_default_collection().await.ok()?;
                collection.unlock().await.ok()?;
                collection.create_item(kind.label, attributes(kind, dir), secret, true, "text/plain").await.ok()?;
            }
            None => {
                for item in service.search_items(attributes(kind, dir)).await.ok()?.unlocked {
                    item.delete().await.ok()?;
                }
            }
        }
        Some(())
    }

    pub async fn load(dir: &Path, kind: &Kind) -> Option<Vec<u8>> {
        read(kind, &dir.to_string_lossy()).await
    }

    pub async fn save(dir: &Path, kind: &Kind, secret: &[u8]) {
        let _ = write(kind, &dir.to_string_lossy(), Some(secret)).await;
    }

    pub async fn clear(dir: &Path, kind: &Kind) {
        let _ = write(kind, &dir.to_string_lossy(), None).await;
    }
}

#[cfg(not(any(windows, target_os = "linux")))]
mod os {
    use super::Kind;
    use std::path::Path;
    pub async fn load(_: &Path, _: &Kind) -> Option<Vec<u8>> {
        None
    }
    pub async fn save(_: &Path, _: &Kind, _: &[u8]) {}
    pub async fn clear(_: &Path, _: &Kind) {}
}

pub async fn load(dir: &Path, kind: &Kind) -> Option<Vec<u8>> {
    os::load(dir, kind).await
}

pub async fn save(dir: &Path, kind: &Kind, secret: &[u8]) {
    os::save(dir, kind, secret).await
}

pub async fn clear(dir: &Path, kind: &Kind) {
    os::clear(dir, kind).await
}
