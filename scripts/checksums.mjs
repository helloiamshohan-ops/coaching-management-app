#!/usr/bin/env node
// Write SHA256SUMS.txt for release artifacts: node scripts/checksums.mjs <dir...>
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
const dirs = process.argv.slice(2);
if (!dirs.length) { console.error('usage: checksums.mjs <dir...>'); process.exit(1); }
const lines = [];
for (const dir of dirs) {
  for (const name of readdirSync(dir).sort()) {
    const file = join(dir, name);
    if (!statSync(file).isFile() || name === 'SHA256SUMS.txt') continue;
    if (!/\.(exe|zip|msi)$/i.test(name)) continue;
    lines.push(`${createHash('sha256').update(readFileSync(file)).digest('hex')}  ${name}`);
  }
}
const out = join(dirs[0], 'SHA256SUMS.txt');
writeFileSync(out, lines.join('\n') + '\n');
console.log(`Wrote ${out} (${lines.length} files)`);
