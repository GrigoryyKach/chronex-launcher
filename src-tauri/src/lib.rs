//! Chronex Launcher: starts a game together with its Chronex timer.
//!
//! - `engine`  - the state and everything that changes it (no window, no network);
//! - `library` - the site's backup file and the launcher's operations on it;
//! - `profile` - the name and pictures of the player and the numbers of all time;
//! - `steam`   - the owned games of a Steam account compared with the library;
//! - `igdb`, `beat` - time to beat: asked from IGDB, kept in the file and beside it;
//! - `sync`, `auth`, `secret` - Google Drive without overwriting what the site saved;
//! - `scan`    - finding games in the user's folders;
//! - `update`  - a newer release on GitHub: checked, downloaded, installed;
//! - `nimvoro` - what differs in a copy that NIMVORO installed;
//! - `portable` - a copy no setup made replaces its own program;
//! - `upcoming` - the coming releases, a file collected once a day and kept beside the data;
//! - `folder`, `launch`, `procs`, `watch` - starting a game and noticing that it closed;
//! - `discord` - the game and the streak in the Discord status (the computer only, off by default);
//! - `shell`   - commands, window and tray;
//! - `phone`, `phone_auth`, `update_android` - what Android has instead: the bridge to the Kotlin plugin
//!   (sign-in, files, the timer's notification), Google sign-in and the check for a new release.
//!
//! Errors returned to the page are codes; the page translates them.

pub mod achievements;
pub mod auth;
pub mod autostart;
pub mod beat;
pub mod data;
#[cfg(desktop)]
pub mod discord;
pub mod engine;
pub mod folder;
pub mod igdb;
pub mod launch;
pub mod level;
pub mod library;
pub mod nimvoro;
#[cfg(target_os = "android")]
mod phone;
pub mod phone_auth;
pub mod portable;
pub mod procs;
pub mod profile;
pub mod release;
pub mod recap;
pub mod scan;
pub mod secret;
mod shell;
pub mod stats;
pub mod steam;
pub mod sync;
pub mod upcoming;
#[cfg_attr(target_os = "android", path = "update_android.rs")]
mod update;
pub mod watch;

pub use shell::run as start;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    start();
}
