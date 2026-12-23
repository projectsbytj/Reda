/**
 * Looks for new versions of Reda on GitHub, downloads them and installs them.
 *
 * The download runs in the background. Installing waits until the user restarts or closes
 * Reda, so it never interrupts the work.
 */

import { app, BrowserWindow } from 'electron';
import electronUpdater from 'electron-updater';
import { IpcChannel, type UpdateState } from '../shared/api.ts';
import { readSettings } from './settings.ts';

// Only an installed Reda can replace itself.
let state: UpdateState = { phase: app.isPackaged ? 'idle' : 'unavailable' };
/** True after the user chose to restart, until the window is closed. */
let isRestarting = false;

/** The current state, for a window that has just opened. */
export const updateState = (): UpdateState => state;

function show(next: UpdateState): void {
  state = next;
  for (const { webContents } of BrowserWindow.getAllWindows()) {
    webContents.send(IpcChannel.updateState, state);
  }
}

/** Prepares the updater, and looks for a new version if the user has not turned that off. */
export async function startUpdates(): Promise<void> {
  if (!app.isPackaged) return;
  const { autoUpdater } = electronUpdater;
  autoUpdater.autoDownload = true;
  autoUpdater.disableWebInstaller = true; // Reda has none, so never accept one
  // On Ubuntu, installing asks for the password. That would be a surprise while closing, so
  // it only happens after a click there.
  autoUpdater.autoInstallOnAppQuit = process.platform === 'win32';
  autoUpdater.on('update-available', ({ version }) => show({ phase: 'downloading', version }));
  autoUpdater.on('update-not-available', () => show({ phase: 'latest' }));
  autoUpdater.on('update-downloaded', ({ version }) => show({ phase: 'ready', version }));
  autoUpdater.on('error', (error) => {
    console.error('Update', error);
    show({ phase: 'failed' });
    // The window is closed already, so open Reda again instead of staying invisible.
    if (isRestarting && BrowserWindow.getAllWindows().length === 0) {
      autoUpdater.autoInstallOnAppQuit = false;
      app.relaunch();
      app.quit();
    }
  });
  if ((await readSettings()).automaticUpdates) await checkForUpdates();
}

/** Looks for a new version and downloads it. The result arrives as an update state. */
export async function checkForUpdates(): Promise<void> {
  if (['unavailable', 'checking', 'downloading', 'ready'].includes(state.phase)) return;
  show({ phase: 'checking' });
  // A failure is also reported by the event above.
  await electronUpdater.autoUpdater.checkForUpdates().catch(() => {});
}

/** Closes the window, which saves first, and then installs the new version. */
export function restartToUpdate(): void {
  if (state.phase !== 'ready') return;
  isRestarting = true;
  BrowserWindow.getAllWindows()[0]?.close();
}

/** Forgets the restart, because the user chose to keep the window open. */
export function cancelRestart(): void {
  isRestarting = false;
}

/** Ends the program after the last window closed, and installs an update if that was the plan. */
export function quitOrUpdate(): void {
  if (isRestarting) electronUpdater.autoUpdater.quitAndInstall(true, true);
  else app.quit();
}
