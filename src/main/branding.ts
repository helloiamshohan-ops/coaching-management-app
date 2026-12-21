// Institute branding: the customer's own logo (sidebar top + print header),
// distinct from the fixed MERQO Ascending Ribbon app icon (build/icon.ico).
// Validated by magic bytes (PNG/JPEG/WebP only, <=2MB; SVG/scriptable rejected),
// stored under <dataDir>/branding/, settings keep only the relative path.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { ApiError } from './db';
import { ABOUT, APP_NAME, APP_SHORT_NAME, BRAND_COLORS } from '../shared/types';
export { ABOUT, APP_NAME, APP_SHORT_NAME, BRAND_COLORS };
export const LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const LOGO_SETTING_KEY = 'logoPath';
export type LogoKind = 'png' | 'jpeg' | 'webp';
const KIND: Record<LogoKind, { ext: string; mime: string }> = {
  png: { ext: 'png', mime: 'image/png' },
  jpeg: { ext: 'jpg', mime: 'image/jpeg' },
  webp: { ext: 'webp', mime: 'image/webp' },
};
export function detectLogoKind(buf: Buffer): LogoKind | null {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
      buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return 'png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}
export interface LogoInfo { kind: LogoKind; width: number; height: number; aspectRatio: number; sizeBytes: number }
export function logoInfo(buf: Buffer, kind: LogoKind): LogoInfo {
  let width = 0, height = 0;
  if (kind === 'png' && buf.length >= 24) { width = buf.readUInt32BE(16); height = buf.readUInt32BE(20); }
  if (kind === 'webp' && buf.length >= 30) {
    const fmt = buf.toString('ascii', 12, 16);
    if (fmt === 'VP8X') { width = 1 + buf.readUIntLE(24, 3); height = 1 + buf.readUIntLE(27, 3); }
    else if (fmt === 'VP8L' && buf.length >= 25) {
      const b = buf.readUInt32LE(21); width = (b & 0x3fff) + 1; height = ((b >> 14) & 0x3fff) + 1;
    } else if (fmt === 'VP8 ' && buf.length >= 30) {
      width = buf.readUInt16LE(26) & 0x3fff; height = buf.readUInt16LE(28) & 0x3fff;
    }
  }
  if (kind === 'jpeg') {
    let off = 2;
    while (off + 9 < buf.length) {
      if (buf[off] !== 0xff) break;
      const marker = buf[off + 1], len = buf.readUInt16BE(off + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        height = buf.readUInt16BE(off + 5); width = buf.readUInt16BE(off + 7); break;
      }
      off += 2 + len;
    }
  }
  if (width > 10000 || height > 10000 || width * height > 40_000_000) {
    throw new ApiError('Logo dimensions are unreasonably large', 'VALIDATION');
  }
  return { kind, width, height, aspectRatio: height ? Math.round((width / height) * 10000) / 10000 : 0, sizeBytes: buf.length };
}
export interface BrandingDeps {
  dataDir: string;
  getSetting: (key: string) => string | null;
  setSetting: (key: string, value: string | null) => void;
}
function logoFile(deps: BrandingDeps): string | null {
  const rel = deps.getSetting(LOGO_SETTING_KEY);
  if (!rel) return null;
  const abs = path.resolve(deps.dataDir, rel);
  if (!abs.startsWith(path.resolve(deps.dataDir) + path.sep)) return null; // traversal guard
  return abs;
}
export function uploadLogo(deps: BrandingDeps, dataUrl: unknown): LogoInfo & { logoDataUrl: string } {
  const m = typeof dataUrl === 'string' && /^data:image\/[a-z+]+;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!m) throw new ApiError('Logo must be a PNG, JPEG or WebP image', 'VALIDATION');
  const buf = Buffer.from(m[1], 'base64');
  if (!buf.length || buf.length > LOGO_MAX_BYTES) throw new ApiError('Logo must be between 1 byte and 2 MB', 'VALIDATION');
  const kind = detectLogoKind(buf);
  if (!kind) throw new ApiError('Logo must be a PNG, JPEG or WebP image (SVG is not accepted)', 'VALIDATION');
  const info = logoInfo(buf, kind);
  const dir = path.join(deps.dataDir, 'branding');
  fs.mkdirSync(dir, { recursive: true });
  for (const k of Object.values(KIND)) {
    const old = path.join(dir, `logo.${k.ext}`);
    if (fs.existsSync(old)) fs.unlinkSync(old);
  }
  const rel = `branding/logo.${KIND[kind].ext}`;
  fs.writeFileSync(path.join(deps.dataDir, rel), buf);
  deps.setSetting(LOGO_SETTING_KEY, rel);
  return { ...info, logoDataUrl: `data:${KIND[kind].mime};base64,${buf.toString('base64')}` };
}
export function readLogoDataUrl(deps: BrandingDeps): string | null {
  const file = logoFile(deps);
  if (!file || !fs.existsSync(file)) return null;
  const buf = fs.readFileSync(file);
  const kind = detectLogoKind(buf);
  return kind ? `data:${KIND[kind].mime};base64,${buf.toString('base64')}` : null;
}
export function readLogoInfo(deps: BrandingDeps): LogoInfo | null {
  const file = logoFile(deps);
  if (!file || !fs.existsSync(file)) return null;
  const buf = fs.readFileSync(file);
  const kind = detectLogoKind(buf);
  return kind ? logoInfo(buf, kind) : null;
}
export function removeLogo(deps: BrandingDeps): { removed: boolean } {
  const file = logoFile(deps);
  if (file && fs.existsSync(file)) fs.unlinkSync(file);
  deps.setSetting(LOGO_SETTING_KEY, null);
  return { removed: true };
}
