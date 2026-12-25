/**
 * What the version history tells the interface. In its own file, because the interface uses
 * these types and must not import anything that uses the file system.
 */

import type { PassageConflict } from './mergeTexts.ts';

/** Why a version was saved. */
export const VERSION_KINDS = [
  /** Saved by Reda during the work. */
  'automatic',
  /** Saved and named by the user. */
  'named',
  /** Saved because an AI assistant was about to change something. */
  'before-ai',
  /** Saved because files were about to be renamed, deleted or changed all at once. */
  'before-change',
  /** The files after that. */
  'changed',
  /** Saved because an older version was about to come back. */
  'before-restore',
  /** The text after a file or a passage of an older version came back. */
  'restored',
  /** The text after another branch was merged into this one. */
  'merged',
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

/** A passage or a whole file that two branches have changed in different ways. */
export interface MergeQuestion {
  file: string;
  /** The passage; null for a file that is no text, such as an image. */
  passage: PassageConflict | null;
}

/** The two versions that a merge joins, to notice when a branch has changed since the plan. */
export interface MergeEnds {
  from: Pick<Branch, 'id' | 'newest'>;
  into: Pick<Branch, 'id' | 'newest'>;
}

/** What happens when a branch is merged into the current one. */
export interface MergePlan {
  /** The branch that is merged, and the one that receives its changes. */
  from: Branch;
  into: Branch;
  /** The files that change, also those with a question. */
  files: string[];
  /** What the user has to decide first. */
  questions: MergeQuestion[];
}

/** A file that is different now from what it was in a version. */
export interface FileChange {
  /** Path relative to the project folder, with "/" on every system. */
  file: string;
  /** Its name in the version, if it was renamed since then. */
  oldFile?: string;
  /** What happened to it since the version. */
  status: 'changed' | 'added' | 'deleted';
  /** Both texts, "" for one that does not exist. Null for images and data. */
  texts: { before: string; now: string } | null;
}
