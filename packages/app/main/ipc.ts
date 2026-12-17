/**
 * Answers the requests that the interface sends through the preload bridge.
 *
 * Each handler matches one function of RedaApi in shared/api.ts.
 */

import { app, ipcMain } from 'electron';
import { IpcChannel, type AppInfo } from '../shared/api.ts';

/** Registers every request handler. Call once, before the window opens. */
export function registerIpcHandlers(): void {
  ipcMain.handle(IpcChannel.getAppInfo, (): AppInfo => ({
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron,
    chromeVersion: process.versions.chrome,
    nodeVersion: process.versions.node,
    platform: process.platform,
  }));
}
