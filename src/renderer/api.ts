// MERQO renderer bridge. Production talks ONLY to the Electron preload
// bridge (window.merqo.invoke). No mock/fake data: if the bridge is
// absent the UI shows a connection error. Screenshot/dev seeding happens
// through the real bridge (seed on setup), never from renderer fixtures.
export type Row = Record<string, any>;

declare global {
  interface Window {
    merqo?: { invoke: (method: string, params?: Record<string, any>) => Promise<any>; platform?: string };
    api?: { invoke: (method: string, params?: Record<string, any>) => Promise<any>; platform?: string };
  }
}

export class ApiError extends Error {
  code?: string;
  raw?: any;
  constructor(message: string, raw?: any) {
    super(message);
    this.raw = raw;
    this.code = raw?.code ?? raw?.errorCode;
    if (!this.code) {
      const m = /([A-Z][A-Z0-9_]{3,})/.exec(message);
      if (m && /_/.test(m[1])) this.code = m[1];
    }
  }
}

const TOKEN_KEY = 'merqo-cm.token';
export const getToken = () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } };
export const setToken = (t: string | null) => {
  try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
};

export const bridgeAvailable = () =>
  typeof window !== 'undefined' && !!(window.merqo?.invoke || window.api?.invoke);

export async function call<T = any>(method: string, params: Record<string, any> = {}): Promise<T> {
  const invoke = window.merqo?.invoke ?? window.api?.invoke;
  if (!invoke) {
    const e = new ApiError('Desktop bridge unavailable. Please run MERQO as the installed Windows app.');
    e.code = 'BRIDGE_UNAVAILABLE';
    throw e;
  }
  const token = getToken();
  const payload = token && params._token === undefined ? { ...params, _token: token } : params;
  let res: any;
  try {
    res = await invoke(method, payload);
  } catch (e: any) {
    throw new ApiError(e?.message || `Failed to call ${method}`, e);
  }
  if (res && typeof res === 'object' && 'ok' in res) {
    if (res.ok) return res.data as T;
    const rawErr = typeof res.error === 'string' ? res.error : res.error?.message || `Request failed: ${method}`;
    throw new ApiError(rawErr, res);
  }
  return res as T;
}

/** Try methods in order; only fall through on unknown-method style errors. */
export async function callAny<T = any>(methods: string[], params: Record<string, any> = {}): Promise<T> {
  let last: any;
  for (const m of methods) {
    try { return await call<T>(m, params); }
    catch (e: any) {
      last = e;
      if (!/unknown|not found|no such|unsupported|invalid method|not implemented/i.test(String(e?.message ?? ''))) throw e;
    }
  }
  throw last;
}

/** Normalise list responses: array | {rows,total} | {items,total} | {data:[...]} */
export function rowsOf(res: any): { rows: Row[]; total: number } {
  if (Array.isArray(res)) return { rows: res, total: res.length };
  if (res && typeof res === 'object') {
    for (const k of ['rows', 'items', 'data', 'records', 'results', 'list']) {
      if (Array.isArray(res[k])) return { rows: res[k], total: Number(res.total ?? res.count ?? res[k].length) };
    }
  }
  return { rows: [], total: 0 };
}

export async function listEntity(entity: string, params: Record<string, any> = {}) {
  // Service list contract: {page,pageSize,search,filters,sort,order}.
  const p: Record<string, any> = { page: 1, pageSize: 50, ...params };
  if (p.sortBy && !p.sort) p.sort = p.sortBy;
  if (p.sortDir && !p.order) p.order = p.sortDir;
  return rowsOf(await call(`${entity}.list`, p));
}

/** Human label for a referenced row. Identifiers stay Latin in both languages. */
export function rowLabel(r: Row | null | undefined): string {
  if (!r) return '—';
  const v = r.name ?? r.title ?? r.invoice_no ?? r.receipt_no ?? r.cert_no ?? r.admission_id
    ?? r.roll ?? r.question ?? r.username ?? r.id;
  const s = String(v ?? '—');
  return s.length > 70 ? s.slice(0, 70) + '…' : s;
}

export function downloadText(filename: string, text: string, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob(['\uFEFF' + text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function toCsv(rows: Row[], keys: string[]): string {
  const esc = (v: any) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return [keys.join(','), ...rows.map(r => keys.map(k => esc(r[k])).join(','))].join('\n');
}
