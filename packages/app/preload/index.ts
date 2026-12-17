/**
 * The only bridge between the interface and the system.
 *
 * It runs before the page loads and gives the page one object, window.reda, with a
 * short list of safe functions. ipcRenderer itself is never handed over, because
 * then any script in the page could send any message to the main process.
 */

import { contextBridge, ipcRenderer } from 'electron';
import { IpcChannel, type RedaApi } from '../shared/api.ts';

const api: RedaApi = {
  getAppInfo: () => ipcRenderer.invoke(IpcChannel.getAppInfo),
};

contextBridge.exposeInMainWorld('reda', api);
