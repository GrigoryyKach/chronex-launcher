//! A copy installed by NIMVORO (https://github.com/GrigoryyKach/nimvoro): the marker next to the exe names
//! it. Such a copy takes its first language from the marker and is updated by NIMVORO, never by its own setup,
//! which would make a second installation. The contract is `docs/ADDING_A_TOOL.md` of NIMVORO.

use crate::engine::Engine;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::Command;

/// The id in NIMVORO's catalog and in `nimvoro.json`.
pub const ID: &str = "chronex-launcher";

fn json(file: &Path) -> Option<Value> {
    serde_json::from_str(std::fs::read_to_string(file).ok()?.trim_start_matches('\u{feff}')).ok()
}

/// `.nimvoro.json` of this program in `dir`.
pub fn marker(dir: &Path) -> Option<Value> {
    json(&dir.join(".nimvoro.json")).filter(|m| m["id"] == ID)
}

/// The marker of the running copy; None: not installed by NIMVORO.
pub fn managed() -> Option<Value> {
    marker(std::env::current_exe().ok()?.parent()?)
}

/// After an update made without NIMVORO: the marker names the version that is there now.
pub fn set_version(dir: Option<&Path>, version: &str) {
    let Some((dir, mut marker)) = dir.and_then(|d| Some((d, marker(d)?))) else { return };
    marker["version"] = version.into();
    let _ = crate::data::write_json(&dir.join(".nimvoro.json"), &marker);
}

/// NIMVORO, as it records itself in `<config>/NIMVORO/launcher.json`, if it is still there.
pub fn launcher(config: &Path) -> Option<PathBuf> {
    let path = PathBuf::from(json(&config.join("NIMVORO").join("launcher.json"))?["path"].as_str()?);
    path.is_file().then_some(path)
}

pub fn installed_launcher() -> Option<PathBuf> {
    launcher(&dirs::config_dir()?)
}

pub fn update_command(launcher: &Path) -> Command {
    let mut command = Command::new(launcher);
    command.args(["--update", ID]);
    command
}

/// The first start takes NIMVORO's language; a choice already saved stays.
pub fn adopt_language(engine: &mut Engine, data: &Path, marker: &Value) {
    if data.join("settings.json").exists() {
        return;
    }
    let Some(language) = marker["language"].as_str() else { return };
    let mut settings = engine.settings.clone();
    settings.language = language.into();
    if settings.valid() {
        let _ = engine.set_settings(settings);
    }
}
