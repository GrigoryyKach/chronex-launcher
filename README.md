# Chronex Launcher

A small desktop companion to the [Chronex](https://mychronex.vercel.app) website. Bind a launch file to a game:
**Play** starts the game and its timer together, and closing the game stops the timer and records the session.
It opens on a dashboard (games, hours, money, a map of the days), the streak sits in the top bar, and every game has its own page where the status,
title, cover and rating can be changed.

Test version 0.9.12. Windows and Linux (x86_64), and a phone app for Android 8 or newer (arm64). Tauri 2: the
logic is in Rust, the interface in TypeScript.

The launcher stands on its own: the website is not needed. The two only share the backup file in your Google Drive.

## Updates

The launcher updates itself, however it was installed. When a newer release is on GitHub, a notice in the lower left corner offers it: **Update** downloads it, checks its signature, installs it and opens the launcher again; **Later** puts the notice away until the next launch. While a game or a timer runs, the update waits. **Settings > About > Check for updates** asks at any time.

| Installed by | What Update does |
|---|---|
| Windows setup, AppImage, deb | installs the new setup or package (the deb asks for the administrator password) |
| zip or tar.gz unpacked by hand | replaces the program file where it is |
| NIMVORO | hands the update to NIMVORO; if NIMVORO is gone, replaces the program file where it is |

Only a copy in a folder that cannot be written to offers **Download** instead, which opens the release's page. Phones: see below.

## Phone app

The same library on Android: dashboard, library with its filters, game pages with a timer (also in the notification), achievements, Year in review, the random pick. It does not start games.

**Sign-in.** Google sign-in goes through Play services, so the phone needs them, and no secret is built into the APK. The Google Cloud project needs an OAuth client of type "Android": package `com.grigoryykach.chronex_launcher` and the SHA-1 of the key that signs the APK (one client per key: the debug key and the release key differ).

**Updates.** At start and on return (at most every 6 hours) it reads `android.json` of the newest release. **Update** streams the APK straight into Android's installer, so no file is left on the phone, and checks its SHA-256 and signature. The first time Android asks to allow installing from this source. While the timer runs, the update waits.

**Build.** Needs JDK 17, the Android SDK with NDK 28.2 and the Rust target `aarch64-linux-android`. `JAVA_HOME`, `ANDROID_HOME` and `NDK_HOME` point at them (on Windows the folders under `C:\Android` are the default).

```sh
npm run android                        # debug APK for phones, into release/
npm run android -- --release           # release; signed with the debug key unless keystore.properties exists
npm run android -- --target x86_64     # for the emulator
```

A release key is described by `src-tauri/gen/android/keystore.properties` (never committed): `storeFile`, `keyAlias`, `password` (of the store and of the key, the same). An installed app can only be updated by an APK of the same key: keep it, and before moving from a test build to a release build save a backup file, because the old app has to be removed.

## Installed through NIMVORO

[NIMVORO](https://github.com/GrigoryyKach/nimvoro) lists the launcher from `nimvoro.json` and installs `Chronex-Launcher-win-x64.zip` or `Chronex-Launcher-linux-x64.tar.gz` of the newest release. Such a copy has `.nimvoro.json` next to the program: it starts in NIMVORO's language (until another is chosen), and **Update** hands the update to NIMVORO instead of running the setup, so there are never two installations. When NIMVORO has been removed, the copy updates itself (see [Updates](#updates)).

## Releasing a version

Once: make a signing key with `npx tauri signer generate -w <file outside the repository>`. Put the public key into `plugins.updater.pubkey` of `src-tauri/tauri.conf.json`; put the private key and its password into the repository secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Keep the private key: without it installed copies cannot be updated any more. While `pubkey` is empty, a build has updates switched off.

For the phone the repository needs three more secrets: `ANDROID_KEYSTORE_BASE64` (the keystore file in Base64), `ANDROID_KEYSTORE_PASSWORD` and `ANDROID_KEY_ALIAS`. Without them a release has no APK.

Each release: set the same version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`, commit, push, then push the tag `vX.Y.Z`. The Release workflow builds the Windows setup, the AppImage, the deb and the APK, and publishes them with `latest.json` and `android.json`. Self-updates (PC and phone) download the `-update` copies, which the site's download counter leaves out; a copy that replaces its own program takes `-update-portable`, the bare program, signed by the workflow with the same key.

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

## Website

`site/` is the landing page and the downloads page, in English, Russian and Ukrainian: static files, built with Vite, with relative paths, so any folder of any host will do (GitHub Pages included).

```sh
npm run site          # build into site/dist and serve it on http://localhost:4321/
node site/build.mjs   # build only; OUT=<folder> builds elsewhere, PORT=<port> with --serve changes the port
node --test site/tests/*.test.mjs
```

`site/config.mjs` holds the repository's address, the donation link, `ANDROID` (the phone app's file) and the names of the files whose downloads are counted: the installers, the APK and NIMVORO's two archives (an update made by NIMVORO downloads an archive, so it is counted too). The texts are in `site/texts.mjs`. The screenshots are taken from the launcher's mock library by `site/tools/shots.mjs` (instructions at its top): real games and covers, listed in `site/tools/games.mjs`, over invented history. Only the finished pictures are in the repository.

`downloads.html` reads `downloads.json` from the branch `stats`, which `.github/workflows/downloads.yml` writes once a day: GitHub keeps only a total per file, so this file is the history. Open `downloads.html?demo` to see the page with invented numbers. GitHub switches scheduled workflows off after 60 days without activity in the repository; enable it again on the Actions tab (the totals stay right, the days in between are missing).

The site is published at `https://grigoryykach.github.io/chronex/`, inside the author's site repository: there `python tools/chronex.py` builds it from this checkout and replaces the `chronex/` folder.

- The address is one constant, `SITE` in `site/config.mjs`: canonical links, language alternates, social previews, structured data and `sitemap.xml` are built from it.
- `GOOGLE_VERIFY` in the same file takes the token of Google Search Console; while empty, no tag is written.
- The guides are in `site/guides.mjs`. Facts about other programs come from their official pages; update `CHECKED` when you read them again.
- The preview pictures of shared links (`site/public/og/`) are made by `node site/tools/og.mjs` (needs ffmpeg and Edge); run it after new screenshots.

## Google keys

Sync needs an OAuth client of type "Desktop app" with the Drive API enabled (the same Google Cloud project as
the website, so both see the same `appDataFolder`).

Copy `.env.example` to `.env.local` in the project root (the file name must be exactly `.env.local`), fill in the
two variables and build again with `npm run app`. It passes them to the build as environment variables, so a
changed or copied file is always noticed (a plain `cargo build` only looks at the file's date), and ends with
`Google keys: yes` or `no`.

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
| `ops.json` | the launcher's own changes (sessions, added games, edits, deletions) |
| `sync.json` | which version of the Drive file `library.json` is |
| `snapshots/` | the last 20 backup files seen; the website can import any of them |
| `launch.json` | launch files bound to games (of this computer only) |
| `watch.json` | the running timer and the watched game |
| `settings.json`, `window.json` | settings and window position |
| `profile.json` | the nickname, avatar and banner of the profile page |
| `achievements.json` | what has been earned, and when (see [Achievements](#achievements)) |
| `level.json` | the last level shown (see [Level](#level)) |
| `google-auth.bin` | the refresh token, encrypted with DPAPI (Linux: the Secret Service) |

A cover picked from a file is stored inside the backup file as a small picture, so the website shows it too.

**Delete library from this computer** (Settings) signs out of Google and removes the library, the changes not
sent yet and the sync state. A copy of the library with those changes goes to `snapshots/` first. The file on
Drive, the settings and the launch files stay: after signing in or importing again the games are ready to start.

A broken file is renamed to `*.broken-<time>`, never silently overwritten.

## Settings

Tabs in a sidebar: General (language, currency, closing the window), Games and timer, Appearance, Sound, Integrations,
Sync and data, About. The search field above them looks through every tab, by the words shown and by synonyms. The currency is
the library's own, so it changes on the website too; the sums are not converted. Starting with the system (straight into the tray) and hiding the launcher when a game or a
timer starts are off by default; switched on, it goes to the tray or to the taskbar.

Six dark themes: Chronex (the default), Onyx, Ember, Aurora, Sakura, Synthwave. A theme is a set of the colour tokens
in `src/tokens.css`; the mark, Done, Dropped, platinum, the rarities and the streak's flame and ice stay the same.
`tests/themes.test.ts` checks the contrast of each.

## Steam import and the backup file

Settings, Integrations, the Steam page. Enter your Steam ID and a Web API key, side by side (the links there lead to both); the key is kept
encrypted on this computer and is sent to Steam only. The list shows the games whose hours differ and the new ones,
32 to a page: choose what to take, give each a status or one for all, and put unwanted ones on the blocklist (a window of its own). Profile
privacy "Game details" must be Public. Settings, Sync and data saves the backup file to Downloads.

## Discord status

Settings, Integrations, the Discord page: **Show the game in Discord**, off by default, on the computer only (Windows and
Linux). While a timer runs, the card in Discord shows the game, its hours, the days of your streak and the time of the
session; with the launcher open and no game, the streak only; with the launcher in the tray, nothing. The card has one
button, to the launcher's site in your language (Discord shows it to others, not to you).

What leaves the launcher when it is on: the game's title, its cover link (only an `https` address; a picture stored in the
library is never sent), the hours, the streak, the time the timer started and the process id. It goes to the Discord app on
this computer over its local channel, and Discord shows it to others by your activity privacy settings. Notes, your
nickname, e-mail, paths and ids are not sent. If Discord is closed, the launcher looks for it every 15 seconds.

For debug builds, `CHRONEX_LAUNCHER_DISCORD_ID` replaces the application id and `CHRONEX_LAUNCHER_DISCORD_PIPE` the
channel; a copy with `CHRONEX_LAUNCHER_DATA_DIR` opens no channel but that one.

## A game's page, notes and the editor

The page has four cards (today, this week, the average session and the number of sessions), the last note and the
history by year. The fourth card opens a window with every session by month, where one can be deleted or given a note
(up to 1000 characters). Session notes can also be added from the right-click menu of a session anywhere. Asking for a
note after a session is off by default (Settings, Games and timer).

Edit opens the game editor: General (title, cover, Steam App ID, price), Progress (hours, rating, dates) and Activities
(years and months with status, platforms, last played and platinum). Only what was changed is written.

A game without a picture, or with one that does not open, shows the tilted Chronex mark.

## Games in folders

Add the folders your games are in (Settings > Game and timer) and press the button left of the streak: the
launcher lists the launch files not linked yet, and each can be linked to a game of the library or added as a
new one. Uninstallers, redistributables and other tools are hidden until asked for.

## Library filters

On top of the status tabs: year (all of them by default), platforms (any of the chosen), price (free or paid) and
platinum, all at once. With a year or platforms chosen, a game's status, replay and platinum come from those months
alone, as on the website. A past year sorted by last launch follows the dates within that year. A game's page shows its price and the cost of an hour.

## Time to beat

A game's page shows how long the story, the story with extras and everything take, from IGDB, and how far the played
hours are. It needs your own free Twitch application: the IGDB page of Settings, Integrations has the three steps and takes the Client
ID and Client Secret (kept encrypted on this computer, sent to Twitch only). Games are searched in the background by
Steam ID or exact title; a wrong or missing one is chosen by hand. The times are kept in the library and its backup
file, so they are shown without a connection too.

## Releases

**Releases** is the other half of the library (the **My games | Releases** switch, on the computer and the phone). It shows what comes out in the next three months, and what came out in the last week: covers by month, the day (or the month, when no day is announced yet) and the platforms. Pressing a game asks whether to add it to the library; a game the library has already is marked and opens its page.

The data is [IGDB](https://www.igdb.com)'s. The launcher does not ask IGDB and needs no keys for this page: `.github/workflows/upcoming.yml` collects the list once a day (`tools/upcoming.mjs`: up to 120 of the most awaited games) and publishes it as `upcoming.json` in the branch `upcoming`. The launcher reads that file only when the page is opened, at most every six hours, and keeps a copy to show without a network.

The workflow needs a [Twitch application](https://api-docs.igdb.com/#getting-started) in the repository secrets; without them it does nothing and the page says the list is not available yet:

```sh
gh secret set TWITCH_CLIENT_ID
gh secret set TWITCH_CLIENT_SECRET
```

GitHub switches scheduled workflows off after 60 days without activity in the repository; enable it again on the Actions tab.

## Streak

The flame in the top bar shows the days in a row, as on the website: a day counts from 30 minutes of play, and every
7 days of a streak give a freeze day, which covers a missed one by itself. Pressing it opens a calendar by month.

## Level

The level is counted from the sessions of the library and is never written into the backup file: the same library
gives the same level on every computer, and a deleted session takes its experience back.

A session of `h` hours (12 at most are counted) is worth `800 · h · (1 + 0.5 · min(h, 4) / 4)` points, so an hour
in a long session counts for more. A level is 1000 XP, and at level `L` a point gives
`1000 / (1000 + 550 · (L − 1) + 7.5 · (L − 1)²)` XP, so every level is harder than the one before. With 2-hour
sessions level 10 takes about 30 hours, level 25 about 210, level 50 about 980, level 100 about 5200, level 150
about 14 400.

## Finishing a game

The first time a game is set to Done in the launcher, a window celebrates it: the cover, the date and, where they are
known, the first launch, the hours, the sessions, the average session and the days it took. The hours include the
ones added by hand; the average is of sessions only. Finishing it again, Done set on the website and an import show
nothing.

## Achievements

Twenty-five themes, with every step as an achievement of its own: 136 in five rarities, with their own tab. Sixteen
are the website's, with its thresholds and formulas. Nine are the launcher's own: sessions with a note, early
starts, different games in one day, hours in one game, returns after half a year, games rated 10 out of 10, weekends
played on both days, New Year's Eves and calendar months (in any order) played every day without a freeze day. What is earned stays earned after a session or a game is
deleted. A new one is told by a card in the corner of the window, after any window that is open; more than three at
once are told as one. Nothing is written to the backup file: the website keeps its own list.

## Sounds

The card pack, the level window, the finished-game window and new achievements have sounds; nothing else does. They are synthesized by `scripts/sounds.py`
(numpy, encoded to Ogg Vorbis with ffmpeg; the same script gives the same files), so there are no recordings and no
licences involved. The files are in `public/sounds/`; run the script again after changing it or the timing of an
animation. The switch and the volume are in Settings (the pack window has the switch too). Nothing plays while the
window is hidden or minimized, and with reduced motion only the card's snap and chord are left.

The level window can open on its own after a game. The web view is allowed to play without a click by default
(wry adds `--autoplay-policy=no-user-gesture-required` on Windows and the matching policy on Linux), so do not set
`additionalBrowserArgs` without repeating it.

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

### Edits of a game

The fields of the editor and the status are written field by field into the freshly downloaded file. A field changed on
the website after you changed it here keeps the website's value. A status is that of the current month, as on the
website; the status buttons never rewrite past months (the editor's Activities tab does). A game finished in an earlier month stays Done for the website: Playing
starts a new playthrough, Done counts it as finished again this month (its first finish date stays), Dropped gives
the new playthrough up, and Plans is not offered. An edit of a
game deleted on the website is dropped. Once sent, an edit is forgotten: if the website later saves its own copy
over it, the launcher cannot tell that from a change made there and does not ask.

### Deleting a game or a session

Both work like on the website: a session takes its hours and last played date with it, a game goes with its
months and sessions (the files of the game itself are not touched). A session or a game that never left this
computer simply disappears from the launcher's changes. If the downloaded file has a session of a deleted game
that was not known here (played on another device), the game is kept, its launch file stays bound and the
launcher says so; the changes of that game which were still unsent are sent after all (sessions deleted one by
one stay deleted). A copy
of the library goes to `snapshots/` before a game is deleted. Once sent, a deletion is forgotten: if the website
later saves its own older copy, what was deleted comes back. Loading a backup file that still has a deleted
item, before the deletion is sent, takes the deletion back.

A file of a newer backup version, or one that cannot be read, is never written. A file that was there and is gone
(deleted on the website) is not created again on its own: only **Sync now** uploads the library there. While Drive
is connected the library comes from there, so opening a backup file is off.

It syncs at start, 5 seconds after a change, on focus (after 5 minutes), every 15 minutes and on demand. With
**Back up automatically** switched off (Settings, Sync and data; on by default) none of these send anything: newer
data is still fetched, changes wait on the computer and only **Sync now** sends them.

### The profile

The nickname, avatar and banner go to a second file in the same folder of Drive, `chronex-profile.json`: the website
rewrites the backup file from its own fields, so they would be lost inside it. The newer save wins as a whole, it is
sent like the rest (only **Sync now** with automatic backup off), and another Google account keeps a profile of its
own. A trouble with this file never fails the sync of the library.

## Support the author

[donatello.to/MicsGame](https://donatello.to/MicsGame)
