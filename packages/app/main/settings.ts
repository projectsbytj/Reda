/**
 * Remembers the user's choices in settings.json, in the app's own data folder.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';
import { DEFAULT_COMPILE_DELAY_MS } from '@reda/core';
import { THEMES, type LengthLimit, type Settings, type Theme } from '../shared/api.ts';

/** The settings plus what only the main process needs. */
export interface StoredSettings extends Settings {
  /** Full path of the folder that was open last. */
  lastFolder: string | null;
  /** Full paths of the folders that were open, the newest first. */
  recentFolders: string[];
  /** Full path of the folder that gets new documents; null for the user's documents. */
  newDocumentsFolder: string | null;
  /** The author of the last new document. */
  author: string;
  /** Where the PDF of a main document was saved, both as full paths, the newest last. */
  savedPdfs: Record<string, string>;
  /** The limit for main documents, by their full path, the newest last. */
  lengthLimits: Record<string, LengthLimit>;
}

/** Limits for the countdown: shorter would compile in the middle of words. */
const MIN_DELAY_MS = 500;
const MAX_DELAY_MS = 60_000;
const MAX_RECENT = 8;
const MAX_SAVED_PDFS = 100;
const MAX_LIMITS = 100;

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
  const recent = stored['recentFolders'];
  const newDocumentsFolder = stored['newDocumentsFolder'];
  const author = stored['author'];
  return {
    compileDelayMs:
      typeof delay === 'number' && delay >= MIN_DELAY_MS && delay <= MAX_DELAY_MS
        ? delay
        : DEFAULT_COMPILE_DELAY_MS,
    automaticUpdates: stored['automaticUpdates'] !== false,
    theme: THEMES.find((theme) => theme === stored['theme']) ?? 'system',
    recentFolders: Array.isArray(recent)
      ? recent.filter((entry): entry is string => typeof entry === 'string').slice(0, MAX_RECENT)
      : [],
    newDocumentsFolder: typeof newDocumentsFolder === 'string' ? newDocumentsFolder : null,
    author: typeof author === 'string' ? author : '',
    savedPdfs: Object.fromEntries(
      Object.entries(Object(stored['savedPdfs']) as Record<string, unknown>)
        .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
        .slice(-MAX_SAVED_PDFS),
    ),
    lengthLimits: Object.fromEntries(
      Object.entries(Object(stored['lengthLimits']) as Record<string, unknown>)
        .flatMap(([document, value]) => {
          const limit = readLimit(value);
          return limit ? [[document, limit] as const] : [];
        })
        .slice(-MAX_LIMITS),
    ),
    lastFolder: typeof folder === 'string' ? folder : null,
  };
}

let lastUpdate: Promise<void> = Promise.resolve();

/**
 * Changes some settings and keeps the others.
 *
 * @param change Gets the newest settings, for a change that depends on them.
 */
export function updateSettings(
  change: (current: StoredSettings) => Partial<StoredSettings>,
): Promise<void> {
  // One after the other, so two changes at the same moment cannot undo each other.
  const update = lastUpdate.then(async () => {
    const current = await readSettings();
    const settings = { ...current, ...change(current) };
    await fs.mkdir(path.dirname(settingsFile()), { recursive: true });
    await fs.writeFile(settingsFile(), `${JSON.stringify(settings, null, 2)}\n`);
  });
  lastUpdate = update.catch(() => {});
  return update;
}

/** Checks a limit that comes from the interface or the file; null if it is not one. */
export function readLimit(stored: unknown): LengthLimit | null {
  const { unit, value } = Object(stored) as Record<string, unknown>;
  if (unit !== 'words' && unit !== 'pages') return null;
  return typeof value === 'number' && value >= 1 ? { unit, value: Math.round(value) } : null;
}

/** Checks a theme that comes from the interface. */
export function isTheme(value: unknown): value is Theme {
  return THEMES.some((theme) => theme === value);
}
