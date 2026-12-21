import { contextBridge, ipcRenderer } from 'electron';
// Renderer bridge: window.merqo.invoke(method, params) -> {ok,data}|{ok,error,code}.
// window.api alias kept for renderer compatibility.
const bridge = {
  invoke: (method: string, params?: Record<string, unknown>) =>
    ipcRenderer.invoke('api:invoke', method, params ?? {}),
  platform: process.platform,
};
contextBridge.exposeInMainWorld('merqo', bridge);
contextBridge.exposeInMainWorld('api', bridge);
