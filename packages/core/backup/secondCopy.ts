/**
 * What the interface knows about second copies of projects. This file has only types, so that
 * the interface can use it too.
 */

/** A file of the project that is not in the second copy, or only as it was before. */
export interface LeftOut {
  /** Relative to the project folder. */
  file: string;
  /** Why, as a complete sentence. */
  reason: string;
}

/** The second copy of the open project, for the settings and the status bar. */
export interface SecondCopyState {
  /** False when the user does not want second copies. */
  isOn: boolean;
  /** The folder with all second copies, only to show it; null if none was chosen yet. */
  folder: string | null;
  isCopying: boolean;
  /** Time of the last complete copy of the open project, or null. */
  lastCopy: number | null;
  /** Since when Reda tries to copy the open project; null if there is nothing to copy. */
  since: number | null;
  /** Why the newest copy is missing, in plain words; null if nothing is wrong. */
  problem: string | null;
  /** True when Reda only waits, for example for a drive that is not connected. */
  isWaiting: boolean;
  /** Files that could not be copied the last time. */
  leftOut: LeftOut[];
  /** True when the copy is on the same disk as the project. */
  isSameDisk: boolean;
}

/** One project in a folder with second copies. */
export interface FoundCopy {
  id: string;
  /** The name of the project. */
  name: string;
  /** The name of the computer that made the copy. */
  computer: string;
  /** Time of the last complete copy, or null if there was none. */
  lastCopy: number | null;
  /** False when the newest copy was interrupted, so that its files can differ in age. */
  isComplete: boolean;
}

/** The projects in a folder with second copies. */
export interface FoundCopies {
  /** The folder, only to show it. */
  folder: string;
  copies: FoundCopy[];
}

const DAY_MS = 24 * 60 * 60_000;

/**
 * Says for the status bar that the open project has had no second copy for a day or longer.
 * Returns null while everything is fine, or while a copy is being made.
 */
export function describeOldCopy(state: SecondCopyState, now: number): string | null {
  const last = state.lastCopy ?? state.since;
  if (!state.isOn || state.isCopying || last === null) return null;
  const days = Math.floor((now - last) / DAY_MS);
  if (days < 1) return null;
  if (state.lastCopy === null) return 'No second copy yet';
  return `Last second copy: ${days} ${days === 1 ? 'day' : 'days'} ago`;
}
