// The repository's address lives here and nowhere else: the build and the download counter read it.
export const REPO = 'GrigoryyKach/chronex-launcher';
export const AUTHOR = 'https://donatello.to/MicsGame';

// The files of a first install. Updates fetch their own `-update` copies, so these count first installs only.
// The phone app: put the release file's name here (for example 'Chronex-Launcher-android.apk') and the site
// gets its button, its link and its row on the counter. Until then the built site does not mention it.
export const ANDROID = null;

export const FILES = {
  win: 'Chronex-Launcher-win-x64-setup.exe',
  appimage: 'Chronex-Launcher-linux-x64.AppImage',
  deb: 'Chronex-Launcher-linux-x64.deb',
  ...(ANDROID && { android: ANDROID }),
};
