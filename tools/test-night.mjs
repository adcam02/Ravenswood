// Runs every night-rules test file (tools/test-night-*.ts): the toolkit and Trouble Brewing, then each edition's
// characters. Run with: node tools/test-night.mjs (or npm run test:night).
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

const files = readdirSync('tools')
  .filter((f) => /^test-night-.*\.ts$/.test(f))
  .sort((a, b) => (a === 'test-night-rules.ts' ? -1 : b === 'test-night-rules.ts' ? 1 : a.localeCompare(b)));
let failed = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', `tools/${f}`], { encoding: 'utf8' });
  const out = `${r.stdout}${r.stderr}`.trim();
  const last = out.split('\n').pop();
  console.log(`${r.status === 0 ? 'ok  ' : 'FAIL'} ${f}: ${last}`);
  if (r.status !== 0) {
    failed++;
    console.log(out.split('\n').filter((l) => l.startsWith('FAIL') || /Error/.test(l)).slice(0, 20).join('\n'));
  }
}
process.exit(failed ? 1 : 0);
