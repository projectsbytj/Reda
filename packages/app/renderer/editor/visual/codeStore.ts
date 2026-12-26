/**
 * The first lines of the files with program code that the open document prints.
 *
 * It works like the store for images: a file is read when its card comes into view, and again
 * when it changes.
 */

import type { CodeResult, LineRange } from '@reda/core/browser';

/** What is known about the lines of a card. "loading" is only there before the first answer. */
export type ShownCode = CodeResult | { status: 'loading' };

interface Entry {
  path: string;
  lines: LineRange | null;
  code: ShownCode;
  listeners: Set<() => void>;
  /** Counts the requests, so that a slow old one cannot replace a newer one. */
  latest: number;
}

/** Entries that no card shows are forgotten when there are more than this. */
const MAX_ENTRIES = 50;

export class CodeStore {
  readonly #read: (path: string, first: number, last: number | null) => Promise<CodeResult>;
  readonly #entries = new Map<string, Entry>();

  /** @param read Reads lines of a file by its path in the open document. */
  constructor(read: (path: string, first: number, last: number | null) => Promise<CodeResult>) {
    this.#read = read;
  }

  /** Returns what is known about a file now. */
  get(path: string, lines: LineRange | null): ShownCode {
    return this.#entry(path, lines).code;
  }

  /**
   * Reads a file if necessary, and calls the listener for every news about it.
   *
   * @returns A function that stops listening.
   */
  watch(path: string, lines: LineRange | null, listener: () => void): () => void {
    const entry = this.#entry(path, lines);
    entry.listeners.add(listener);
    if (entry.latest === 0) void this.#load(entry);
    return () => {
      entry.listeners.delete(listener);
      if (this.#entries.size > MAX_ENTRIES) this.#forgetUnused();
    };
  }

  /**
   * Reads files again after files in the project changed.
   *
   * @param changed Paths relative to the project folder.
   */
  refresh(changed: readonly string[]): void {
    for (const entry of this.#entries.values()) {
      // Any new file can be the one that was missing.
      const isAffected = entry.code.status !== 'found' || changed.includes(entry.code.file);
      if (!isAffected || entry.latest === 0) continue;
      if (entry.listeners.size > 0) void this.#load(entry);
      else entry.latest = 0; // the next card that shows it reads it again
    }
  }

  /** Forgets everything, because another document was opened. */
  clear(): void {
    this.#entries.clear();
  }

  #entry(path: string, lines: LineRange | null): Entry {
    const key = JSON.stringify([path, lines?.first, lines?.last]);
    let entry = this.#entries.get(key);
    if (!entry) {
      entry = { path, lines, code: { status: 'loading' }, listeners: new Set(), latest: 0 };
      this.#entries.set(key, entry);
    }
    return entry;
  }

  async #load(entry: Entry): Promise<void> {
    const request = ++entry.latest;
    let code: ShownCode;
    try {
      code = await this.#read(entry.path, entry.lines?.first ?? 1, entry.lines?.last ?? null);
    } catch (error) {
      console.warn('A file with program code could not be shown', error);
      code = { status: 'unsupported' };
    }
    if (request !== entry.latest) return;
    entry.code = code;
    for (const listener of entry.listeners) listener();
  }

  #forgetUnused(): void {
    for (const [key, { listeners }] of this.#entries) {
      if (listeners.size === 0) this.#entries.delete(key);
    }
  }
}
