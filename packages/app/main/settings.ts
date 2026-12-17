/**
 * Remembers the user's choices in settings.json, in the app's own data folder.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';
import { DEFAULT_COMPILE_DELAY_MS } from '@reda/core';
import type { Settings } from '../shared/api.ts';

/** The settings plus what only the main process needs. */
export interface StoredSettings extends Settings {
  /** Full path of the folder that was open last. */
  lastFolder: string | null;
}

/** Limits for the countdown: shorter would compile in the middle of words. */
const MIN_DELAY_MS = 500;
const MAX_DELAY_MS = 60_000;

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

/** Reads the settings; anything missing or invalid gets its default value. */
export async function readSettings(): Promise<StoredSettings> {
  let stored: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(settingsFile(), 'utf8'));
    if (typeof parsed === 'object' && parsed !== null) stored = { ...parsed };
  } catch {
    // No file yet, or a damaged one: start with the defaults.
  }
  const delay = stored['compileDelayMs'];
  const folder = stored['lastFolder'];
  return {
    compileDelayMs:
      typeof delay === 'number' && delay >= MIN_DELAY_MS && delay <= MAX_DELAY_MS
        ? delay
        : DEFAULT_COMPILE_DELAY_MS,
    lastFolder: typeof folder === 'string' ? folder : null,
  };
}

/** Changes some settings and keeps the others. */
export async function updateSettings(changes: Partial<StoredSettings>): Promise<void> {
  const settings = { ...(await readSettings()), ...changes };
  await fs.mkdir(path.dirname(settingsFile()), { recursive: true });
  await fs.writeFile(settingsFile(), `${JSON.stringify(settings, null, 2)}\n`);
}
