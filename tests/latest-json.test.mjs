import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('latest.json keeps the keys of the bundles and adds the bare programs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cxl-latest-'));
  const files = ['win-x64-update.exe', 'linux-x64-update.AppImage', 'linux-x64-update.deb', 'win-x64-update-portable.exe', 'linux-x64-update-portable'];
  for (const f of files) writeFileSync(join(dir, `Chronex-Launcher-${f}.sig`), `sig of ${f}\n`);
  execFileSync(process.execPath, ['scripts/release-files.mjs', 'latest', dir, 'https://x/d']);
  const { platforms } = JSON.parse(readFileSync(join(dir, 'latest.json'), 'utf8'));
  rmSync(dir, { recursive: true });
  assert.deepEqual(Object.keys(platforms).sort(), ['linux-x86_64', 'linux-x86_64-appimage', 'linux-x86_64-deb', 'linux-x86_64-portable', 'windows-x86_64', 'windows-x86_64-nsis', 'windows-x86_64-portable']);
  assert.equal(platforms['windows-x86_64'].url, 'https://x/d/Chronex-Launcher-win-x64-update.exe');
  assert.deepEqual(platforms['windows-x86_64-portable'], { signature: 'sig of win-x64-update-portable.exe', url: 'https://x/d/Chronex-Launcher-win-x64-update-portable.exe' });
});
