/**
 * Decides when Reda makes second copies, and remembers where they go and when the last one was.
 *
 * Everything happens in the background, one project after the other and one file after the other.
 * Node.js reads and writes files with only four threads for the whole program, and a network
 * drive that is gone can block one for half a minute. So the copies never use more than one.
 */

import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { listProjectFiles, ProjectFileError } from '../project/projectFiles.ts';
import { writeWhole } from '../project/writeWhole.ts';
import { codeOf, keyOf, placeId, preparePlace, problemWithPlace, readJson } from './copyFolder.ts';
import { copyProject } from './copyProject.ts';
import type { LeftOut, SecondCopyState } from './secondCopy.ts';

/** Several versions often follow each other at once, for example before and after a restore. */
const SETTLE_MS = 1000;
/** How often Reda looks for a drive that is missing, or for files that were in use. */
const RETRY_MS = 60_000;
/** How long the user waits for the end of a running copy after changing the settings. */
const INTERRUPT_MS = 2000;
/** A project that was not copied for long is forgotten after this many others. */
const MAX_PROJECTS = 200;

/** What is known about one project, for the times when its copy cannot be reached. */
interface ProjectTimes {
  since: number;
  lastCopy: number | null;
}

/** What is remembered between sessions, in a file of its own. */
interface Stored {
  /** A random id for this computer. It only goes into the hash that names a copy. */
  computer: string;
  isOn: boolean;
  /** Full path of the folder with all copies, and the id in it. */
  place: { folder: string; id: string } | null;
  /** By the key of the project. */
  projects: Record<string, ProjectTimes>;
}

/** How the last attempt for a project ended. */
interface Outcome {
  problem: string | null;
  isWaiting: boolean;
  leftOut: LeftOut[];
  isSameDisk: boolean;
  /** True if Reda tries again after a while, without a new version. */
  isRepeated: boolean;
}

const NOTHING_WRONG: Outcome = {
  problem: null,
  isWaiting: false,
  leftOut: [],
  isSameDisk: false,
  isRepeated: false,
};

export interface SecondCopiesOptions {
  /** Called when the state of the open project may have changed. */
  onChange?: () => void;
  settleMs?: number;
  retryMs?: number;
}

/** Explains in plain words why a copy failed. */
export function explainCopyError(error: unknown): string {
  if (error instanceof ProjectFileError) return error.message;
  switch (codeOf(error)) {
    case 'ENOSPC':
    case 'EDQUOT':
      return 'There is no room left in the folder for the second copies. Make room there, or choose another folder.';
    case 'EROFS':
      return 'The drive for the second copies is write-protected. Choose another folder.';
    case 'EACCES':
    case 'EPERM':
      return 'Reda may not write in the folder for the second copies. Allow it, or choose another folder.';
    case 'EBUSY':
      return 'Another program is using the second copy. Reda tries again in a moment.';
    default:
      return `The second copy stopped before it was complete. Reda tries again in a moment. (${error instanceof Error ? error.message : String(error)})`;
  }
}

/** Reads what was remembered. Anything missing or invalid gets its default value. */
async function readStored(file: string): Promise<Stored> {
  const { computer, isOn, place, projects } = await readJson(file);
  const { folder, id } = Object(place) as Record<string, unknown>;
  const isTime = (value: unknown) => typeof value === 'number' && Number.isFinite(value);
  return {
    computer: typeof computer === 'string' ? computer : randomUUID(),
    isOn: isOn === true,
    place: typeof folder === 'string' && typeof id === 'string' ? { folder, id } : null,
    projects: Object.fromEntries(
      Object.entries(Object(projects) as Record<string, ProjectTimes | null>).filter(
        (entry): entry is [string, ProjectTimes] =>
          isTime(entry[1]?.since) && (entry[1]?.lastCopy === null || isTime(entry[1]?.lastCopy)),
      ),
    ),
  };
}

/** True when two folders are on the same disk; false when that is unknown. */
async function areOnSameDisk(one: string, other: string): Promise<boolean> {
  try {
    const options = { bigint: true } as const;
    return (await fs.stat(one, options)).dev === (await fs.stat(other, options)).dev;
  } catch {
    return false;
  }
}

/** The second copies of all projects. */
export class SecondCopies {
  readonly #file: string;
  readonly #onChange: () => void;
  readonly #settleMs: number;
  readonly #retryMs: number;
  #stored: Promise<Stored> | undefined;
  #saving: Promise<void> = Promise.resolve();
  /** Full path of the open project. */
  #open: string | null = null;
  /** Projects that need a copy. */
  readonly #waiting = new Set<string>();
  /** Projects that get another attempt after a while. */
  readonly #retry = new Set<string>();
  readonly #outcomes = new Map<string, Outcome>();
  /** The keys of projects, which never change while Reda runs. */
  readonly #keys = new Map<string, string>();
  /** For each project, the parts of the history that were compared already. */
  readonly #checked = new Map<string, Set<string>>();
  #running: Promise<void> | null = null;
  /** The project that is being copied now. */
  #copying: string | null = null;
  #stop = new AbortController();
  #startTimer: ReturnType<typeof setTimeout> | undefined;
  #retryTimer: ReturnType<typeof setTimeout> | undefined;
  #isFinished = false;

  /** @param file Full path of the file that remembers the choices. */
  constructor(file: string, options: SecondCopiesOptions = {}) {
    this.#file = file;
    this.#onChange = options.onChange ?? (() => {});
    this.#settleMs = options.settleMs ?? SETTLE_MS;
    this.#retryMs = options.retryMs ?? RETRY_MS;
  }

  /** Says which project is open. Its state is the one that the user sees. */
  setOpen(root: string): void {
    this.#open = root;
    this.#onChange();
  }

  /** The state of the open project. Only from memory, so that a missing drive never delays it. */
  async state(): Promise<SecondCopyState> {
    const { isOn, place, projects } = await this.#read();
    const root = this.#open;
    const key = root === null ? undefined : this.#keys.get(root);
    const times = key === undefined ? undefined : projects[key];
    const { problem, isWaiting, leftOut, isSameDisk } =
      (isOn && root !== null && this.#outcomes.get(root)) || NOTHING_WRONG;
    return {
      problem,
      isWaiting,
      leftOut,
      isSameDisk,
      isOn,
      folder: place?.folder ?? null,
      isCopying: root !== null && this.#copying === root,
      lastCopy: times?.lastCopy ?? null,
      since: times?.since ?? null,
    };
  }

  /** The folder that the user has chosen for all copies, or null. */
  async place(): Promise<string | null> {
    return (await this.#read()).place?.folder ?? null;
  }

  /** Uses a folder for all copies from now on, and starts with the open project. */
  async choose(chosen: string): Promise<void> {
    const folder = await fs.realpath(chosen);
    const problem = this.#open === null ? null : problemWithPlace(this.#open, folder);
    if (problem) throw new ProjectFileError(problem);
    let id: string;
    try {
      id = await preparePlace(folder);
    } catch (error) {
      throw new ProjectFileError(explainCopyError(error));
    }
    await this.#interrupt();
    await this.#change((stored) => ({
      isOn: true,
      place: { folder, id },
      // The times belong to the copies in the old folder.
      projects: stored.place?.id === id ? stored.projects : {},
    }));
    this.#outcomes.clear();
    this.#checked.clear();
    if (this.#open !== null) this.request(this.#open);
  }

  /** Turns the copies on or off. The copies that exist stay where they are. */
  async setOn(isOn: boolean): Promise<void> {
    if (!isOn) await this.#interrupt();
    await this.#change((stored) => ({ isOn: isOn && stored.place !== null }));
    this.#outcomes.clear();
    if (isOn && this.#open !== null) this.request(this.#open);
  }

  /** Asks for a new copy of a project, for example after a version was saved. */
  request(root: string): void {
    if (this.#isFinished) return;
    this.#waiting.add(root);
    this.#startTimer ??= setTimeout(() => this.#start(), this.#settleMs);
  }

  /**
   * Makes the copies that are still missing, because Reda is being closed. What does not fit in
   * the time is left for the next start.
   */
  async finish(limitMs: number): Promise<void> {
    this.#isFinished = true;
    clearTimeout(this.#retryTimer);
    const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    // Again after a running copy, which may have started before the last version was saved.
    const work = async () => {
      while (this.#running || this.#waiting.size > 0) {
        this.#start();
        await this.#running;
      }
    };
    const working = work();
    await Promise.race([working, pause(limitMs)]);
    this.#waiting.clear();
    this.#stop.abort();
    // A moment for closing the files. A drive that does not answer cannot be interrupted.
    await Promise.race([working, pause(500)]);
  }

  /** Stops a running copy. The next one goes on where it was. */
  async #interrupt(): Promise<void> {
    this.#waiting.clear();
    this.#retry.clear();
    this.#stop.abort();
    // A drive that does not answer cannot be interrupted, and the user must not wait for it.
    await Promise.race([
      this.#running,
      new Promise((resolve) => setTimeout(resolve, INTERRUPT_MS)),
    ]);
    this.#stop = new AbortController();
  }

  #start(): void {
    clearTimeout(this.#startTimer);
    this.#startTimer = undefined;
    this.#running ??= this.#work().finally(() => {
      this.#running = null;
      // A request that came at the very end.
      if (this.#waiting.size > 0 && !this.#isFinished) this.#start();
    });
  }

  async #work(): Promise<void> {
    const { signal } = this.#stop;
    for (const root of this.#waiting) {
      if (signal.aborted) return;
      this.#waiting.delete(root);
      this.#retry.delete(root);
      const { isOn, place } = await this.#read();
      if (!isOn || !place) continue;
      this.#copying = root;
      this.#onChange();
      const outcome = await this.#copy(root, place, signal);
      this.#copying = null;
      if (outcome) {
        this.#outcomes.set(root, outcome);
        if (outcome.isRepeated) this.#tryAgain(root);
      }
      this.#onChange();
    }
  }

  #tryAgain(root: string): void {
    this.#retry.add(root);
    if (this.#isFinished) return;
    clearTimeout(this.#retryTimer);
    this.#retryTimer = setTimeout(() => {
      for (const waiting of this.#retry) this.#waiting.add(waiting);
      this.#start();
    }, this.#retryMs);
  }

  /** Copies one project. Returns null if it was interrupted. Never throws. */
  async #copy(
    root: string,
    place: { folder: string; id: string },
    signal: AbortSignal,
  ): Promise<Outcome | null> {
    const wait = (problem: string): Outcome => ({
      ...NOTHING_WRONG,
      problem,
      isWaiting: true,
      isRepeated: true,
    });
    const missing = 'The folder for the second copies is not there now. ';
    try {
      const problem = problemWithPlace(root, place.folder);
      if (problem) return { ...NOTHING_WRONG, problem };
      // A folder without documents is not a LaTeX project, so nothing is created in it.
      if ((await listProjectFiles(root)).length === 0) return NOTHING_WRONG;

      const { computer } = await this.#read();
      const key =
        this.#keys.get(root) ??
        (await keyOf(root, computer).catch((error: unknown) => {
          if (error instanceof ProjectFileError) throw error;
          throw new ProjectFileError(
            'Reda cannot write in the folder of this project, which it must do before it can copy it.',
          );
        }));
      this.#keys.set(root, key);
      if (!(await this.#read()).projects[key]) {
        await this.#remember(key, { since: Date.now(), lastCopy: null });
      }

      const found = await placeId(place.folder);
      if (found !== place.id) {
        const isThere = (await fs.stat(place.folder).catch(() => null)) !== null;
        return wait(
          isThere
            ? // Another USB drive can have the same letter, and an empty folder can wait for a drive.
              'Another drive seems to be connected, because Reda does not find its copies in the folder. If this is the right folder, choose it again.'
            : `${missing}Reda makes the copy when it is back.`,
        );
      }
      const checked = this.#checked.get(key) ?? new Set<string>();
      this.#checked.set(key, checked);
      try {
        const { leftOut, isWorthRepeating } = await copyProject(root, place.folder, key, {
          signal,
          checked,
        });
        await this.#remember(key, { lastCopy: Date.now() });
        const isSameDisk = await areOnSameDisk(root, place.folder);
        return { ...NOTHING_WRONG, leftOut, isSameDisk, isRepeated: isWorthRepeating };
      } catch (error) {
        if (signal.aborted) return null;
        // Not everything may have reached the drive before it disappeared.
        checked.clear();
        if ((await placeId(place.folder)) !== place.id) {
          return wait(`${missing}Reda completes the copy when it is back.`);
        }
        throw error;
      }
    } catch (error) {
      if (signal.aborted) return null;
      const problem = explainCopyError(error);
      // These say what the user has to change, so waiting alone does not help.
      if (error instanceof ProjectFileError) return { ...NOTHING_WRONG, problem };
      console.error('Making a second copy', error);
      return { ...NOTHING_WRONG, problem, isRepeated: true };
    }
  }

  async #remember(key: string, times: Partial<ProjectTimes>): Promise<void> {
    await this.#change(({ projects }) => {
      const before = projects[key] ?? { since: Date.now(), lastCopy: null };
      const all = Object.entries({ ...projects, [key]: { ...before, ...times } });
      const newest = ([, { since, lastCopy }]: [string, ProjectTimes]) => lastCopy ?? since;
      all.sort((a, b) => newest(b) - newest(a));
      return { projects: Object.fromEntries(all.slice(0, MAX_PROJECTS)) };
    });
  }

  #read(): Promise<Stored> {
    this.#stored ??= readStored(this.#file);
    return this.#stored;
  }

  /** Changes what is remembered, and saves it. */
  async #change(change: (stored: Stored) => Partial<Stored>): Promise<void> {
    const stored = await this.#read();
    Object.assign(stored, change(stored));
    this.#onChange();
    this.#saving = this.#saving
      .then(async () => {
        await fs.mkdir(path.dirname(this.#file), { recursive: true });
        await writeWhole(this.#file, `${JSON.stringify(stored, null, 2)}\n`);
      })
      // The copies themselves matter more than remembering their times.
      .catch((error: unknown) => console.error('Remembering the second copies', error));
    await this.#saving;
  }
}
