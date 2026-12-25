// The repository's address lives here and nowhere else: the build and the download counter read it.
export const REPO = 'GrigoryyKach/chronex-launcher';
// Where the site is published: every absolute address (canonical, previews, sitemap) is built from it.
export const SITE = 'https://grigoryykach.github.io/chronex/';
// The token of Google Search Console's "HTML tag" check; while empty there is no tag.
export const GOOGLE_VERIFY = '';
export const AUTHOR = 'https://donatello.to/MicsGame';

// The files whose downloads are counted. The self-updates fetch their own `-update` copies, which are not.
// The phone app, named as in release.yml and scripts/release-files.mjs: it gives the site its button, its
// link and its row on the counter. With null the built site does not mention a phone.
export const ANDROID = 'Chronex-Launcher-android-arm64.apk';

export const FILES = {
  win: 'Chronex-Launcher-win-x64-setup.exe',
  appimage: 'Chronex-Launcher-linux-x64.AppImage',
  deb: 'Chronex-Launcher-linux-x64.deb',
  ...(ANDROID && { android: ANDROID }),
  // NIMVORO's archives: counted, but the site has no button for them
  zip: 'Chronex-Launcher-win-x64.zip',
  tar: 'Chronex-Launcher-linux-x64.tar.gz',
};
