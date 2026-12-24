/**
 * What the version history tells the interface. In its own file, because the interface uses
 * these types and must not import anything that uses the file system.
 */

/** Why a version was saved. */
export const VERSION_KINDS = [
  /** Saved by Reda during the work. */
  'automatic',
  /** Saved and named by the user. */
  'named',
  /** Saved because an AI assistant was about to change something. */
  'before-ai',
  /** Saved because an older version was about to come back. */
  'before-restore',
  /** The text after a file or a passage of an older version came back. */
  'restored',
] as const;
export type VersionKind = (typeof VERSION_KINDS)[number];

/** One saved version of the whole project. */
export interface Version {
  /** Identifies the version: the id of its Git commit. */
  id: string;
  kind: VersionKind;
  /** The user's name for it, or a short description. */
  name: string;
  /** When it was saved, in milliseconds since 1970. */
  time: number;
  /** Ids of the versions that this one was made from. Normally one; the first has none. */
  parents: string[];
}

/** A line of work. Two branches can start from the same version and then go separate ways. */
export interface Branch {
  /** Name of the Git branch. It never changes. */
  id: string;
  /** The name for the user. */
  name: string;
  /** Id of the newest version on it. */
  newest: string;
}

/** The newest part of the history, with the versions of all branches. */
export interface VersionList {
  /** The newest first, and every version before the ones it was made from. */
  versions: Version[];
  branches: Branch[];
  /** The branch that the files belong to now; null before the first version. */
  current: Branch | null;
  /** True when there are older versions than these. */
  hasOlder: boolean;
}

/** A file that is different now from what it was in a version. */
export interface FileChange {
  /** Path relative to the project folder, with "/" on every system. */
  file: string;
  /** What happened to it since the version. */
  status: 'changed' | 'added' | 'deleted';
  /** Both texts, "" for one that does not exist. Null for images and data. */
  texts: { before: string; now: string } | null;
}
