// The repository's address lives here and nowhere else: the build and the download counter read it.
export const REPO = 'GrigoryyKach/chronex-launcher';
export const AUTHOR = 'https://donatello.to/MicsGame';
export const WEBSITE = 'https://mychronex.vercel.app';

// The files of a first install. Updates fetch their own `-update` copies, so these count first installs only.
export const FILES = {
  win: 'Chronex-Launcher-win-x64-setup.exe',
  appimage: 'Chronex-Launcher-linux-x64.AppImage',
  deb: 'Chronex-Launcher-linux-x64.deb',
};
