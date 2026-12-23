//! Where the Google refresh token is kept. Windows: a DPAPI-encrypted file. Linux: the Secret Service;
//! without one nothing is written to disk and the sign-in lasts until the launcher quits.

use std::path::Path;

#[cfg(windows)]
mod os {
    use std::path::Path;
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    use windows::Win32::Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB};

    const FILE: &str = "google-auth.bin";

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

    pub async fn load(dir: &Path) -> Option<Vec<u8>> {
        crypt(&std::fs::read(dir.join(FILE)).ok()?, false)
    }

    pub async fn save(dir: &Path, secret: &[u8]) {
        if let Some(sealed) = crypt(secret, true) {
            let _ = crate::data::write_atomic(&dir.join(FILE), &sealed);
        }
    }

    pub async fn clear(dir: &Path) {
        let _ = std::fs::remove_file(dir.join(FILE));
    }
}

#[cfg(target_os = "linux")]
mod os {
    use secret_service::{EncryptionType, SecretService};
    use std::collections::HashMap;
    use std::path::Path;

    /// The data folder is part of the key, so a test copy does not touch the real sign-in.
    fn attributes(dir: &str) -> HashMap<&str, &str> {
        HashMap::from([("application", "chronex-launcher"), ("folder", dir)])
    }

    async fn read(dir: &str) -> Option<Vec<u8>> {
        let service = SecretService::connect(EncryptionType::Dh).await.ok()?;
        let found = service.search_items(attributes(dir)).await.ok()?;
        let item = found.unlocked.into_iter().next()?;
        item.get_secret().await.ok()
    }

    async fn write(dir: &str, secret: Option<&[u8]>) -> Option<()> {
        let service = SecretService::connect(EncryptionType::Dh).await.ok()?;
        match secret {
            Some(secret) => {
                let collection = service.get_default_collection().await.ok()?;
                collection.unlock().await.ok()?;
                collection.create_item("Chronex Launcher", attributes(dir), secret, true, "text/plain").await.ok()?;
            }
            None => {
                for item in service.search_items(attributes(dir)).await.ok()?.unlocked {
                    item.delete().await.ok()?;
                }
            }
        }
        Some(())
    }

    pub async fn load(dir: &Path) -> Option<Vec<u8>> {
        read(&dir.to_string_lossy()).await
    }

    pub async fn save(dir: &Path, secret: &[u8]) {
        let _ = write(&dir.to_string_lossy(), Some(secret)).await;
    }

    pub async fn clear(dir: &Path) {
        let _ = write(&dir.to_string_lossy(), None).await;
    }
}

#[cfg(not(any(windows, target_os = "linux")))]
mod os {
    use std::path::Path;
    pub async fn load(_: &Path) -> Option<Vec<u8>> {
        None
    }
    pub async fn save(_: &Path, _: &[u8]) {}
    pub async fn clear(_: &Path) {}
}

pub async fn load(dir: &Path) -> Option<Vec<u8>> {
    os::load(dir).await
}

pub async fn save(dir: &Path, secret: &[u8]) {
    os::save(dir, secret).await
}

pub async fn clear(dir: &Path) {
    os::clear(dir).await
}
