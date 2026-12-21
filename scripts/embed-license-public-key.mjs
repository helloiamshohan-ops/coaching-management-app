#!/usr/bin/env node
// Embed production Ed25519 public key into src/main/licensing.ts at CI build
// time from MERQO_CM_LICENSE_PUBLIC_KEY_PEM. Never commit the result; the
// private key stays with Shohan Khan in the License Generator only.
import { createPublicKey } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const fail = (m) => { console.error(`embed-license-public-key: ${m}`); process.exit(1); };
let pem = (process.env.MERQO_CM_LICENSE_PUBLIC_KEY_PEM ?? '').trim().replace(/\\n/g, '\n');
if (!pem) fail('MERQO_CM_LICENSE_PUBLIC_KEY_PEM is not set. Refusing to build a release with the development key.');
if (!pem.includes('-----BEGIN PUBLIC KEY-----') || !pem.includes('-----END PUBLIC KEY-----')) {
  fail('MERQO_CM_LICENSE_PUBLIC_KEY_PEM does not look like a PEM public key.');
}
try {
  const key = createPublicKey(pem);
  if (key.asymmetricKeyType !== 'ed25519') fail(`Expected Ed25519 public key, got "${key.asymmetricKeyType}".`);
} catch (err) { if (process.exitCode) throw err; fail(`Public key PEM could not be parsed: ${err.message}`); }
pem = `${pem}\n`;
const target = resolve(process.argv[2] ??
  resolve(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'main', 'licensing.ts'));
const source = readFileSync(target, 'utf8');
// Only EMBEDDED_PUBLIC_KEY_PEM is replaced; DEVELOPMENT_PUBLIC_KEY_PEM must
// stay in the file so isUsingDevelopmentPublicKey() can compare against it
// after embedding (D-18).
const devPattern = /const DEVELOPMENT_PUBLIC_KEY_PEM = `(-----BEGIN PUBLIC KEY-----[\s\S]*?-----END PUBLIC KEY-----)\r?\n?`;/;
const devMatch = source.match(devPattern);
if (!devMatch) fail(`Could not find DEVELOPMENT_PUBLIC_KEY_PEM in ${target}; licensing layout changed.`);
if (devMatch[1].trim() === pem.trim()) {
  fail('MERQO_CM_LICENSE_PUBLIC_KEY_PEM is the development key itself. Refusing to embed it as the production key.');
}
const pattern = /(const EMBEDDED_PUBLIC_KEY_PEM = `)-----BEGIN PUBLIC KEY-----[\s\S]*?-----END PUBLIC KEY-----\r?\n?(`;)/;
const match = source.match(pattern);
if (!match) fail(`Could not find EMBEDDED_PUBLIC_KEY_PEM in ${target}; licensing layout changed.`);
const oldPem = match[0].slice(match[1].length, -match[2].length);
if (oldPem.trim() === pem.trim()) { console.log('Production public key already embedded; nothing to do.'); process.exit(0); }
const updated = source.replace(pattern, `$1${pem}$2`);
if (!updated.includes(pem.trim())) fail('Production public key not present after replacement.');
if (!updated.includes(devMatch[1].trim())) fail('Development key reference was lost; dev-key detection would break.');
const embeddedAfter = updated.match(pattern);
if (!embeddedAfter || embeddedAfter[0].includes(devMatch[1].trim())) {
  fail('Embedded key still equals the development key after replacement.');
}
writeFileSync(target, updated);
console.log(`Embedded production license public key into ${target} (do not commit)`);
