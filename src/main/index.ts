// MERQO Coaching Management Suite — Electron main entry.
// Demo build (extraMetadata merqoCmDemo, or MERQO_CM_DEMO=1 unpackaged) uses
// its own DB file and is view-only/no-login, enforced in service.ts.
import { app, BrowserWindow, ipcMain, shell } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { MerqoCmService } from './service';
import { ApiError } from './db';
import { APP_NAME } from '../shared/types';

function readDemoFlag(): boolean {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf8'));
    if (pkg.merqoCmDemo === true) return true;
  } catch { /* fall through */ }
  return !app.isPackaged && process.env.MERQO_CM_DEMO === '1';
}
const IS_DEMO = readDemoFlag();
let service: MerqoCmService | null = null;
let mainWindow: BrowserWindow | null = null;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440, height: 920, minWidth: 860, minHeight: 620,
    title: IS_DEMO ? 'MERQO CM Demo' : APP_NAME,
    autoHideMenuBar: true, backgroundColor: '#F7FAF8',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('mailto:')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  const devUrl = app.isPackaged ? undefined : process.env.VITE_DEV_SERVER_URL;
  if (devUrl) void mainWindow.loadURL(devUrl);
  else void mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'));
  mainWindow.on('closed', () => { mainWindow = null; });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  app.on('second-instance', () => {
    if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); }
  });
  void app.whenReady().then(() => {
    const userData = app.getPath('userData');
    service = new MerqoCmService({
      dbPath: path.join(userData, IS_DEMO ? 'merqo-cm-demo.db' : 'merqo-cm.db'),
      dataDir: userData, version: app.getVersion(), demo: IS_DEMO,
    });
    service.startAutoBackup();
    ipcMain.handle('api:invoke', async (_event, method: string, params: Record<string, unknown>) => {
      try {
        const data = await (service as MerqoCmService).dispatch(method, params ?? {});
        return { ok: true, data };
      } catch (err) {
        if (err instanceof ApiError) return { ok: false, error: err.message, code: err.code, matches: err.matches };
        console.error(`[api] ${method} failed:`, err);
        return { ok: false, error: err instanceof Error ? err.message : 'Unexpected error' };
      }
    });
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('before-quit', () => { service?.close(); });
}
