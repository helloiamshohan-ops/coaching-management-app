// MERQO CM License Generator — vendor-only Electron main (Shohan Khan).
// Ed25519 private key encrypted at rest (scrypt + AES-256-GCM) in userData;
// decrypted key lives only in this process's memory while unlocked.
import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  decryptPrivateKey, encryptPrivateKey, generateKeyPair, generateLicense,
  parseLicense, extractLicenseKey, publicKeyFromPrivate, verifyLicense,
  isEncryptedPrivateKeyEnvelope,
  type EncryptedPrivateKey,
} from './licensing';
import { parseDeviceId } from './fingerprint';

interface KeyFile {
  format: 'merqo-cm-license-generator-key'; v: 1; createdAt: string;
  publicKeyPem: string | null; encryptedPrivateKey: EncryptedPrivateKey;
}
interface HistoryEntry {
  licenseId: string; instituteId: string; instituteName: string; ownerName: string;
  deviceFingerprint: string; type: string; issuedAt: string;
  expiresAt: string | null; licenseKey: string;
}
const storeDir = (): string => {
  const dir = path.join(app.getPath('userData'), 'merqo-cm-license-generator');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};
const keyFilePath = (): string => path.join(storeDir(), 'signing-key.json');
const historyPath = (): string => path.join(storeDir(), 'history.json');
function readKeyFile(): KeyFile | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(keyFilePath(), 'utf8')) as KeyFile;
    return parsed?.format === 'merqo-cm-license-generator-key' && parsed.encryptedPrivateKey ? parsed : null;
  } catch { return null; }
}
function readHistory(): HistoryEntry[] {
  try {
    const parsed = JSON.parse(fs.readFileSync(historyPath(), 'utf8')) as unknown;
    return Array.isArray(parsed) ? (parsed as HistoryEntry[]) : [];
  } catch { return []; }
}
function writeJsonAtomic(file: string, value: unknown): void {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, file);
}
let unlockedPrivateKeyPem: string | null = null;
let unlockedPublicKeyPem: string | null = null;
function keyStatus(): Row {
  const keyFile = readKeyFile();
  return { hasKey: keyFile !== null, unlocked: unlockedPrivateKeyPem !== null,
    publicKeyPem: unlockedPublicKeyPem ?? keyFile?.publicKeyPem ?? null,
    createdAt: keyFile?.createdAt ?? null, historyCount: readHistory().length };
}
type Row = Record<string, any>;
const str = (p: Row, k: string): string => (typeof p[k] === 'string' ? p[k].trim() : '');

async function handle(method: string, p: Row): Promise<unknown> {
  switch (method) {
    case 'key.status': return keyStatus();
    case 'key.create': {
      if (readKeyFile()) throw new Error('A signing key already exists. Import/export instead of creating a new one.');
      const passphrase = str(p, 'passphrase');
      if (passphrase.length < 8) throw new Error('Passphrase must be at least 8 characters');
      const { publicKeyPem, privateKeyPem } = generateKeyPair();
      writeJsonAtomic(keyFilePath(), { format: 'merqo-cm-license-generator-key', v: 1,
        createdAt: new Date().toISOString(), publicKeyPem,
        encryptedPrivateKey: encryptPrivateKey(privateKeyPem, passphrase) } satisfies KeyFile);
      unlockedPrivateKeyPem = privateKeyPem; unlockedPublicKeyPem = publicKeyPem;
      return keyStatus();
    }
    case 'key.unlock': {
      const keyFile = readKeyFile();
      if (!keyFile) throw new Error('No signing key yet. Create or import one first.');
      unlockedPrivateKeyPem = decryptPrivateKey(keyFile.encryptedPrivateKey, str(p, 'passphrase'));
      unlockedPublicKeyPem = publicKeyFromPrivate(unlockedPrivateKeyPem);
      return keyStatus();
    }
    case 'key.lock':
      unlockedPrivateKeyPem = null; unlockedPublicKeyPem = null;
      return keyStatus();
    case 'key.export': {
      const keyFile = readKeyFile();
      if (!keyFile) throw new Error('No signing key to export');
      return { filename: 'merqo-cm-keystore-backup.json', content: JSON.stringify(keyFile, null, 2) };
    }
    case 'key.import': {
      const content = str(p, 'content');
      if (!content) throw new Error('Key file content is required');
      let parsed: any;
      try { parsed = JSON.parse(content); } catch { throw new Error('Key file is not valid JSON'); }
      // Accept full keystore or a bare encrypted private key envelope.
      const keyFile: KeyFile = parsed?.format === 'merqo-cm-license-generator-key' ? parsed
        : { format: 'merqo-cm-license-generator-key', v: 1, createdAt: new Date().toISOString(),
            publicKeyPem: parsed?.publicKeyPem ?? null, encryptedPrivateKey: parsed };
      if (!isEncryptedPrivateKeyEnvelope(keyFile.encryptedPrivateKey)) {
        throw new Error('Not a valid MERQO CM keystore file (encrypted key envelope is malformed)');
      }
      if (readKeyFile() && p.confirmReplace !== true) {
        throw new Error('A signing key already exists. Importing replaces it — confirm the replacement first (export a backup of the current keystore).');
      }
      writeJsonAtomic(keyFilePath(), keyFile);
      unlockedPrivateKeyPem = null; unlockedPublicKeyPem = null;
      return keyStatus();
    }
    case 'institute.newId': case 'business.newId': case 'license.newId': {
      const idv = randomUUID();
      return { instituteId: idv, businessId: idv, id: idv };
    }
    case 'license.generate': case 'license.issue': {
      if (!unlockedPrivateKeyPem) throw new Error('Signing key is locked. Unlock it first.');
      const rawDevice = str(p, 'deviceToken') || str(p, 'deviceId') || str(p, 'deviceFingerprint');
      const device = parseDeviceId(rawDevice);
      if (!device) throw new Error('Device token is not recognised (expected MCMDEV1.… from the customer PC)');
      // A token carrying only weak components (hostname fallback / CPU id)
      // is not unique to one PC — another PC with the same hostname would
      // activate. Refuse to bind a paid license to it.
      if (rawDevice.replace(/\s+/g, '').startsWith('MCMDEV1.')
          && !Object.keys(device.components).some(
            (n) => n !== 'hostFallback' && n !== 'processorId')) {
        throw new Error('This device token has only a weak fingerprint (no hardware identifiers were readable on that PC). Ask the customer to run the app as administrator once / check BIOS serials, then send a fresh token.');
      }
      const instituteId = str(p, 'instituteId') || str(p, 'businessId') || randomUUID();
      const licenseKey = generateLicense({
        instituteId, instituteName: str(p, 'instituteName') || str(p, 'businessName'),
        ownerName: str(p, 'ownerName'), deviceFingerprint: device.fingerprint,
        deviceComponents: device.components,
        type: p.type === 'term' ? 'term' : 'lifetime',
        expiresAt: typeof p.expiresAt === 'string' ? p.expiresAt : null,
        branches: typeof p.branches === 'number' ? p.branches : undefined,
        users: typeof p.users === 'number' ? p.users : undefined,
      }, unlockedPrivateKeyPem);
      const { payload } = parseLicense(licenseKey);
      const history = readHistory();
      history.unshift({ licenseId: payload.licenseId, instituteId: payload.instituteId,
        instituteName: payload.instituteName, ownerName: payload.ownerName,
        deviceFingerprint: payload.deviceFingerprint, type: payload.type,
        issuedAt: payload.issuedAt, expiresAt: payload.expiresAt, licenseKey });
      writeJsonAtomic(historyPath(), history.slice(0, 1000));
      return { licenseKey, key: licenseKey, payload };
    }
    case 'license.validate': case 'license.verify': {
      const raw = str(p, 'licenseKey') || str(p, 'key') || str(p, 'content');
      const key = extractLicenseKey(raw) ?? raw;
      const pub = unlockedPublicKeyPem ?? readKeyFile()?.publicKeyPem ?? undefined;
      if (!pub) throw new Error('No signing key yet. Create or import the keystore first — validation needs its public key.');
      const res = verifyLicense(key, null, { publicKeyPem: pub });
      return { valid: res.valid, reason: res.reason ?? null, payload: res.payload ?? null };
    }
    case 'history.list': case 'license.history': {
      if (!unlockedPrivateKeyPem) throw new Error('Signing key is locked. Unlock it to view issued-license history.');
      const entries = readHistory();
      return { entries, rows: entries, total: entries.length };
    }
    default: throw new Error(`Unknown method: ${method}`);
  }
}

let win: BrowserWindow | null = null;
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  void app.whenReady().then(() => {
    ipcMain.handle('license:invoke', async (_e, method: string, params: Row) => {
      try { return { ok: true, data: await handle(method, params ?? {}) }; }
      catch (err) { return { ok: false, error: err instanceof Error ? err.message : 'Unexpected error' }; }
    });
    win = new BrowserWindow({
      width: 1100, height: 820, minWidth: 820, minHeight: 600,
      title: 'MERQO CM License Generator', autoHideMenuBar: true, backgroundColor: '#f7f9fd',
      webPreferences: { preload: path.join(__dirname, '../preload/license.js'),
        contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://') || url.startsWith('mailto:')) void shell.openExternal(url);
      return { action: 'deny' };
    });
    const devUrl = app.isPackaged ? undefined : process.env.VITE_DEV_SERVER_URL;
    if (devUrl) void win.loadURL(`${devUrl.replace(/\/$/, '')}/license.html`);
    else void win.loadFile(path.join(__dirname, '../../dist/license.html'));
    win.on('closed', () => { win = null; });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('before-quit', () => { unlockedPrivateKeyPem = null; });
}
