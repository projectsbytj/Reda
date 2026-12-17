/**
 * The contract between the interface (renderer) and the system side (main process).
 *
 * Both sides and the preload bridge import these types, so TypeScript reports an
 * error if one of them changes without the others. This file holds no logic.
 */

/** Version numbers shown in the window; they prove that the bridge works. */
export interface AppInfo {
  appVersion: string;
  electronVersion: string;
  chromeVersion: string;
  nodeVersion: string;
  /** "win32" on Windows, "linux" on Ubuntu. */
  platform: string;
}

/** Everything the interface may ask the system to do, available as window.reda. */
export interface RedaApi {
  /** Returns the version numbers of the app and its parts. */
  getAppInfo(): Promise<AppInfo>;
}

/** Message names used between the processes, kept here so both sides match. */
export const IpcChannel = {
  getAppInfo: 'app:get-info',
} as const;
