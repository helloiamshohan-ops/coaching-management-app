// LAN host/client for MERQO Coaching Management Suite (adapted MERQO pattern).
// Host exposes POST /rpc (port 47822); clients never touch the SQLite file.
// TRANSPORT: plaintext HTTP — trusted private network only (see lan.status
// warning). Auth = session token in params._token, enforced in service.
import * as http from 'node:http';
import { ApiError } from './db';
import { APP_NAME, LAN_PORT } from '../shared/types';
export { LAN_PORT };
export type RpcHandler = (method: string, params: Record<string, unknown>, remoteAddress?: string) => Promise<unknown>;
export const LAN_BLOCKED = (method: string): boolean =>
  method.startsWith('lan.') || method.startsWith('backup.') ||
  method === 'system.activate' || method === 'system.setup' ||
  method === 'system.setupInstitute' || method === 'license.parseFile' ||
  // Both spellings of branch transfer are host-only (D-06): branch.* and
  // its branches.* alias reach the same handlers.
  method.startsWith('branch.') || method.startsWith('branches.');
export const LAN_WARNING =
  'LAN mode uses plaintext HTTP on your local network. Use only on a trusted private network (your institute router, WPA2/WPA3, no port-forwarding, no guest Wi-Fi).';

export class LanHost {
  port: number | null = null;
  private server: http.Server | null = null;
  constructor(private handler: RpcHandler, private version = '0.2.0') {}
  get hosting(): boolean { return this.server !== null; }
  start(port: number = LAN_PORT): Promise<number> {
    if (this.server) return Promise.resolve(this.port ?? port);
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => { void this.handle(req, res); });
      server.once('error', reject);
      server.listen(port, '0.0.0.0', () => {
        this.server = server;
        const addr = server.address();
        this.port = typeof addr === 'object' && addr ? addr.port : port;
        resolve(this.port);
      });
    });
  }
  stop(): Promise<void> {
    return new Promise((resolve) => {
      if (!this.server) { resolve(); return; }
      this.server.close(() => { this.server = null; this.port = null; resolve(); });
      this.server.closeAllConnections?.();
    });
  }
  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const send = (status: number, body: unknown): void => {
      const json = JSON.stringify(body);
      res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(json) });
      res.end(json);
    };
    try {
      if (req.method === 'GET' && req.url === '/health') {
        send(200, { app: 'merqo-cm', name: APP_NAME, ok: true, version: this.version, transport: 'http-plaintext' });
        return;
      }
      if (req.method !== 'POST' || req.url !== '/rpc') { send(404, { ok: false, error: 'Not found' }); return; }
      if (req.headers.origin || !String(req.headers['content-type'] ?? '').includes('application/json')) {
        send(403, { ok: false, error: 'Forbidden' }); return;
      }
      const chunks: Buffer[] = []; let size = 0;
      for await (const chunk of req) {
        size += (chunk as Buffer).length;
        if (size > 8 * 1024 * 1024) { send(413, { ok: false, error: 'Request too large' }); return; }
        chunks.push(chunk as Buffer);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { method?: string; params?: Record<string, unknown> };
      if (!body.method || typeof body.method !== 'string') { send(400, { ok: false, error: 'method is required' }); return; }
      if (body.params !== undefined
          && (typeof body.params !== 'object' || body.params === null || Array.isArray(body.params))) {
        send(400, { ok: false, error: 'params must be an object' }); return;
      }
      if (LAN_BLOCKED(body.method)) {
        send(403, { ok: false, error: 'This method is only available on the host PC itself.', code: 'HOST_ONLY' }); return;
      }
      const data = await this.handler(body.method, body.params ?? {}, req.socket.remoteAddress);
      send(200, { ok: true, data });
    } catch (err) {
      if (err instanceof ApiError) send(200, { ok: false, error: err.message, code: err.code, matches: err.matches });
      else send(200, { ok: false, error: err instanceof Error ? err.message : 'Internal error' });
    }
  }
}

export interface LanHealth { app: string; name: string; ok: boolean; version: string; transport: string }
function requestJson(host: string, port: number, method: string, pathName: string, body?: unknown, timeoutMs = 15000): Promise<any> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({
      host, port, path: pathName, method, timeout: timeoutMs,
      headers: payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {},
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(c as Buffer));
      res.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch { reject(new ApiError('Invalid response from LAN host', 'LAN_ERROR')); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('LAN request timed out')));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}
export async function lanHealth(host: string, port: number = LAN_PORT): Promise<LanHealth> {
  const res = await requestJson(host, port, 'GET', '/health', undefined, 5000);
  if (!res?.ok || res.app !== 'merqo-cm') throw new ApiError('That address is not a MERQO CM host', 'LAN_ERROR');
  return res as LanHealth;
}
export async function lanRpc(host: string, port: number, method: string, params: Record<string, unknown>): Promise<unknown> {
  const res = await requestJson(host, port, 'POST', '/rpc', { method, params });
  if (res?.ok) return res.data;
  throw new ApiError(res?.error ?? 'LAN request failed', res?.code, res?.matches);
}
