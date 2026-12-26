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
 * Every version is a commit. It goes on the branch that Git's HEAD names, "main" at first. Going
 * back to an older version starts another branch there, so the newer text stays where it is.
 * Commits are written directly from the files, without Git's staging area, so there is no second
 * state that could get out of step.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { deflate } from 'node:zlib';
import git from 'isomorphic-git';
import { isPrintable } from '../latex/codeListing.ts';
import { usedCodeFiles } from '../project/codeFiles.ts';
import { prepareRedaFolder, REDA_FOLDER } from '../project/hiddenFolder.ts';
import { withLock } from '../project/withLock.ts';
import { writeWhole } from '../project/writeWhole.ts';
import {
  decodeText,
  encodeText,
  findFiles,
  isDocumentFile,
  isInside,
  isTextFile,
  ProjectFileError,
  readTextFile,
  resolveInside,
  resolveNewFile,
} from '../project/projectFiles.ts';
import type { Passage } from './compareTexts.ts';
import { chooseText, mergeTexts, type MergeChoice, type MergePart } from './mergeTexts.ts';
import {
  VERSION_KINDS,
  type Branch,
  type FileChange,
  type MergeEnds,
  type MergePlan,
  type MergeQuestion,
  type Version,
  type VersionKind,
  type VersionList,
} from './version.ts';

/** True for the files that the history keeps. Of program code, it keeps what documents print. */
const isHistoryFile = (file: string) => isDocumentFile(file) || isPrintable(file);

/** The branch of a new history. */
const FIRST_BRANCH = 'main';
/** Branches that nobody has named are called "branch-2", "branch-3" and so on. */
const NUMBERED_BRANCH = /^branch-(\d+)$/;
/** File in the history with the names that users gave to branches; Git allows few characters. */
export const NAMES_FILE = 'reda-branches.json';
/** No name or email address of the user, because a history may be shared with the folder. */
const AUTHOR = { name: 'Reda', email: 'reda@localhost' };
/** The line in a commit message that says why the version was saved. */
const KIND_LINE = /^Reda-Kind: (\S+)$/m;
/** The line that says which file got another name: the old and the new one. */
const RENAMED_LINE = /^Reda-Renamed: (.+)$/m;

/** Versions that are listed when nothing else is asked for. */
const PAGE = 200;
const MAX_NAME_LENGTH = 100;
/**
 * Limits for someone who opens a whole disk or a folder with videos. Without them, the first
 * version would copy everything.
 */
const MAX_FILE_BYTES = 50 * 1024 ** 2;
const MAX_TOTAL_BYTES = 500 * 1024 ** 2;

/** A file changed this recently could change again without getting a new time. */
const RECENT_MS = 2000;

const compress = promisify(deflate);
const codeOf = (error: unknown) => (error as NodeJS.ErrnoException).code;

/**
 * The file system for isomorphic-git, with the safe way of writing. Git never writes an object
 * that exists again, so half an object after a power cut would stay damaged forever.
 */
const gitFs = { promises: { ...fs, writeFile: writeWhole } };

/** A file that was looked at before, to skip it while its size and time stay the same. */
interface KnownFile {
  size: number;
  mtimeMs: number;
  oid: string;
  /** True when its contents are in the history. */
  isStored: boolean;
}

/** A file that is about to be written: its name, the id of its contents and its full path. */
interface Target {
  name: string;
  oid: string;
  target: string;
}

const namesOf = (targets: readonly Target[]) => targets.map(({ name }) => name);

/** A file that a merge changes, with the ids of its contents on both branches. */
interface MergedFile {
  file: string;
  /** Undefined if the current branch does not have it. */
  ours: string | undefined;
  theirs: string;
  /** The joined text, "theirs" to take the whole file, or "question" if the user must choose. */
  content: MergePart[] | 'theirs' | 'question';
}

/** What the user has to decide about a file. */
function questionsIn(file: string, content: MergedFile['content']): MergeQuestion[] {
  if (content === 'question') return [{ file, passage: null }];
  if (content === 'theirs') return [];
  return content.flatMap((part) => (typeof part === 'string' ? [] : [{ file, passage: part }]));
}

/** A file that got another name; both paths are relative to the project folder. */
interface Rename {
  from: string;
  to: string;
}

/** Reads the names in a commit message, which can come from someone else with the project. */
function readRename(line: string | undefined): Rename | null {
  try {
    const [from, to] = JSON.parse(line ?? 'null') as unknown[];
    return typeof from === 'string' && typeof to === 'string' ? { from, to } : null;
  } catch {
    return null;
  }
}

/** Contents of files by path: the id that Git gives them. */
type Snapshot = Map<string, string>;

/** Cleans a name that the user typed, or explains what is wrong with it. */
function checkName(name: string, thing: 'version' | 'branch'): string {
  const title = name.replace(/\s+/g, ' ').trim();
  if (title === '') throw new ProjectFileError(`Give the ${thing} a name first.`);
  if (title.length > MAX_NAME_LENGTH) {
    throw new ProjectFileError(`The name can have at most ${MAX_NAME_LENGTH} characters.`);
  }
  return title;
}

/** The letters and digits of a name, as Git allows them in the name of a branch or tag. */
const plainName = (name: string) => (name.normalize('NFKD').match(/[a-z0-9]+/gi) ?? []).join('-');

/** The history of one project folder. */
export class History {
  readonly #root: string;
  readonly #gitdir: string;
  readonly #known = new Map<string, KnownFile>();
  /** Versions that were read before. A commit never changes, so they stay right. */
  readonly #versions = new Map<string, Version>();
  /** The renamed file for each of those versions that has one. */
  readonly #renames = new Map<string, Rename>();
  #queue: Promise<unknown> = Promise.resolve();

  readonly #onVersion: (() => void) | undefined;

  /**
   * @param root Full path of the project folder. Nothing is created yet.
   * @param onVersion Called after every saved version. More files may change right after it.
   */
  constructor(root: string, onVersion?: () => void) {
    this.#root = root;
    this.#onVersion = onVersion;
    this.#gitdir = path.join(root, REDA_FOLDER, 'history');
  }

  /**
   * Saves a version if something has changed since the last one.
   *
   * @param renamed A file that got another name just before. Comparing with older versions then
   *   finds it again.
   * @returns False when there was nothing to save.
   */
  async record(
    kind: Exclude<VersionKind, 'named'>,
    name: string,
    renamed?: Rename,
  ): Promise<boolean> {
    return this.#inTurn(async () => {
      // A folder without documents is not a LaTeX project, so nothing is created in it.
      if (!(await this.#hasDocuments())) return false;
      return this.#locked(() => this.#commit(kind, name, { renamed }));
    });
  }

  /** Saves the current state under a name, also when nothing has changed. */
  async saveNamed(name: string): Promise<void> {
    const title = checkName(name, 'version');
    await this.#inTurn(async () => {
      if (!(await this.#hasDocuments())) {
        throw new ProjectFileError('This folder has no LaTeX files, so there is nothing to save.');
      }
      await this.#locked(() => this.#commit('named', title));
    });
  }

  /**
   * Lists the newest versions of all branches.
   *
   * @param limit How many versions. It can be more, because the newest of each branch is always
   *   among them.
   */
  async list(limit = PAGE): Promise<VersionList> {
    return this.#inTurn(async () => {
      const branches = await this.#branches();
      const current = await this.#currentBranch();
      const { versions, hasOlder } = await this.#newest(
        branches.map(({ newest }) => newest),
        limit,
      );
      return {
        versions,
        hasOlder,
        branches,
        current: branches.find(({ id }) => id === current) ?? null,
      };
    });
  }

  /** Throws if the newest version of a branch cannot be read completely. */
  async check(): Promise<void> {
    await this.#inTurn(async () => {
      for (const { newest } of await this.#branches()) {
        for (const oid of (await this.#filesOf(newest)).values()) {
          await git.readObject({ fs: gitFs, gitdir: this.#gitdir, oid, format: 'deflated' });
        }
      }
    });
  }

  /** Lists the files that are different now, with both texts. */
  async compare(id: string): Promise<FileChange[]> {
    return this.#inTurn(async () => {
      const before = await this.#filesOf(id);
      const now = await this.#scan(false, before.keys());
      const newNames = await this.#newNames(id, before);
      const oldNames = new Map([...newNames].map(([old, name]) => [name, old]));
      const files = [...before.keys()].map((file) => newNames.get(file) ?? file);
      const changes: FileChange[] = [];
      for (const file of [...new Set([...files, ...now.keys()])].sort((a, b) =>
        a.localeCompare(b),
      )) {
        const oldFile = oldNames.get(file);
        // A new file can have the old name of a renamed one.
        const oid = before.get(oldFile ?? (newNames.has(file) ? '' : file));
        if (!oldFile && oid === now.get(file)) continue;
        changes.push({
          file,
          ...(oldFile && { oldFile }),
          status: !oid ? 'added' : now.has(file) ? 'changed' : 'deleted',
          texts: await this.#textsOf(file, oid, now.has(file)),
        });
      }
      return changes;
    });
  }

  /**
   * Finds the files of a version that have another name now.
   *
   * @returns The new names by the old ones.
   */
  async #newNames(id: string, before: Snapshot): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    let next = await this.#head();
    // Back from the current text. A version on another branch is not on this way.
    while (next && next !== id) {
      const { parents } = await this.#version(next);
      const renamed = this.#renames.get(next);
      if (renamed) {
        const name = names.get(renamed.to) ?? renamed.to;
        names.delete(renamed.to);
        names.set(renamed.from, name);
      }
      next = parents[0] ?? null;
    }
    if (next !== id) return new Map();
    return new Map(
      [...names].filter(([old, name]) => old !== name && before.has(old) && !before.has(name)),
    );
  }

  /**
   * Goes back to a version, or on to another branch. The current state is saved first on its own
   * branch. New versions then go on from the chosen one: on its branch if it is the newest there,
   * and otherwise on a new branch, so that no version is ever replaced.
   *
   * Files that were added since then stay, because deleting them could lose something.
   *
   * @returns The files that were written.
   */
  async restore(id: string): Promise<string[]> {
    return this.#change(async () => {
      const written = await this.#goTo(id);
      const ending = (await this.#branches()).filter(({ newest }) => newest === id);
      const current = await this.#currentBranch();
      // Several branches can end at the same version. Staying on the current one surprises least.
      const branch = ending.find((other) => other.id === current) ?? ending[0];
      if (branch) await this.#switchTo(branch.id);
      else await this.#addBranch(id);
      return written;
    });
  }

  /**
   * Goes on to the newest version of a branch. The current state is saved first on its own branch.
   *
   * @returns The files that were written.
   */
  async switchBranch(branch: string): Promise<string[]> {
    return this.#change(async () => {
      const { newest } = await this.#findBranch(branch);
      // The text already belongs to this branch, so there is nothing to go back to.
      if (branch === (await this.#currentBranch())) return [];
      const written = await this.#goTo(newest);
      await this.#switchTo(branch);
      return written;
    });
  }

  /** Brings one file of a version back, as a new version on the current branch. */
  async restoreFile(id: string, file: string): Promise<string[]> {
    return this.#change(async () => {
      const targets = await this.#targetsOf(id, file);
      await this.#commit('before-restore', 'Before restoring', { also: namesOf(targets) });
      await this.#writeFiles(targets);
      await this.#commit('restored', `Restored ${file}`, { also: namesOf(targets) });
      return targets.map(({ name }) => name);
    });
  }

  /**
   * Starts a branch with a name and goes on there.
   *
   * @param id The version to start from; leave it out to start from the text as it is now.
   * @returns The files that were written.
   */
  async startBranch(name: string, id?: string): Promise<string[]> {
    const title = checkName(name, 'branch');
    return this.#change(async () => {
      await this.#checkFree(title);
      if (id === undefined) {
        if (!(await this.#hasDocuments())) {
          throw new ProjectFileError('This folder has no LaTeX files, so it cannot have branches.');
        }
        await this.#commit('automatic', 'Automatic');
        await this.#addBranch((await this.#head())!, title);
        return [];
      }
      const written = await this.#goTo(id);
      await this.#addBranch(id, title);
      return written;
    });
  }

  /**
   * Looks what merging a branch into the current one would change. The current state is saved
   * first, so that it is one of the two versions that are joined.
   */
  async prepareMerge(branch: string): Promise<MergePlan> {
    return this.#change(async () => {
      const { newest } = await this.#findBranch(branch);
      const also = (await this.#filesOf(newest)).keys();
      await this.#commit('before-restore', 'Before merging', { also });
      const from = await this.#findBranch(branch);
      const into = await this.#findBranch(await this.#currentBranch());
      if (from.id === into.id) {
        throw new ProjectFileError('A branch cannot be merged into itself.');
      }
      const files = await this.#mergeFiles(into, from);
      return {
        from,
        into,
        files: files.map(({ file }) => file),
        questions: files.flatMap(({ file, content }) => questionsIn(file, content)),
      };
    });
  }

  /**
   * Merges a branch into the current one. The other branch stays as it is.
   *
   * @param plan What prepareMerge has returned for it.
   * @param choices One answer for each question in the plan, in the same order.
   * @returns The files that were written.
   */
  async merge({ from, into }: MergeEnds, choices: MergeChoice[]): Promise<string[]> {
    return this.#change(async () => {
      const now = await this.#scan(false);
      const before = await this.#filesOf(into.newest);
      const branch = await this.#findBranch(from.id);
      const current = await this.#findBranch(await this.#currentBranch());
      if (
        current.id !== into.id ||
        current.newest !== into.newest ||
        branch.newest !== from.newest ||
        now.size !== before.size ||
        [...now].some(([file, oid]) => before.get(file) !== oid)
      ) {
        throw new ProjectFileError('The text has changed in the meantime. Start the merge again.');
      }

      const answers = [...choices];
      const answer = () => {
        const choice = answers.shift();
        if (!choice) throw new ProjectFileError('Choose what to keep for every passage first.');
        return choice;
      };
      const results: { file: string; target: string; data: string | Uint8Array }[] = [];
      for (const { file, content, ours, theirs } of await this.#mergeFiles(current, branch)) {
        let data: string | Uint8Array;
        if (content === 'theirs') data = await this.#read(theirs);
        else if (content === 'question') {
          if (answer() !== 'theirs') continue;
          data = await this.#read(theirs);
        } else {
          const text = content
            .map((part) => (typeof part === 'string' ? part : chooseText(part, answer())))
            .join('');
          // Keeps the line endings that the file has on this branch.
          data = encodeText(text, decodeText(await this.#read(ours!), file).format);
        }
        results.push({ file, target: await this.#target(file), data });
      }
      // Only now, when nothing can be missing or refused anymore.
      for (const { target, data } of results) {
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, data);
      }
      await this.#commit('merged', `Merged ${branch.name}`, {
        merged: from.newest,
        also: results.map(({ file }) => file),
      });
      return results.map(({ file }) => file);
    });
  }

  /**
   * Joins the files of two branches, compared with the version where they went separate ways.
   * Returns only those that the current branch has to change.
   *
   * A file that was deleted on the other branch stays, because Reda never deletes files.
   */
  async #mergeFiles(into: Branch, from: Branch): Promise<MergedFile[]> {
    const oids = [into.newest, from.newest];
    const [start] = (await git.findMergeBase({
      fs: gitFs,
      gitdir: this.#gitdir,
      oids,
    })) as string[];
    if (start === from.newest) {
      throw new ProjectFileError(`Everything from ${from.name} is already in ${into.name}.`);
    }
    const [before, ourFiles, theirFiles] = [
      start ? await this.#filesOf(start) : new Map<string, string>(),
      await this.#filesOf(into.newest),
      await this.#filesOf(from.newest),
    ];
    let shared: Snapshot | undefined;
    const merged: MergedFile[] = [];
    for (const [file, theirs] of theirFiles) {
      const ours = ourFiles.get(file);
      if (ours === theirs) continue;
      let base = before.get(file);
      if (!base && ours) base = (shared ??= await this.#sharedFiles(into, from, start)).get(file);
      if (theirs === base) continue;
      // Also a file that was deleted here but changed there: bringing it back loses nothing.
      if (!ours || ours === base) merged.push({ file, ours, theirs, content: 'theirs' });
      else {
        const content = await this.#mergeContents(file, base, ours, theirs);
        merged.push({ file, ours, theirs, content });
      }
    }
    return merged.sort((a, b) => a.file.localeCompare(b.file));
  }

  /**
   * Finds what files looked like that were added after two branches went separate ways, and that
   * both have. Going to another branch leaves added files in the folder, so an old copy of a file
   * can be on the other branch. Without this, that old copy would look like the user's change.
   */
  async #sharedFiles(into: Branch, from: Branch, start?: string): Promise<Snapshot> {
    const old = new Set(
      start ? (await this.#newest([start], Infinity)).versions.map(({ id }) => id) : [],
    );
    const filesOf = async ({ newest }: Branch) => {
      const { versions } = await this.#newest([newest], Infinity);
      const added = versions.filter(({ id }) => !old.has(id));
      return Promise.all(added.map(({ id }) => this.#filesOf(id)));
    };
    const ours = new Set(
      (await filesOf(into)).flatMap((files) => [...files].map((entry) => entry.join('\n'))),
    );
    const shared: Snapshot = new Map();
    for (const files of await filesOf(from)) {
      for (const [file, oid] of files) {
        if (!shared.has(file) && ours.has(`${file}\n${oid}`)) shared.set(file, oid);
      }
    }
    return shared;
  }

  async #mergeContents(
    file: string,
    base: string | undefined,
    ours: string,
    theirs: string,
  ): Promise<MergePart[] | 'question'> {
    if (!isTextFile(file)) return 'question';
    try {
      const textOf = async (oid: string) => decodeText(await this.#read(oid), file).text;
      return mergeTexts(base ? await textOf(base) : '', await textOf(ours), await textOf(theirs));
    } catch (error) {
      // Not UTF-8, so the user can only choose between the two files.
      if (error instanceof ProjectFileError) return 'question';
      throw error;
    }
  }

  /** Gives a branch another name. */
  async renameBranch(branch: string, name: string): Promise<void> {
    const title = checkName(name, 'branch');
    await this.#change(async () => {
      await this.#findBranch(branch);
      await this.#checkFree(title, branch);
      await this.#nameBranch(branch, title);
    });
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
    return this.#change(async () => {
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
    });
  }

  /** Saves the current state and writes the files of a version. Returns the written files. */
  async #goTo(id: string): Promise<string[]> {
    const targets = await this.#targetsOf(id);
    await this.#commit('before-restore', 'Before restoring', { also: namesOf(targets) });
    await this.#writeFiles(targets);
    return targets.map(({ name }) => name);
  }

  /** The files of a version that are different now, after checking that all can be written. */
  async #targetsOf(id: string, file?: string): Promise<Target[]> {
    const before = await this.#filesOf(id);
    if (file !== undefined) {
      // A file that was renamed gets its old text under its new name.
      for (const [old, name] of await this.#newNames(id, before)) {
        before.set(name, before.get(old)!);
        before.delete(old);
      }
    }
    if (file !== undefined && !before.has(file)) {
      throw new ProjectFileError(`${file} is not in this version.`);
    }
    const now = await this.#scan(false, before.keys());
    const targets: Target[] = [];
    for (const [name, oid] of before) {
      if ((file !== undefined && name !== file) || now.get(name) === oid) continue;
      targets.push({ name, oid, target: await this.#target(name) });
    }
    return targets;
  }

  async #writeFiles(targets: Target[]): Promise<void> {
    for (const { oid, target } of targets) {
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, await this.#read(oid));
    }
  }

  /**
   * Saves the files as a commit. Returns false if they are the same as in the last one.
   *
   * @param also Files that are replaced next. Without it, program code that no document prints
   *   now would be lost.
   * @param merged Id of a version on another branch that is in the files now too.
   */
  async #commit(
    kind: VersionKind,
    name: string,
    {
      merged,
      renamed,
      also,
    }: { merged?: string; renamed?: Rename | undefined; also?: Iterable<string> } = {},
  ): Promise<boolean> {
    const files = await this.#scan(true, also);
    const tree = await this.#writeTree(files);
    const parent = await this.#head();
    if (parent && kind !== 'named' && !merged) {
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
        message:
          `${name}\n\nReda-Kind: ${kind}\n` +
          (renamed ? `Reda-Renamed: ${JSON.stringify([renamed.from, renamed.to])}\n` : ''),
        tree,
        parent: [parent, merged].filter((id) => id !== null && id !== undefined),
        author: signature,
        committer: signature,
      },
    });
    // Last, so that the history always points to a complete version.
    await this.#writeRef(`refs/heads/${await this.#currentBranch()}`, oid);
    if (kind === 'named') await this.#tag(name, oid);
    this.#onVersion?.();
    return true;
  }

  /** Marks a named version with a Git tag, so that other Git programs show the name too. */
  async #tag(name: string, oid: string): Promise<void> {
    // Git allows few characters in the name of a tag; the full name is in the commit.
    const tag = `${plainName(name) || 'version'}-${oid.slice(0, 7)}`;
    await this.#writeRef(`refs/tags/${tag}`, oid);
  }

  async #writeRef(ref: string, value: string): Promise<void> {
    await git.writeRef({ fs: gitFs, gitdir: this.#gitdir, ref, value, force: true });
  }

  /** Id of the newest version on the current branch, or null if there is none. */
  async #head(): Promise<string | null> {
    return this.#newestOn(await this.#currentBranch());
  }

  async #newestOn(branch: string): Promise<string | null> {
    try {
      const ref = `refs/heads/${branch}`;
      return await git.resolveRef({ fs: gitFs, gitdir: this.#gitdir, ref });
    } catch (error) {
      if (error instanceof git.Errors.NotFoundError) return null;
      throw error;
    }
  }

  /** The branch for new versions. Git keeps its name in the file HEAD. */
  async #currentBranch(): Promise<string> {
    try {
      const name = await git.currentBranch({ fs: gitFs, gitdir: this.#gitdir });
      return name ?? FIRST_BRANCH;
    } catch (error) {
      if (error instanceof git.Errors.NotFoundError || codeOf(error) === 'ENOENT') {
        return FIRST_BRANCH;
      }
      throw error;
    }
  }

  async #switchTo(branch: string): Promise<void> {
    const old = await this.#currentBranch();
    await git.writeRef({
      fs: gitFs,
      gitdir: this.#gitdir,
      ref: 'HEAD',
      value: `refs/heads/${branch}`,
      symbolic: true,
      force: true,
    });
    if (old !== branch) await this.#forgetIfEmpty(old);
  }

  /** Starts a branch at a version and makes it the current one. */
  async #addBranch(id: string, name?: string): Promise<void> {
    const used = await git.listBranches({ fs: gitFs, gitdir: this.#gitdir });
    const numbers = used.map((branch) => Number(NUMBERED_BRANCH.exec(branch)?.[1] ?? 1));
    // The number also keeps names apart that only differ in characters Git does not allow.
    const number = Math.max(1, ...numbers) + 1;
    let branch = `branch-${number}`;
    if (name !== undefined) {
      const plain = plainName(name).toLowerCase() || 'branch';
      const isTaken = (candidate: string) =>
        used.some((other) => other.toLowerCase() === candidate);
      branch = plain;
      for (let count = 2; isTaken(branch) || NUMBERED_BRANCH.test(branch); count++) {
        branch = `${plain}-v${count}`;
      }
      await this.#nameBranch(branch, name);
    }
    await this.#writeRef(`refs/heads/${branch}`, id);
    await this.#switchTo(branch);
  }

  /**
   * Removes a branch that was started by going back, when nothing was written on it. Looking at
   * several old versions would otherwise leave a branch for each. No version is lost, because all
   * of them are on another branch too.
   */
  async #forgetIfEmpty(branch: string): Promise<void> {
    if (!NUMBERED_BRANCH.test(branch) || (await this.#names()).has(branch)) return;
    const newest = await this.#newestOn(branch);
    const others = (await this.#branches()).filter(({ id }) => id !== branch);
    if (!newest) return;
    const { versions } = await this.#newest(
      others.map((other) => other.newest),
      Infinity,
    );
    if (!versions.some(({ id }) => id === newest)) return;
    await git.deleteRef({ fs: gitFs, gitdir: this.#gitdir, ref: `refs/heads/${branch}` });
  }

  async #findBranch(branch: string): Promise<Branch> {
    const found = (await this.#branches()).find(({ id }) => id === branch);
    if (!found) throw new ProjectFileError('This branch does not exist anymore.');
    return found;
  }

  /** All branches that have a version, the first one first. */
  async #branches(): Promise<Branch[]> {
    const ids = await git.listBranches({ fs: gitFs, gitdir: this.#gitdir });
    const names = await this.#names();
    const branches: Branch[] = [];
    for (const id of ids) {
      const newest = await this.#newestOn(id);
      const number = NUMBERED_BRANCH.exec(id)?.[1];
      const name =
        names.get(id) ?? (id === FIRST_BRANCH ? 'Main' : number ? `Branch ${number}` : id);
      if (newest) branches.push({ id, name, newest });
    }
    const place = ({ id }: Branch) => (id === FIRST_BRANCH ? 0 : 1);
    return branches.sort((a, b) => place(a) - place(b) || a.name.localeCompare(b.name));
  }

  /** The names that the user gave to branches. */
  async #names(): Promise<Map<string, string>> {
    try {
      const text = await fs.readFile(path.join(this.#gitdir, NAMES_FILE), 'utf8');
      const stored = Object.entries(Object(JSON.parse(text)) as Record<string, unknown>);
      return new Map(
        stored.filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
      );
    } catch {
      // None yet, or a damaged file. The branches themselves are still there.
      return new Map();
    }
  }

  async #nameBranch(branch: string, name: string): Promise<void> {
    const names = (await this.#names()).set(branch, name);
    const text = JSON.stringify(Object.fromEntries(names), null, 2);
    await writeWhole(path.join(this.#gitdir, NAMES_FILE), `${text}\n`);
  }

  /** Refuses a name that another branch has. */
  async #checkFree(name: string, except?: string): Promise<void> {
    const isSame = (other: Branch) =>
      other.id !== except && other.name.toLowerCase() === name.toLowerCase();
    if ((await this.#branches()).some(isSame)) {
      throw new ProjectFileError(`There is a branch with the name ${name} already.`);
    }
  }

  /**
   * Finds the newest versions that lead to some others, each before the ones it was made from.
   *
   * @param starts Ids of the newest version of every branch.
   */
  async #newest(
    starts: string[],
    limit: number,
  ): Promise<{ versions: Version[]; hasOlder: boolean }> {
    const found = new Map<string, Version>();
    const waiting = new Map<string, Version>();
    const add = async (id: string) => {
      if (!found.has(id) && !waiting.has(id)) waiting.set(id, await this.#version(id));
    };
    const takeNewest = (from: Iterable<Version>) => {
      let newest: Version | undefined;
      for (const version of from) if (!newest || version.time > newest.time) newest = version;
      return newest;
    };
    for (const id of starts) await add(id);
    let next: Version | undefined;
    const isEnough = () => found.size >= limit && starts.every((id) => found.has(id));
    while (!isEnough() && (next = takeNewest(waiting.values()))) {
      waiting.delete(next.id);
      found.set(next.id, next);
      for (const id of next.parents) await add(id);
    }

    // Git's times are whole seconds, and a clock can be set back. So the order by time can have a
    // version after the one it was made from. Taking only versions without a waiting successor
    // corrects that.
    const successors = new Map<string, number>();
    for (const { parents } of found.values()) {
      for (const id of parents) successors.set(id, (successors.get(id) ?? 0) + 1);
    }
    const ready = new Set([...found.values()].filter(({ id }) => !successors.has(id)));
    const versions: Version[] = [];
    while ((next = takeNewest(ready))) {
      ready.delete(next);
      versions.push(next);
      for (const id of next.parents) {
        const left = successors.get(id)! - 1;
        successors.set(id, left);
        const parent = found.get(id);
        if (left === 0 && parent) ready.add(parent);
      }
    }
    return { versions, hasOlder: waiting.size > 0 };
  }

  async #version(id: string): Promise<Version> {
    const known = this.#versions.get(id);
    if (known) return known;
    const { message, committer, parent } = await this.#readCommit(id);
    const kind = KIND_LINE.exec(message)?.[1];
    const version: Version = {
      id,
      // Someone can add a commit with normal Git; it is shown like a named version.
      kind: VERSION_KINDS.find((other) => other === kind) ?? 'named',
      name: message.split('\n', 1)[0] ?? '',
      time: committer.timestamp * 1000,
      parents: parent,
    };
    const renamed = readRename(RENAMED_LINE.exec(message)?.[1]);
    if (renamed) this.#renames.set(id, renamed);
    this.#versions.set(id, version);
    return version;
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
        else if (entry.type === 'blob' && isHistoryFile(entry.path)) {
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
   * @param also Files with program code to look at too, even if no document prints them now.
   */
  async #scan(store: boolean, also: Iterable<string> = []): Promise<Snapshot> {
    const { files: documents, complete } = await findFiles(this.#root, isDocumentFile);
    const files = [...documents, ...(await this.#codeFiles(documents, also))];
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

  /**
   * Finds the files with program code that belong to the history: those that a document prints,
   * and those of the last version, so that a listing can be taken out for a while.
   *
   * They are found by their names in the documents and not by a search. So a large program in
   * the same folder does not count against the limits of the history.
   */
  async #codeFiles(documents: readonly string[], also: Iterable<string>): Promise<string[]> {
    const sources: { file: string; text: string }[] = [];
    for (const file of documents) {
      if (!/\.(?:tex|sty|cls)$/i.test(file)) continue;
      const text = await fs.readFile(path.join(this.#root, file), 'utf8').catch(() => '');
      sources.push({ file, text });
    }
    const last = await this.#head();
    const names = new Set([
      ...usedCodeFiles(sources),
      ...(last ? (await this.#filesOf(last)).keys() : []),
      ...also,
    ]);
    const realRoot = await fs.realpath(this.#root);
    const found: string[] = [];
    for (const name of names) {
      if (isDocumentFile(name) || !isPrintable(name)) continue;
      const real = await fs.realpath(path.join(realRoot, name)).catch(() => null);
      if (real && isInside(realRoot, real) && (await fs.stat(real)).isFile()) found.push(name);
    }
    return found.sort((a, b) => a.localeCompare(b));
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
  async #prepare(): Promise<void> {
    await prepareRedaFolder(this.#root);
    await fs.mkdir(this.#gitdir, { recursive: true });
    // In a project from someone else, the folder could be a link to another place.
    const place = await fs.realpath(this.#gitdir);
    const expected = path.join(await fs.realpath(this.#root), REDA_FOLDER, 'history');
    if (place !== expected) {
      throw new ProjectFileError('The folder .reda is a link, so Reda cannot save versions in it.');
    }
  }

  /**
   * Runs a task while no other program changes the history. The app and the MCP server are
   * separate programs, and without this, one could remove the version of the other.
   */
  async #locked<T>(task: () => Promise<T>): Promise<T> {
    await this.#prepare();
    const lock = path.join(this.#root, REDA_FOLDER, 'history.lock');
    const message = 'Another program is saving a version of this project. Try again in a moment.';
    return withLock(lock, message, async () => {
      // Does nothing when the history exists.
      await git.init({ fs: gitFs, gitdir: this.#gitdir, bare: true, defaultBranch: 'main' });
      return task();
    });
  }

  /** Runs a task that changes the history or the files. */
  #change<T>(task: () => Promise<T>): Promise<T> {
    return this.#inTurn(() => this.#locked(task));
  }

  /** Runs one task after the other, so that each sees the result of the one before. */
  #inTurn<T>(task: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(task);
    // The next task must also run when this one fails.
    this.#queue = result.catch(() => {});
    return result;
  }
}
