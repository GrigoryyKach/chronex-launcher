// `npm run android`: builds the APK and copies it into release/.
//   npm run android                        debug, arm64 (phones)
//   npm run android -- --release           release
//   npm run android -- --target x86_64     for the emulator
// `tauri android build` wants a symlink into jniLibs, which Windows gives only with Developer Mode on;
// so the library is built with cargo and the NDK's linker, copied, and Gradle does the rest.
// Uses JAVA_HOME, ANDROID_HOME, NDK_HOME, ... if set, else the folders under C:\Android.
import { execFileSync, execSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
process.chdir(root);

const win = process.platform === 'win32';
const env = process.env;
if (win) {
  env.JAVA_HOME ||= 'C:\\Android\\jdk17';
  env.ANDROID_HOME ||= 'C:\\Android\\sdk';
  env.NDK_HOME ||= 'C:\\Android\\sdk\\ndk\\28.2.13676358';
  env.ANDROID_USER_HOME ||= 'C:\\Android\\user';
  env.GRADLE_USER_HOME ||= 'C:\\Android\\gradle';
}
for (const name of ['JAVA_HOME', 'ANDROID_HOME', 'NDK_HOME']) {
  if (!env[name]) throw new Error(`${name} is not set`);
}

const args = process.argv.slice(2);
const release = args.includes('--release');
const target = args.includes('--target') ? args[args.indexOf('--target') + 1] : 'aarch64';
const abi = { aarch64: 'arm64-v8a', x86_64: 'x86_64' }[target];
if (!abi) throw new Error('--target: aarch64 or x86_64');
const flavor = target === 'aarch64' ? 'arm64' : 'x86_64';
const profile = release ? 'release' : 'debug';
const triple = `${target}-linux-android`;

const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
const project = join(root, 'src-tauri', 'gen', 'android');
const app = join(project, 'app');
const PACKAGE = 'com.grigoryykach.chronex_launcher';

// The page first: the library embeds it.
execSync('npm run build', { stdio: 'inherit' });

// What the Tauri CLI would have written for Gradle.
const [major, minor, patch] = config.version.split('.').map(Number);
writeFileSync(join(app, 'tauri.properties'), `tauri.android.versionName=${config.version}\ntauri.android.versionCode=${major * 1000000 + minor * 1000 + patch}\n`);
mkdirSync(join(app, 'src', 'main', 'assets'), { recursive: true });
writeFileSync(join(app, 'src', 'main', 'assets', 'tauri.conf.json'), JSON.stringify(config));
const generated = join(app, 'src', 'main', 'java', ...PACKAGE.split('.'), 'generated');
mkdirSync(generated, { recursive: true });

const bin = join(env.NDK_HOME, 'toolchains', 'llvm', 'prebuilt', win ? 'windows-x86_64' : 'linux-x86_64', 'bin');
const clang = join(bin, `${triple}26-clang${win ? '.cmd' : ''}`); // 26: the oldest Android we run on
const upper = triple.toUpperCase().replaceAll('-', '_');
execFileSync('cargo', ['rustc', '--manifest-path', 'src-tauri/Cargo.toml', '--lib', '--crate-type', 'cdylib', '--target', triple, '--features', 'tauri/custom-protocol', ...(release ? ['--release'] : [])], {
  stdio: 'inherit',
  env: {
    ...env,
    PATH: bin + delimiter + env.PATH,
    // A debug library with symbols is 200 MB of APK.
    CARGO_PROFILE_DEV_STRIP: 'symbols',
    [`CARGO_TARGET_${upper}_LINKER`]: clang,
    [`CC_${target}_linux_android`]: clang,
    [`AR_${target}_linux_android`]: join(bin, `llvm-ar${win ? '.exe' : ''}`),
    // tauri, wry and their build scripts write Kotlin and Gradle files for this project.
    TAURI_ANDROID_PROJECT_PATH: project,
    TAURI_ANDROID_PACKAGE_UNESCAPED: PACKAGE,
    WRY_ANDROID_PACKAGE: PACKAGE,
    WRY_ANDROID_LIBRARY: 'chronex_launcher_lib',
    WRY_ANDROID_KOTLIN_FILES_OUT_DIR: generated,
  },
});

const jni = join(app, 'src', 'main', 'jniLibs');
rmSync(jni, { recursive: true, force: true }); // only the ABI that is built goes into the APK
mkdirSync(join(jni, abi), { recursive: true });
const so = 'libchronex_launcher_lib.so';
copyFileSync(join('src-tauri', 'target', triple, profile, so), join(jni, abi, so));

// Gradle rewrites an APK in place and leaves what was in it before as dead weight.
rmSync(join(app, 'build', 'outputs', 'apk'), { recursive: true, force: true });
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const variant = `${cap(flavor)}${cap(profile)}`;
execSync(`"${join(project, win ? 'gradlew.bat' : 'gradlew')}" assemble${variant} -x rustBuild${variant} --console=plain`, { cwd: project, stdio: 'inherit' });

const name = release && existsSync(join(project, 'keystore.properties')) ? `app-${flavor}-release.apk` : `app-${flavor}-${profile}.apk`;
const apk = join(app, 'build', 'outputs', 'apk', flavor, profile, name);
mkdirSync('release', { recursive: true });
const out = `release/chronex-launcher-${config.version}-${abi}${release ? '' : '-debug'}.apk`;
copyFileSync(apk, out);
console.log(`Ready: ${out} (${(statSync(out).size / 1048576).toFixed(1)} MB)`);
if (release) console.log(`Signed with: ${existsSync(join(project, 'keystore.properties')) ? 'the release key' : 'the DEBUG key (for trying only, never publish it)'}`);
