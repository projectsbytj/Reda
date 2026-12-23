/**
 * The version history of a project: saved copies of all its files, kept with Git.
 *
 * It works on its own Git repository in the hidden folder .reda/history. A project that uses
 * Git itself keeps its own commits, branches and staged files, because its .git folder is
 * never touched. Git does not have to be installed: isomorphic-git is Git written in
 * JavaScript. Normal Git can read the history too:
 *
 *   git --git-dir=.reda/history log
 *
 * Every version is a commit on the branch "main". Commits are written directly from the files,
 * without Git's staging area, so there is no second state that could get out of step.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { deflate } from 'node:zlib';
import git from 'isomorphic-git';
import { createHiddenFolder } from '../project/hiddenFolder.ts';
import {
  decodeText,
  encodeText,
  findFiles,
  isDocumentFile,
  isTextFile,
  ProjectFileError,
  readTextFile,
  resolveInside,
  resolveNewFile,
} from '../project/projectFiles.ts';
import type { Passage } from './compareTexts.ts';
import {
  VERSION_KINDS,
  type FileChange,
  type Version,
  type VersionKind,
  type VersionList,
} from './version.ts';

/** Hidden folder for what Reda keeps in a project. */
const REDA_FOLDER = '.reda';
const BRANCH = 'refs/heads/main';
/** No name or email address of the user, because a history may be shared with the folder. */
const AUTHOR = { name: 'Reda', email: 'reda@localhost' };
/** The line in a commit message that says why the version was saved. */
const KIND_LINE = /^Reda-Kind: (\S+)$/m;

/** Versions that are listed at once. */
const PAGE = 200;
const MAX_NAME_LENGTH = 100;
/**
 * Limits for someone who opens a whole disk or a folder with videos. Without them, the first
 * version would copy everything.
 */
const MAX_FILE_BYTES = 50 * 1024 ** 2;
const MAX_TOTAL_BYTES = 500 * 1024 ** 2;

/** How long to wait for another program, such as the MCP server, that saves a version. */
const LOCK_WAIT_MS = 10_000;
/** After this time, a lock counts as left behind, whatever its program is doing. */
const LOCK_STALE_MS = 2 * 60_000;
/** A file changed this recently could change again without getting a new time. */
const RECENT_MS = 2000;

const compress = promisify(deflate);
const codeOf = (error: unknown) => (error as NodeJS.ErrnoException).code;

/** True when the program with this number does not run anymore; false when that is unknown. */
function hasEnded(pid: string): boolean {
  if (!/^\d+$/.test(pid)) return false;
  try {
    // Signal 0 only checks whether the program exists.
    process.kill(Number(pid), 0);
    return false;
  } catch (error) {
    return codeOf(error) === 'ESRCH';
  }
}

/**
 * Writes a file completely or not at all, by renaming a finished copy. Git never writes an
 * object that exists again, so half an object after a power cut would stay damaged forever.
 */
async function writeWhole(
  file: string,
  data: string | Uint8Array,
  options?: Parameters<typeof fs.writeFile>[2],
): Promise<void> {
  const copy = `${file}.${process.pid}.tmp`;
  await fs.writeFile(copy, data, options);
  for (let attempt = 1; ; attempt++) {
    try {
      return await fs.rename(copy, file);
    } catch (error) {
      // On Windows, a virus scanner can hold a file for a moment.
      if (attempt === 10 || !['EPERM', 'EACCES', 'EBUSY'].includes(codeOf(error) ?? '')) {
        await fs.rm(copy, { force: true });
        throw error;
      }
      await sleep(20 * attempt);
    }
  }
}

/** The file system for isomorphic-git, with the safe way of writing. */
const gitFs = { promises: { ...fs, writeFile: writeWhole } };

/** A file that was looked at before, to skip it while its size and time stay the same. */
interface KnownFile {
  size: number;
  mtimeMs: number;
  oid: string;
  /** True when its contents are in the history. */
  isStored: boolean;
}

/** Contents of files by path: the id that Git gives them. */
type Snapshot = Map<string, string>;

/** The history of one project folder. */
export class History {
  readonly #root: string;
  readonly #gitdir: string;
  readonly #known = new Map<string, KnownFile>();
  #queue: Promise<unknown> = Promise.resolve();

  /** @param root Full path of the project folder. Nothing is created yet. */
  constructor(root: string) {
    this.#root = root;
    this.#gitdir = path.join(root, REDA_FOLDER, 'history');
  }

  /**
   * Saves a version if something has changed since the last one.
   *
   * @returns False when there was nothing to save.
   */
  async record(kind: Exclude<VersionKind, 'named'>, name: string): Promise<boolean> {
    return this.#inTurn(async () => {
      // A folder without documents is not a LaTeX project, so nothing is created in it.
      if (!(await this.#hasDocuments())) return false;
      return this.#locked(() => this.#commit(kind, name));
    });
  }

  /** Saves the current state under a name, also when nothing has changed. */
  async saveNamed(name: string): Promise<void> {
    const title = name.replace(/\s+/g, ' ').trim();
    if (title === '') throw new ProjectFileError('Give the version a name first.');
    if (title.length > MAX_NAME_LENGTH) {
      throw new ProjectFileError(`The name can have at most ${MAX_NAME_LENGTH} characters.`);
    }
    await this.#inTurn(async () => {
      if (!(await this.#hasDocuments())) {
        throw new ProjectFileError('This folder has no LaTeX files, so there is nothing to save.');
      }
      await this.#locked(() => this.#commit('named', title));
    });
  }

  /**
   * Lists versions, the newest first.
   *
   * @param before Id of a version, to list the ones before it.
   */
  async list(before?: string): Promise<VersionList> {
    return this.#inTurn(async () => {
      const start = before === undefined ? await this.#head() : await this.#parentOf(before);
      if (!start) return { versions: [], hasOlder: false };
      const log = await git.log({
        fs: gitFs,
        gitdir: this.#gitdir,
        ref: start,
        depth: PAGE + 1,
      });
      const versions = log.slice(0, PAGE).map(({ oid, commit }): Version => {
        const kind = KIND_LINE.exec(commit.message)?.[1];
        return {
          id: oid,
          // Someone can add a commit with normal Git; it is shown like a named version.
          kind: VERSION_KINDS.find((known) => known === kind) ?? 'named',
          name: commit.message.split('\n', 1)[0] ?? '',
          time: commit.committer.timestamp * 1000,
        };
      });
      return { versions, hasOlder: log.length > PAGE };
    });
  }

  /** Lists the files that are different now, with both texts. */
  async compare(id: string): Promise<FileChange[]> {
    return this.#inTurn(async () => {
      const before = await this.#filesOf(id);
      const now = await this.#scan(false);
      const changes: FileChange[] = [];
      for (const file of [...new Set([...before.keys(), ...now.keys()])].sort((a, b) =>
        a.localeCompare(b),
      )) {
        const oid = before.get(file);
        if (oid === now.get(file)) continue;
        changes.push({
          file,
          status: !oid ? 'added' : now.has(file) ? 'changed' : 'deleted',
          texts: await this.#textsOf(file, oid, now.has(file)),
        });
      }
      return changes;
    });
  }

  /**
   * Brings a version back. The current state is saved first, so this can be undone. Files that
   * were added since then stay, because deleting them could lose something.
   *
   * @param file Only this file; leave it out for the whole version.
   * @returns The files that were written.
   */
  async restore(id: string, file?: string): Promise<string[]> {
    return this.#inTurn(() =>
      this.#locked(async () => {
        const before = await this.#filesOf(id);
        if (file !== undefined && !before.has(file)) {
          throw new ProjectFileError(`${file} is not in this version.`);
        }
        const now = await this.#scan(false);
        const wanted = [...before].filter(
          ([name, oid]) => (file === undefined || name === file) && now.get(name) !== oid,
        );
        // All checks come before the first change, so a refusal leaves the project as it was.
        const targets = [];
        for (const [name, oid] of wanted)
          targets.push({ name, oid, target: await this.#target(name) });

        await this.#commit('before-restore', 'Before restoring');
        for (const { oid, target } of targets) {
          await fs.mkdir(path.dirname(target), { recursive: true });
          await fs.writeFile(target, await this.#read(oid));
        }
        await this.#commit('restored', `Restored ${file ?? (await this.#describe(id))}`);
        return targets.map(({ name }) => name);
      }),
    );
  }

  /**
   * Brings one passage back and keeps the rest of the file.
   *
   * @param passage As compareTexts found it. It is refused if the text has changed since.
   */
  async restorePassage(
    file: string,
    passage: Pick<Passage, 'from' | 'to' | 'oldText' | 'newText'>,
  ): Promise<string[]> {
    return this.#inTurn(() =>
      this.#locked(async () => {
        const fullPath = await resolveInside(this.#root, file);
        const { text, format } = await readTextFile(fullPath);
        const { from, to, oldText, newText } = passage;
        if (text.slice(from, to) !== newText) {
          throw new ProjectFileError(
            `${file} has changed in the meantime. Select the version again and try once more.`,
          );
        }
        await this.#commit('before-restore', 'Before restoring');
        const restored = text.slice(0, from) + oldText + text.slice(to);
        await fs.writeFile(fullPath, encodeText(restored, format), 'utf8');
        await this.#commit('restored', `Restored a passage of ${file}`);
        return [file];
      }),
    );
  }

  /** Saves the files as a commit. Returns false if they are the same as in the last one. */
  async #commit(kind: VersionKind, name: string): Promise<boolean> {
    const files = await this.#scan(true);
    const tree = await this.#writeTree(files);
    const parent = await this.#head();
    if (parent && kind !== 'named') {
      const last = await git.readCommit({ fs: gitFs, gitdir: this.#gitdir, oid: parent });
      if (last.commit.tree === tree) return false;
    }
    const signature = {
      ...AUTHOR,
      timestamp: Math.floor(Date.now() / 1000),
      timezoneOffset: new Date().getTimezoneOffset(),
    };
    const oid = await git.writeCommit({
      fs: gitFs,
      gitdir: this.#gitdir,
      commit: {
        message: `${name}\n\nReda-Kind: ${kind}\n`,
        tree,
        parent: parent ? [parent] : [],
        author: signature,
        committer: signature,
      },
    });
    // Last, so that the history always points to a complete version.
    await this.#writeRef(BRANCH, oid);
    if (kind === 'named') await this.#tag(name, oid);
    return true;
  }

  /** Marks a named version with a Git tag, so that other Git programs show the name too. */
  async #tag(name: string, oid: string): Promise<void> {
    // Git allows few characters in the name of a tag; the full name is in the commit.
    const words = name.normalize('NFKD').match(/[a-z0-9]+/gi) ?? ['version'];
    await this.#writeRef(`refs/tags/${words.join('-')}-${oid.slice(0, 7)}`, oid);
  }

  async #writeRef(ref: string, value: string): Promise<void> {
    await git.writeRef({ fs: gitFs, gitdir: this.#gitdir, ref, value, force: true });
  }

  /** Id of the newest version, or null if there is none. */
  async #head(): Promise<string | null> {
    try {
      return await git.resolveRef({ fs: gitFs, gitdir: this.#gitdir, ref: BRANCH });
    } catch (error) {
      if (error instanceof git.Errors.NotFoundError) return null;
      throw error;
    }
  }

  async #parentOf(id: string): Promise<string | undefined> {
    return (await this.#readCommit(id)).parent[0];
  }

  /** Words for a version in the name of the one that restores it. */
  async #describe(id: string): Promise<string> {
    const { message } = await this.#readCommit(id);
    const isNamed = KIND_LINE.exec(message)?.[1] === 'named';
    return isNamed ? `"${message.split('\n', 1)[0]}"` : 'an older version';
  }

  async #readCommit(id: string) {
    // Ids come from the interface. Anything else than an id could be a path.
    if (!/^[0-9a-f]{40}$/.test(id)) throw new ProjectFileError('This version does not exist.');
    try {
      return (await git.readCommit({ fs: gitFs, gitdir: this.#gitdir, oid: id })).commit;
    } catch (error) {
      if (!(error instanceof git.Errors.NotFoundError)) throw error;
      throw new ProjectFileError('This version does not exist anymore.');
    }
  }

  /** The files in a version. */
  async #filesOf(id: string): Promise<Snapshot> {
    const files: Snapshot = new Map();
    const search = async (oid: string, prefix: string): Promise<void> => {
      const { tree } = await git.readTree({ fs: gitFs, gitdir: this.#gitdir, oid });
      for (const entry of tree) {
        if (entry.type === 'tree') await search(entry.oid, `${prefix}${entry.path}/`);
        // Another program could have added other files; Reda only handles its own kinds.
        else if (entry.type === 'blob' && isDocumentFile(entry.path)) {
          files.set(prefix + entry.path, entry.oid);
        }
      }
    };
    await search((await this.#readCommit(id)).tree, '');
    return files;
  }

  /** Contents of a file in the history. */
  async #read(oid: string): Promise<Uint8Array> {
    return (await git.readBlob({ fs: gitFs, gitdir: this.#gitdir, oid })).blob;
  }

  /** Both texts of a file, or null when it is not a text that Reda can show. */
  async #textsOf(
    file: string,
    oid: string | undefined,
    existsNow: boolean,
  ): Promise<FileChange['texts']> {
    if (!isTextFile(file)) return null;
    try {
      return {
        before: oid ? decodeText(await this.#read(oid), file).text : '',
        now: existsNow ? (await readTextFile(path.join(this.#root, file))).text : '',
      };
    } catch (error) {
      // Not UTF-8. It can still be restored as a whole.
      if (error instanceof ProjectFileError) return null;
      throw error;
    }
  }

  /**
   * Returns the full path to restore a file to. The history is only a folder in the project,
   * so in a project from someone else it can contain anything, such as "../" in a name.
   */
  async #target(file: string): Promise<string> {
    const { target } = await resolveNewFile(this.#root, file);
    const stats = await fs.lstat(target).catch(() => null);
    if (stats && !stats.isFile()) {
      throw new ProjectFileError(
        `${file} cannot be restored, because it is not a normal file now.`,
      );
    }
    return target;
  }

  async #hasDocuments(): Promise<boolean> {
    return (await findFiles(this.#root, isTextFile)).files.length > 0;
  }

  /**
   * Looks at all files of the project.
   *
   * @param store True to put the contents of new and changed files into the history.
   */
  async #scan(store: boolean): Promise<Snapshot> {
    const { files, complete } = await findFiles(this.#root, isDocumentFile);
    const names = new Set(files.map((file) => file.toLowerCase()));
    const found: Snapshot = new Map();
    let total = 0;
    for (const file of files) {
      // A PDF next to a .tex file with the same name is its output, which can be made again.
      if (/\.pdf$/i.test(file) && names.has(file.toLowerCase().replace(/pdf$/, 'tex'))) continue;
      const stats = await fs.stat(path.join(this.#root, file)).catch(() => null);
      if (!stats || stats.size > MAX_FILE_BYTES) continue;
      total += stats.size;
      if (!complete || total > MAX_TOTAL_BYTES) {
        throw new ProjectFileError(
          'This folder is too large for a version history. Open the folder of one document instead.',
        );
      }
      const oid = await this.#idOf(file, stats, store);
      if (oid) found.set(file, oid);
    }
    return found;
  }

  /** Returns the id of a file's contents, or null if the file has just been deleted. */
  async #idOf(
    file: string,
    { size, mtimeMs }: { size: number; mtimeMs: number },
    store: boolean,
  ): Promise<string | null> {
    const known = this.#known.get(file);
    if (known?.size === size && known.mtimeMs === mtimeMs && (known.isStored || !store)) {
      return known.oid;
    }
    const isRecent = Date.now() - mtimeMs < RECENT_MS;
    let data: Uint8Array;
    try {
      data = await fs.readFile(path.join(this.#root, file));
    } catch (error) {
      if (codeOf(error) === 'ENOENT') return null;
      throw error;
    }
    // This is how Git stores contents. Doing it here instead of in isomorphic-git keeps the
    // window responsive with large images, because Node.js compresses on another thread.
    const object = Buffer.concat([Buffer.from(`blob ${data.length}\0`), data]);
    const oid = createHash('sha1').update(object).digest('hex');
    if (store) {
      const place = path.join(this.#gitdir, 'objects', oid.slice(0, 2), oid.slice(2));
      if (!(await fs.stat(place).catch(() => null))) {
        await fs.mkdir(path.dirname(place), { recursive: true });
        await writeWhole(place, await compress(object));
      }
    }
    if (isRecent) this.#known.delete(file);
    else this.#known.set(file, { size, mtimeMs, oid, isStored: store });
    return oid;
  }

  /** Writes the folders of a snapshot and returns the id of the outermost one. */
  async #writeTree(files: Snapshot): Promise<string> {
    const folders = new Map<string, Snapshot>();
    const tree = [];
    for (const [file, oid] of files) {
      const slash = file.indexOf('/');
      if (slash === -1) {
        tree.push({ mode: '100644', path: file, oid, type: 'blob' as const });
        continue;
      }
      const folder = file.slice(0, slash);
      if (!folders.has(folder)) folders.set(folder, new Map());
      folders.get(folder)!.set(file.slice(slash + 1), oid);
    }
    for (const [folder, contents] of folders) {
      const oid = await this.#writeTree(contents);
      tree.push({ mode: '040000', path: folder, oid, type: 'tree' as const });
    }
    return git.writeTree({ fs: gitFs, gitdir: this.#gitdir, tree });
  }

  /** Creates the empty history if it is not there yet. */
  async #prepare(folder: string): Promise<void> {
    await createHiddenFolder(folder);
    await fs.mkdir(this.#gitdir, { recursive: true });
    // In a project from someone else, the folder could be a link to another place.
    const place = await fs.realpath(this.#gitdir);
    const expected = path.join(await fs.realpath(this.#root), REDA_FOLDER, 'history');
    if (place !== expected) {
      throw new ProjectFileError('The folder .reda is a link, so Reda cannot save versions in it.');
    }
    // Keeps the history out of the user's own Git repository, without changing their files.
    await fs.writeFile(path.join(folder, '.gitignore'), '*\n', { flag: 'wx' }).catch(() => {});
  }

  /**
   * Runs a task while no other program changes the history. The app and the MCP server are
   * separate programs, and without this, one could remove the version of the other.
   */
  async #locked<T>(task: () => Promise<T>): Promise<T> {
    const folder = path.join(this.#root, REDA_FOLDER);
    await this.#prepare(folder);
    const lock = path.join(folder, 'history.lock');
    const deadline = Date.now() + LOCK_WAIT_MS;
    for (;;) {
      try {
        await fs.writeFile(lock, `${process.pid}`, { flag: 'wx' });
        break;
      } catch (error) {
        // Windows reports EPERM for a moment after the other program has removed its lock.
        if (codeOf(error) !== 'EEXIST' && codeOf(error) !== 'EPERM') throw error;
        const stats = await fs.stat(lock).catch(() => null);
        const isLeftBehind =
          stats &&
          (Date.now() - stats.mtimeMs > LOCK_STALE_MS ||
            hasEnded(await fs.readFile(lock, 'utf8').catch(() => '')));
        if (isLeftBehind) await fs.rm(lock, { force: true });
        else if (Date.now() < deadline) await sleep(100);
        else if (!stats) throw error;
        else {
          throw new ProjectFileError(
            'Another program is saving a version of this project. Try again in a moment.',
          );
        }
      }
    }
    try {
      // Does nothing when the history exists.
      await git.init({ fs: gitFs, gitdir: this.#gitdir, bare: true, defaultBranch: 'main' });
      return await task();
    } finally {
      await fs.rm(lock, { force: true });
    }
  }

  /** Runs one task after the other, so that each sees the result of the one before. */
  #inTurn<T>(task: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(task);
    // The next task must also run when this one fails.
    this.#queue = result.catch(() => {});
    return result;
  }
}
