/**
 * The result of saving a file. In its own file, because the interface uses this type and
 * must not import anything that uses the file system.
 */

/** Result of saving. */
export type SaveResult =
  | { saved: true }
  /** Not saved, because the file changed; `diskText` is null if it was deleted. */
  | { saved: false; diskText: string | null };
