// Release helpers of .github/workflows/release.yml.
//   node scripts/release-files.mjs check [vX.Y.Z]   the three version numbers agree (and match the tag)
//   node scripts/release-files.mjs collect <out>    bundles under fixed names, plus their `-update` copies
//                                                   and the bare program, `-update-portable` (to be signed)
//   node scripts/release-files.mjs latest <dir> <download url of the release>   writes <dir>/latest.json
//   node scripts/release-files.mjs android <dir> <download url of the release>  writes <dir>/android.json for the APK there
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const version = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).version;
const [command, a, b] = process.argv.slice(2);
const fail = message => { console.error(message); process.exit(1); };

// Bundle folder, ending of the bundler's file, fixed name, keys in latest.json.
const BUNDLES = [
  ['nsis', '-setup.exe', 'Chronex-Launcher-win-x64', '-setup.exe', '.exe', ['windows-x86_64-nsis', 'windows-x86_64']],
  ['appimage', '.AppImage', 'Chronex-Launcher-linux-x64', '.AppImage', '.AppImage', ['linux-x86_64-appimage', 'linux-x86_64']],
  ['deb', '.deb', 'Chronex-Launcher-linux-x64', '.deb', '.deb', ['linux-x86_64-deb']],
];
// The bare program, for copies that replace themselves (src-tauri/src/portable.rs): built file, release name, key.
const PORTABLE = [
  ['chronex-launcher.exe', 'Chronex-Launcher-win-x64-update-portable.exe', 'windows-x86_64-portable'],
  ['chronex-launcher', 'Chronex-Launcher-linux-x64-update-portable', 'linux-x86_64-portable'],
];

if (command === 'check') {
  const all = {
    'tauri.conf.json': version,
    'package.json': JSON.parse(readFileSync('package.json', 'utf8')).version,
    'Cargo.toml': readFileSync('src-tauri/Cargo.toml', 'utf8').match(/^version = "(.+)"/m)?.[1],
    ...(a ? { tag: a.replace(/^v/, '') } : {}),
  };
  if (Object.values(all).some(v => v !== version)) fail(`Versions differ: ${JSON.stringify(all)}`);
  console.log(`Version ${version}`);
} else if (command === 'collect') {
  mkdirSync(a, { recursive: true });
  for (const [folder, ending, name, first, update] of BUNDLES) {
    const from = `src-tauri/target/release/bundle/${folder}`;
    if (!existsSync(from)) continue; // the other system's bundle
    const file = readdirSync(from).find(f => f.endsWith(ending) && f.includes(`_${version}_`));
    if (!file) fail(`No ${ending} of ${version} in ${from}`);
    copyFileSync(join(from, file), join(a, name + first));
    // Updates download copies, which the site's download counter leaves out.
    if (existsSync(join(from, `${file}.sig`))) {
      copyFileSync(join(from, file), join(a, `${name}-update${update}`));
      copyFileSync(join(from, `${file}.sig`), join(a, `${name}-update${update}.sig`));
    }
  }
  for (const [built, name] of PORTABLE) {
    const from = `src-tauri/target/release/${built}`;
    if (existsSync(from)) copyFileSync(from, join(a, name));
  }
} else if (command === 'android') {
  // android.json: what the phone reads to update itself (src-tauri/src/release.rs).
  const name = 'Chronex-Launcher-android-arm64.apk';
  const apk = readFileSync(join(a, name));
  // as on the PC, updates fetch a copy of their own: the site's counter leaves it out
  const update = name.replace('.apk', '-update.apk');
  copyFileSync(join(a, name), join(a, update));
  const [major, minor, patch] = version.split('.').map(Number);
  writeFileSync(join(a, 'android.json'), JSON.stringify({ version, versionCode: major * 1000000 + minor * 1000 + patch, url: `${b}/${update}`, size: apk.length, sha256: createHash('sha256').update(apk).digest('hex') }, null, 2));
} else if (command === 'latest') {
  const platforms = {};
  for (const [, , name, , update, keys] of BUNDLES) {
    const file = `${name}-update${update}`;
    if (!existsSync(join(a, `${file}.sig`))) fail(`Missing ${file}.sig`);
    const entry = { signature: readFileSync(join(a, `${file}.sig`), 'utf8').trim(), url: `${b}/${file}` };
    for (const key of keys) platforms[key] = entry;
  }
  for (const [, file, key] of PORTABLE) {
    if (!existsSync(join(a, `${file}.sig`))) fail(`Missing ${file}.sig`);
    platforms[key] = { signature: readFileSync(join(a, `${file}.sig`), 'utf8').trim(), url: `${b}/${file}` };
  }
  writeFileSync(join(a, 'latest.json'), JSON.stringify({ version, pub_date: new Date().toISOString(), platforms }, null, 2));
} else {
  fail('check | collect <out> | latest <dir> <url> | android <dir> <url>');
}
