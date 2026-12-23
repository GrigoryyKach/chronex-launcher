# Chronex Launcher

A small desktop companion to the [Chronex](https://mychronex.vercel.app) website. Bind a launch file to a game:
**Play** starts the game and its timer together, and closing the game stops the timer and records the session.
The website stays as it is; both work with the same backup file in your Google Drive.

Test version 0.1. Windows and Linux (x86_64). Tauri 2: the logic is in Rust, the interface in TypeScript.

Not in 0.1: searching for installed games, statistics, achievements, editing or deleting games, themes, session
notes, self-update, an installer.

## Build

Needs Node 22, Rust (stable) and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

```sh
npm ci
npx tauri dev                 # run while developing
npm run app                   # build and copy the program into release/
npm run test:ui
cargo test --manifest-path src-tauri/Cargo.toml   # needs dist/ (npm run build)
```

On Windows with the GNU toolchain the exe needs `WebView2Loader.dll` next to it (`npm run app` copies both).

## Google keys

Sync needs an OAuth client of type "Desktop app" with the Drive API enabled (the same Google Cloud project as
the website, so both see the same `appDataFolder`).

Copy `.env.example` to `.env.local` in the project root (the file name must be exactly `.env.local`), fill in the
two variables and build again with `npm run app`:

```sh
GOOGLE_DESKTOP_CLIENT_ID=
GOOGLE_DESKTOP_CLIENT_SECRET=
```

Environment variables with the same names work too and win over the file. The keys are baked into the program at
build time. Every `.env*` file except the empty example is ignored by git. Without the keys everything works
except sync.

## Data

`%APPDATA%\ChronexLauncher` on Windows, `~/.config/ChronexLauncher` on Linux.
The variable `CHRONEX_LAUNCHER_DATA_DIR` replaces the folder.

| File | Contents |
|---|---|
| `library.json` | the last backup file from Drive or an import, unchanged |
| `ops.json` | the launcher's own changes (sessions, added games) |
| `sync.json` | which version of the Drive file `library.json` is |
| `snapshots/` | the last 20 backup files seen; the website can import any of them |
| `launch.json` | launch files bound to games (of this computer only) |
| `watch.json` | the running timer and the watched game |
| `settings.json`, `window.json` | settings and window position |
| `google-auth.bin` | the refresh token, encrypted with DPAPI (Linux: the Secret Service) |

A broken file is renamed to `*.broken-<time>`, never silently overwritten.

## How sync works

The website writes `chronex-backup.json` as a whole, so the launcher never sends an old copy over a newer one.

1. Its changes are operations in `ops.json`. What you see is `library.json` plus the operations not sent yet.
2. It reads the file's metadata. If the file changed, or there is something to send, it downloads the file and
   keeps it as it is in `snapshots/`.
3. It adds its operations to the downloaded file (repeating this is harmless: everything goes by id). Fields it
   does not know are left alone.
4. Right before uploading it looks at the modification time again and starts over if it moved (up to 3 times).
   Drive has no conditional upload, so a write landing in the fraction of a second after that check would be lost;
   the next sync notices it (see below).
5. If something the launcher sent is no longer in the file (the website saved its own copy over it, or you
   deleted it there), the launcher asks: add it back or leave it out.

A file of a newer backup version, or one that cannot be read, is never written. A file that was there and is gone
(deleted on the website) is not created again on its own: only **Sync now** uploads the library there. While Drive
is connected the library comes from there, so opening a backup file is off.

It syncs at start, 5 seconds after a change, on focus (after 5 minutes), every 15 minutes and on demand.

## Support the author

[donatello.to/MicsGame](https://donatello.to/MicsGame)
