//! Chronex Launcher: starts a game together with its Chronex timer.
//!
//! - `engine`  - the state and everything that changes it (no window, no network);
//! - `library` - the site's backup file and the launcher's operations on it;
//! - `steam`   - the owned games of a Steam account compared with the library;
//! - `igdb`, `beat` - time to beat: asked from IGDB, kept in the file and beside it;
//! - `sync`, `auth`, `secret` - Google Drive without overwriting what the site saved;
//! - `scan`    - finding games in the user's folders;
//! - `update`  - a newer release on GitHub: checked, downloaded, installed;
//! - `folder`, `launch`, `procs`, `watch` - starting a game and noticing that it closed;
//! - `shell`   - commands, window and tray.
//!
//! Errors returned to the page are codes; the page translates them.

pub mod achievements;
pub mod auth;
pub mod autostart;
pub mod beat;
pub mod data;
pub mod engine;
pub mod folder;
pub mod igdb;
pub mod launch;
pub mod level;
pub mod library;
pub mod procs;
pub mod recap;
pub mod scan;
pub mod secret;
mod shell;
pub mod stats;
pub mod steam;
pub mod sync;
mod update;
pub mod watch;

pub use shell::run;
