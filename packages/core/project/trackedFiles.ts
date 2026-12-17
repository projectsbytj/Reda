/**
 * Reads and saves files without overwriting changes made by other programs.
 *
 * Git, Claude or another editor can change a file while it is open in Reda. This class
 * remembers what each file contained when Reda last read or wrote it. If the file on disk
 * is different, someone else changed it, and the user must decide which version to keep.
 */

import fs from 'node:fs/promises';
import { encodeText, readTextFile, type TextFormat } from './projectFiles.ts';
import type { SaveResult } from './saveResult.ts';

interface KnownFile {
  text: string;
  format: TextFormat;
}

/** The files that are open, with their last known contents. */
export class TrackedFiles {
  readonly #known = new Map<string, KnownFile>();

  /** True when the file was read before, so it can be saved. */
  has(file: string): boolean {
    return this.#known.has(file);
  }

  /** Reads a file and remembers its contents. */
  async read(file: string): Promise<string> {
    const content = await readTextFile(file);
    this.#known.set(file, content);
    return content.text;
  }

  /**
   * Saves a file, unless another program changed it since it was last read or saved.
   *
   * @param overwrite True when the user has decided to replace the other version.
   */
  async save(file: string, text: string, overwrite = false): Promise<SaveResult> {
    const known = this.#known.get(file);
    if (!known) throw new Error(`${file} was never read`);
    if (!overwrite) {
      const disk = await this.#readDisk(file);
      if (disk?.text !== known.text) return { saved: false, diskText: disk?.text ?? null };
    }
    await fs.writeFile(file, encodeText(text, known.format), 'utf8');
    known.text = text;
    return { saved: true };
  }

  /**
   * Returns the new text if another program changed the file, otherwise null.
   *
   * Reda's own saves also look like changes from the outside; comparing the contents
   * tells them apart. The change is reported again until accept(), read() or save(), so a
   * save in between still notices it.
   */
  async changedText(file: string): Promise<string | null> {
    const known = this.#known.get(file);
    const disk = known && (await this.#readDisk(file));
    return disk && disk.text !== known.text ? disk.text : null;
  }

  /** Records that the editor now shows the other program's version. */
  accept(file: string, text: string): void {
    const known = this.#known.get(file);
    if (known) known.text = text;
  }

  async #readDisk(file: string): Promise<KnownFile | null> {
    try {
      return await readTextFile(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }
}
