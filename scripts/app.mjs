// `npm run app`: builds the program and copies it into release/. Google keys, if any, come from .env.local.
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
execSync('npx tauri build --no-bundle', { stdio: 'inherit' });

mkdirSync('release', { recursive: true });
const exe = process.platform === 'win32' ? 'chronex-launcher.exe' : 'chronex-launcher';
// WebView2Loader.dll exists only for the GNU toolchain; MSVC links it in.
for (const file of [exe, 'WebView2Loader.dll']) {
  const from = `src-tauri/target/release/${file}`;
  if (existsSync(from)) copyFileSync(from, `release/${file}`);
}
console.log(`Ready: release/${exe}`);
