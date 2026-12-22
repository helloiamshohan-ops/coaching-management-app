/**
 * MERQO Coaching Management Suite — offline device licensing (Electron-free, Node crypto only).
 *
 * License format:  MERQCM1.<base64url(canonical-JSON payload)>.<base64url(Ed25519 signature)>
 * The signature is Ed25519 over the canonical JSON bytes of the payload.
 * The main application embeds ONLY the public verification key. The private
 * signing key lives exclusively with the owner inside the License Generator,
 * encrypted at rest with a passphrase (scrypt + AES-256-GCM).
 */
import {
  createCipheriv,
  createHash,
  createDecipheriv,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  scryptSync,
  sign as cryptoSign,
  timingSafeEqual,
  verify as cryptoVerify,
} from 'crypto';

export const LICENSE_PREFIX = 'MERQCM1';
/** Pre-rebrand prefix: accepted on parse/verify, never issued any more. */
export const ACCEPTED_LICENSE_PREFIXES = [LICENSE_PREFIX] as const;
export const LICENSE_VERSION = 1;

export type LicenseType = 'lifetime' | 'term';

export interface LicensePayload {
  v: number;
  licenseId: string;
  instituteId: string;
  instituteName: string;
  businessId: string;
  businessName: string;
  ownerName: string;
  /** Full device fingerprint (sha256 hex) this license is bound to. */
  deviceFingerprint: string;
  /**
   * Optional per-component hardware hashes (name -> sha256 hex, or a plain
   * list of hashes). Enables fuzzy matching: see deviceMatches().
   */
  deviceComponents?: Record<string, string> | string[];
  type: LicenseType;
  branches?: number;
  users?: number;
  issuedAt: string; // ISO 8601
  expiresAt: string | null; // ISO 8601, null for lifetime
}

export interface DeviceIdentity {
  fingerprint: string;
  components?: Record<string, string> | string[];
}

export interface VerifyResult {
  valid: boolean;
  reason?: string;
  payload?: LicensePayload;
}

/**
 * ⚠️ DEVELOPMENT PUBLIC KEY — NOT FOR PRODUCTION SALE ⚠️
 * This key was generated for development only and its private half was
 * deliberately discarded, so NO license can ever verify against it.
 * Production builds MUST embed the owner's real public key at build time:
 * the release workflow runs scripts/embed-license-public-key.mjs, which
 * replaces EMBEDDED_PUBLIC_KEY_PEM below in the CI checkout before packaging (the
 * License Generator shows/exports the public key PEM for exactly this
 * purpose). Shipping a build that falls back to this key means no customer
 * license will activate.
 *
 * There is deliberately NO runtime environment override (SECURITY_REVIEW
 * M5): a customer could otherwise set MERQO CM_LICENSE_PUBLIC_KEY_PEM in a
 * shortcut, generate their own keypair, and mint valid licenses.
 */
const DEVELOPMENT_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAM9/dZVbMaKE4GVtLIGzcW7QBBX1hb4cEbMxUf57Gjps=
-----END PUBLIC KEY-----
`;

/**
 * The key actually used for verification. In the repo it equals the
 * development key above; scripts/embed-license-public-key.mjs replaces
 * ONLY this constant with the production key at release-build time.
 * DEVELOPMENT_PUBLIC_KEY_PEM stays untouched so isUsingDevelopmentPublicKey
 * can still tell the two apart after embedding (D-18 — previously the embed
 * replaced the development constant itself, so the comparison was a
 * tautology and production builds warned forever).
 */
const EMBEDDED_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAM9/dZVbMaKE4GVtLIGzcW7QBBX1hb4cEbMxUf57Gjps=
-----END PUBLIC KEY-----
`;

export function getEmbeddedPublicKeyPem(): string {
  return EMBEDDED_PUBLIC_KEY_PEM;
}

/** True when no production key was embedded and the dev fallback is in use. */
export function isUsingDevelopmentPublicKey(): boolean {
  return EMBEDDED_PUBLIC_KEY_PEM.trim() === DEVELOPMENT_PUBLIC_KEY_PEM.trim();
}

// ---------------------------------------------------------------------------
// Canonical JSON: recursively sorted keys, no whitespace. Deterministic bytes
// for signing regardless of property insertion order.
// ---------------------------------------------------------------------------
export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return JSON.stringify(value);
    case 'number':
      if (!Number.isFinite(value)) throw new Error('Cannot canonicalise non-finite number');
      return JSON.stringify(value);
    case 'object': {
      const obj = value as Record<string, unknown>;
      const keys = Object.keys(obj)
        .filter((k) => obj[k] !== undefined)
        .sort();
      return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
    }
    default:
      throw new Error(`Cannot canonicalise value of type ${typeof value}`);
  }
}

function b64urlEncode(buf: Buffer): string {
  return buf.toString('base64url');
}

function b64urlDecode(s: string): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) throw new Error('Invalid base64url segment');
  return Buffer.from(s, 'base64url');
}

// ---------------------------------------------------------------------------
// Key generation / encrypted private-key storage
// ---------------------------------------------------------------------------
export function generateKeyPair(): { publicKeyPem: string; privateKeyPem: string } {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
}

export function publicKeyFromPrivate(privateKeyPem: string): string {
  return createPublicKey(createPrivateKey(privateKeyPem))
    .export({ type: 'spki', format: 'pem' })
    .toString();
}

export interface EncryptedPrivateKey {
  format: 'merqo-cm-encrypted-private-key';
  v: 1;
  kdf: 'scrypt';
  N: number;
  r: number;
  p: number;
  salt: string; // base64
  cipher: 'aes-256-gcm';
  iv: string; // base64
  tag: string; // base64
  data: string; // base64 ciphertext of the PKCS8 PEM
}

const SCRYPT = { N: 32768, r: 8, p: 1, keyLen: 32, maxmem: 128 * 1024 * 1024 };

export function encryptPrivateKey(privateKeyPem: string, passphrase: string): EncryptedPrivateKey {
  if (!passphrase || passphrase.length < 8) {
    throw new Error('Passphrase must be at least 8 characters');
  }
  // Validate it really is an Ed25519 private key before encrypting.
  const keyObj = createPrivateKey(privateKeyPem);
  if (keyObj.asymmetricKeyType !== 'ed25519') throw new Error('Private key is not Ed25519');
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = scryptSync(passphrase, salt, SCRYPT.keyLen, SCRYPT);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(privateKeyPem, 'utf8'), cipher.final()]);
  return {
    format: 'merqo-cm-encrypted-private-key',
    v: 1,
    kdf: 'scrypt',
    N: SCRYPT.N,
    r: SCRYPT.r,
    p: SCRYPT.p,
    salt: salt.toString('base64'),
    cipher: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  };
}

/** Structural check for an encrypted-key envelope WITHOUT decrypting.
 *  Imported keystore files are untrusted input: scrypt parameters and
 *  base64 field sizes are bounded here so a crafted file cannot force a
 *  huge KDF computation or be stored over a good keystore. */
export function isEncryptedPrivateKeyEnvelope(value: unknown): value is EncryptedPrivateKey {
  if (!value || typeof value !== 'object') return false;
  const env = value as EncryptedPrivateKey;
  if ((env.format !== 'merqo-cm-encrypted-private-key'
      && (env.format as string) !== 'zorvian-encrypted-private-key') || env.v !== 1) return false;
  if (env.kdf !== 'scrypt' || env.cipher !== 'aes-256-gcm') return false;
  // N must be a power of two in a sane range; r/p small (ours: 32768/8/1).
  if (!Number.isInteger(env.N) || env.N < 16384 || env.N > 262144
      || (env.N & (env.N - 1)) !== 0) return false;
  if (!Number.isInteger(env.r) || env.r < 1 || env.r > 16) return false;
  if (!Number.isInteger(env.p) || env.p < 1 || env.p > 8) return false;
  const b64 = (v: unknown, min: number, max: number): boolean =>
    typeof v === 'string' && v.length >= min && v.length <= max
    && /^[A-Za-z0-9+/]+={0,2}$/.test(v);
  return b64(env.salt, 16, 64) && b64(env.iv, 12, 32)
    && b64(env.tag, 16, 32) && b64(env.data, 40, 8192);
}

export function decryptPrivateKey(
  encrypted: EncryptedPrivateKey | string,
  passphrase: string,
): string {
  const env: EncryptedPrivateKey =
    typeof encrypted === 'string' ? (JSON.parse(encrypted) as EncryptedPrivateKey) : encrypted;
  if (!env || (env.format !== 'merqo-cm-encrypted-private-key' && (env.format as string) !== 'zorvian-encrypted-private-key') || env.v !== 1) {
    throw new Error('Not a MERQO CM encrypted private key file');
  }
  if (!isEncryptedPrivateKeyEnvelope(env)) {
    throw new Error('Unsupported or out-of-bounds encrypted key parameters');
  }
  const key = scryptSync(passphrase, Buffer.from(env.salt, 'base64'), SCRYPT.keyLen, {
    N: env.N,
    r: env.r,
    p: env.p,
    maxmem: SCRYPT.maxmem,
  });
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(env.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(env.tag, 'base64'));
  let pem: string;
  try {
    pem = Buffer.concat([
      decipher.update(Buffer.from(env.data, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    throw new Error('Incorrect passphrase or corrupted key file');
  }
  const keyObj = createPrivateKey(pem); // throws if garbage slipped through
  if (keyObj.asymmetricKeyType !== 'ed25519') throw new Error('Decrypted key is not Ed25519');
  return pem;
}

// ---------------------------------------------------------------------------
// License generation / parsing / verification
// ---------------------------------------------------------------------------
export interface GenerateLicenseInput {
  instituteId?: string;
  instituteName?: string;
  businessId?: string;
  businessName?: string;
  branches?: number;
  users?: number;
  ownerName: string;
  deviceFingerprint: string;
  deviceComponents?: Record<string, string> | string[];
  type: LicenseType;
  expiresAt?: string | null;
  licenseId?: string;
  issuedAt?: string;
}

export function generateLicense(input: GenerateLicenseInput, privateKeyPem: string): string {
  const instituteId = (input.instituteId ?? input.businessId ?? '').trim() || randomUUID();
  const instituteName = (input.instituteName ?? input.businessName ?? '').trim();
  if (!instituteName) throw new Error('instituteName is required');
  if (!input.ownerName?.trim()) throw new Error('ownerName is required');
  if (!/^[0-9a-f]{64}$/i.test(input.deviceFingerprint ?? '')) {
    throw new Error('deviceFingerprint must be a 64-character hex sha256 fingerprint');
  }
  if (input.type !== 'lifetime' && input.type !== 'term') {
    throw new Error('License type must be lifetime or term');
  }
  for (const field of ['branches', 'users'] as const) {
    const v = input[field];
    if (v !== undefined && (!Number.isInteger(v) || v < 1 || v > 100000)) {
      throw new Error(`${field} must be a positive whole number`);
    }
  }
  if (input.issuedAt !== undefined
      && (Number.isNaN(Date.parse(input.issuedAt))
        || Date.parse(input.issuedAt) > Date.now() + 86400000)) {
    throw new Error('issuedAt must be a valid date not in the future');
  }
  if (input.type === 'term') {
    if (!input.expiresAt || Number.isNaN(Date.parse(input.expiresAt))) {
      throw new Error('Term licenses require a valid expiresAt date');
    }
    if (Date.parse(input.expiresAt) <= Date.now()) {
      throw new Error('expiresAt must be in the future');
    }
  }
  const payload: LicensePayload = {
    v: LICENSE_VERSION,
    licenseId: input.licenseId ?? randomUUID(),
    instituteId, instituteName,
    businessId: instituteId, businessName: instituteName,
    ...(input.branches ? { branches: input.branches } : {}),
    ...(input.users ? { users: input.users } : {}),
    ownerName: input.ownerName.trim(),
    deviceFingerprint: input.deviceFingerprint.toLowerCase(),
    ...(input.deviceComponents ? { deviceComponents: input.deviceComponents } : {}),
    type: input.type,
    issuedAt: input.issuedAt ?? new Date().toISOString(),
    expiresAt: input.type === 'lifetime' ? null : (input.expiresAt as string),
  };
  const payloadBytes = Buffer.from(canonicalJson(payload), 'utf8');
  const signature = cryptoSign(null, payloadBytes, createPrivateKey(privateKeyPem));
  return `${LICENSE_PREFIX}.${b64urlEncode(payloadBytes)}.${b64urlEncode(signature)}`;
}

export function parseLicense(key: string): {
  payload: LicensePayload; signature: Buffer; prefix: string;
} {
  const cleaned = (key ?? '').trim().replace(/\s+/g, '');
  const parts = cleaned.split('.');
  if (parts.length !== 3 ||
      !(ACCEPTED_LICENSE_PREFIXES as readonly string[]).includes(parts[0])) {
    throw new Error(
      'License key format is not recognised (expected MERQCM1.<payload>.<signature>)');
  }
  let payload: LicensePayload;
  try {
    payload = JSON.parse(b64urlDecode(parts[1]).toString('utf8')) as LicensePayload;
  } catch {
    throw new Error('License payload is corrupted');
  }
  const signature = b64urlDecode(parts[2]);
  if (signature.length !== 64) throw new Error('License signature has an invalid length');
  return { payload, signature, prefix: parts[0] };
}

// SECURITY (M8): fuzzy matching must not be satisfiable by duplicates, a
// single component, cross-name matches, weak/generic identifiers, or hashes
// of well-known placeholder serials ("To be filled by O.E.M.", all-zero UUID,
// …) that are identical across thousands of PCs.
const WEAK_COMPONENTS = new Set(['processorId', 'hostFallback']);
const PLACEHOLDER_SERIALS = [
  '', 'to be filled by o.e.m.', 'to be filled by o.e.m', 'default string',
  'none', 'n/a', 'na', 'not applicable', 'not specified', 'unknown',
  'system serial number', 'serial number', 'oem', '0123456789', '123456789',
  '00000000-0000-0000-0000-000000000000', 'ffffffff-ffff-ffff-ffff-ffffffffffff',
  '000000000000', 'ffffffffffff',
];
/** Hashes that a placeholder serial would produce for a given component name
 *  (same construction as fingerprint.ts hashComponent). */
function placeholderHashes(name: string): Set<string> {
  return new Set(PLACEHOLDER_SERIALS.map((v) =>
    createHash('sha256').update(`merqo-cm-component:${name}:${v}`).digest('hex')));
}
/** Normalised name -> hash map with junk entries removed: non-hex/empty
 *  hashes and placeholder-serial hashes never count as evidence. */
function componentMap(
  components: Record<string, string> | string[] | undefined,
): Map<string, string> {
  const out = new Map<string, string>();
  if (!components || Array.isArray(components)) return out;
  for (const [name, value] of Object.entries(components)) {
    if (typeof value !== 'string') continue;
    const hash = value.trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(hash)) continue;
    if (placeholderHashes(name).has(hash)) continue;
    out.set(name, hash);
  }
  return out;
}
function componentHashSet(
  components: Record<string, string> | string[] | undefined,
): Set<string> {
  if (!components) return new Set();
  const values = Array.isArray(components) ? components : Object.values(components);
  return new Set(values
    .filter((v) => typeof v === 'string')
    .map((v) => v.trim().toLowerCase())
    .filter((v) => /^[0-9a-f]{64}$/.test(v)));
}

/**
 * Device matching rules:
 *  - Exact fingerprint match always passes (normal case; survives OS reinstall
 *    because the fingerprint derives from hardware, not the OS install).
 *  - Otherwise fuzzy matching requires at least 2 DISTINCT strong component
 *    types matching by name AND hash (systemUuid, motherboardSerial,
 *    biosSerial, machineId, …). Duplicate hashes count once, a license
 *    carrying a single component can never fuzzy-pass, weak identifiers
 *    (processorId — identical across PCs with the same CPU model — and the
 *    hostname fallback) do not count, and placeholder-serial hashes are
 *    ignored. This tolerates one hardware identifier changing/disappearing
 *    (e.g. a BIOS serial reported differently after a firmware update)
 *    without accepting a different machine.
 *  - Legacy licenses carrying a bare hash list (no names) need 2 distinct
 *    hashes that match strong-named components of the current device.
 *  - Anything else fails.
 */
export function deviceMatches(payload: LicensePayload, device: DeviceIdentity): boolean {
  const expected = (payload.deviceFingerprint ?? '').toLowerCase();
  const actual = (device.fingerprint ?? '').toLowerCase();
  if (expected && actual && expected.length === actual.length) {
    if (timingSafeEqual(Buffer.from(expected), Buffer.from(actual))) return true;
  }
  const current = componentMap(device.components);
  if (current.size === 0) return false;
  const licensedMap = componentMap(payload.deviceComponents);
  if (licensedMap.size > 0) {
    const matchedTypes = new Set<string>();
    const matchedHashes = new Set<string>();
    for (const [name, hash] of licensedMap) {
      if (WEAK_COMPONENTS.has(name)) continue;
      if (current.get(name) === hash && !matchedHashes.has(hash)) {
        matchedTypes.add(name);
        matchedHashes.add(hash);
      }
    }
    return matchedTypes.size >= 2;
  }
  // Bare hash list: dedupe, and only hashes belonging to strong current
  // components count (placeholder hashes are already excluded from current).
  const licensed = componentHashSet(payload.deviceComponents);
  if (licensed.size === 0) return false;
  const strongCurrent = new Map([...current].filter(([name]) => !WEAK_COMPONENTS.has(name)));
  const matched = new Set<string>();
  for (const [name, hash] of strongCurrent) {
    void name;
    if (licensed.has(hash)) matched.add(hash);
  }
  return matched.size >= 2;
}

export interface VerifyOptions {
  /** Override the embedded public key (License Generator / tests). */
  publicKeyPem?: string;
  /** Override "now" (tests). */
  now?: Date;
}

/**
 * Verify a license key offline.
 * @param device  Current device identity, a bare fingerprint string, or null
 *                to skip the device check (signature/expiry only — used by
 *                the License Generator's validation tool).
 */
export function verifyLicense(
  key: string,
  device: DeviceIdentity | string | null,
  options: VerifyOptions = {},
): VerifyResult {
  let payload: LicensePayload;
  let signature: Buffer;
  try {
    ({ payload, signature } = parseLicense(key));
  } catch (err) {
    return { valid: false, reason: err instanceof Error ? err.message : 'Invalid license key' };
  }

  // Signature first: never trust payload fields before this passes. The signed
  // bytes are the canonical JSON of the payload, so re-serialising the parsed
  // payload must reproduce exactly what was signed.
  let signatureOk = false;
  try {
    signatureOk = cryptoVerify(
      null,
      Buffer.from(canonicalJson(payload), 'utf8'),
      createPublicKey(options.publicKeyPem ?? getEmbeddedPublicKeyPem()),
      signature,
    );
  } catch {
    signatureOk = false;
  }
  if (!signatureOk) {
    return { valid: false, reason: 'License signature is invalid (key was not issued by the vendor or has been tampered with)' };
  }

  payload.instituteId = payload.instituteId || payload.businessId;
  payload.instituteName = payload.instituteName || payload.businessName;
  payload.businessId = payload.businessId || payload.instituteId;
  payload.businessName = payload.businessName || payload.instituteName;
  if (payload.v !== LICENSE_VERSION) {
    return { valid: false, reason: `Unsupported license version: ${String(payload.v)}`, payload };
  }
  if (!payload.licenseId || !(payload.instituteId || payload.businessId) || !payload.deviceFingerprint) {
    return { valid: false, reason: 'License payload is incomplete', payload };
  }
  if (payload.type !== 'lifetime' && payload.type !== 'term') {
    return { valid: false, reason: 'License type is not recognised', payload };
  }
  if (typeof payload.instituteName !== 'string' || !payload.instituteName.trim()
      || typeof payload.ownerName !== 'string' || !payload.ownerName.trim()
      || !/^[0-9a-f]{64}$/i.test(payload.deviceFingerprint)
      || Number.isNaN(Date.parse(payload.issuedAt ?? ''))) {
    return { valid: false, reason: 'License payload is incomplete', payload };
  }
  for (const field of ['branches', 'users'] as const) {
    const v = payload[field];
    if (v !== undefined && (!Number.isInteger(v) || v < 1)) {
      return { valid: false, reason: 'License payload is incomplete', payload };
    }
  }
  if (payload.type === 'lifetime' && payload.expiresAt) {
    return { valid: false, reason: 'Lifetime license must not carry an expiry date', payload };
  }
  const now = options.now ?? new Date();
  if (payload.type === 'term') {
    if (!payload.expiresAt || Number.isNaN(Date.parse(payload.expiresAt))) {
      return { valid: false, reason: 'Term license has no valid expiry date', payload };
    }
    if (Date.parse(payload.expiresAt) <= Date.parse(payload.issuedAt)) {
      return { valid: false, reason: 'Term license expiry is before its issue date', payload };
    }
    if (Date.parse(payload.expiresAt) <= now.getTime()) {
      return { valid: false, reason: `License expired on ${payload.expiresAt.slice(0, 10)}`, payload };
    }
  }

  if (device !== null) {
    const identity: DeviceIdentity =
      typeof device === 'string' ? { fingerprint: device } : device;
    if (!deviceMatches(payload, identity)) {
      return {
        valid: false,
        reason: 'This license was issued for a different device',
        payload,
      };
    }
  }

  return { valid: true, payload };
}


// ---------------------------------------------------------------------------
// License FILE parsing (activation by file: .lic / .txt / .json)
// ---------------------------------------------------------------------------
/** Matches a complete MERQCM1. key (payload + 64-byte Ed25519
 *  signature, base64url). Anchored on the prefix so labels/prose around
 *  the key in a file do not matter. */
const LICENSE_KEY_RE =
  /(MERQCM1)\.([A-Za-z0-9_-]{16,})\.([A-Za-z0-9_-]{80,90})/;

function findKeyInString(value: string): string | null {
  const direct = LICENSE_KEY_RE.exec(value);
  if (direct) return direct[0];
  // Key wrapped across lines / padded with spaces (email, printed sheet):
  // retry with all whitespace removed.
  const squashed = LICENSE_KEY_RE.exec(value.replace(/\s+/g, ''));
  return squashed ? squashed[0] : null;
}

function findKeyInJson(value: unknown, depth: number): string | null {
  if (depth > 6 || value === null || value === undefined) return null;
  if (typeof value === 'string') return findKeyInString(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findKeyInJson(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    // Prefer explicitly-named fields, then scan every value.
    for (const name of ['licenseKey', 'license_key', 'license', 'key', 'activationKey']) {
      if (typeof obj[name] === 'string') {
        const found = findKeyInString(obj[name] as string);
        if (found) return found;
      }
    }
    for (const item of Object.values(obj)) {
      const found = findKeyInJson(item, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

/**
 * Extract a license key from license-file CONTENT (the renderer reads the
 * file; core never touches the filesystem here). Accepts:
 *  - plain text / .lic containing just the key, optionally with a BOM,
 *    surrounding whitespace/newlines, or labels ("License Key: MERQCM1.…",
 *    "Business: …" header lines, etc.);
 *  - a key wrapped across lines;
 *  - JSON ({licenseKey: "MERQCM1.…"} or any nested string containing a key).
 * Returns the normalised key, or null when no MERQCM1. key is present.
 * This only EXTRACTS; signature/device verification stays in verifyLicense.
 */
export function extractLicenseKey(content: unknown): string | null {
  if (typeof content !== 'string' || !content) return null;
  const text = content.replace(/^\uFEFF/, '').trim();
  if (!text) return null;
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const found = findKeyInJson(JSON.parse(text) as unknown, 0);
      if (found) return found;
    } catch { /* not valid JSON: fall through to plain-text scan */ }
  }
  return findKeyInString(text);
}

export interface ParsedLicenseFile {
  licenseKey: string;
  prefix: string;
  legacy: boolean;
}

/** extractLicenseKey + prefix metadata, for the activation UI. */
export function parseLicenseFileContent(content: unknown): ParsedLicenseFile | null {
  const licenseKey = extractLicenseKey(content);
  if (!licenseKey) return null;
  const prefix = licenseKey.slice(0, licenseKey.indexOf('.'));
  return { licenseKey, prefix, legacy: false };
}
