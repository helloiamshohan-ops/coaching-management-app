import { contextBridge, ipcRenderer } from 'electron';
// License Generator bridge only; private signing key never crosses it.
const bridge = {
  invoke: (method: string, params?: Record<string, unknown>) =>
    ipcRenderer.invoke('license:invoke', method, params ?? {}),
  platform: process.platform,
};
contextBridge.exposeInMainWorld('licenseApi', bridge);
contextBridge.exposeInMainWorld('merqoLicense', bridge);
