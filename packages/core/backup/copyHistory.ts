/**
 * Copies the version history of a project (.reda/history) to its second copy, and back.
 *
 * Git keeps every content in a file whose name is the hash of it. So contents that are there
 * already never change, and a damaged one is recognized. The small files that name the newest
 * versions (Git's "refs") are written last: until then, the copy shows the older versions, which
 * are complete.
 *
 * The other history can come from someone else. Only what is needed is copied, after checking it.
 * Its settings file is never copied, because Git can start programs that are named there.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { inflate } from 'node:zlib';
import git from 'isomorphic-git';
import { NAMES_FILE } from '../history/history.ts';
import { codeOf, isRealFolder, ownFolder, readJson } from './copyFolder.ts';
import { copyFile, writeCopied, type Writing } from './copyFile.ts';

const decompress = promisify(inflate);
/** Much more than Reda puts in one object. A small file can otherwise fill the whole memory. */
const MAX_OBJECT_BYTES = 512 * 1024 ** 2;
const MAX_REF_BYTES = 1000;
const OBJECT_ID = /^[0-9a-f]{40}$/;
const PACK = /^pack-[0-9a-f]{40}\.(?:pack|rev|idx)$/;
/** Names that Git allows and that are safe as a path on every system. */
const REF = /^refs\/(?:heads|tags)(?:\/[^\s~^:?*[\]\\<>|"./][^\s~^:?*[\]\\<>|"/]*)+$/u;

/** Which versions are the newest: the part of a history that changes. */
export interface Refs {
  /** Ids of the newest versions by the name of the branch or tag, such as "refs/heads/main". */
  ids: Map<string, string>;
  /** The branch for new versions, such as "refs/heads/main"; null if that is not known. */
  current: string | null;
  /** The names that the user gave to branches. */
  names: Map<string, string>;
}

/** Reads a small file, or returns an empty text if it is missing or a link. */
async function readSmall(file: string, limit = MAX_REF_BYTES): Promise<string> {
  const stats = await fs.lstat(file).catch(() => null);
  if (!stats?.isFile() || stats.size > limit) return '';
  return fs.readFile(file, 'utf8');
}

/** Lists the entries of a folder; none if it is missing or a link. */
async function namesIn(folder: string): Promise<string[]> {
  return (await isRealFolder(folder)) ? fs.readdir(folder) : [];
}

/** True for the name of a branch or tag, and not for a file that a program is writing now. */
const isSafeRef = (ref: string) =>
  REF.test(ref) && !ref.includes('..') && !/\.(?:lock|tmp)?$/.test(ref);

/** Reads the refs that are files of their own. */
async function readLooseRefs(gitdir: string): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  async function search(folder: string, depth: number): Promise<void> {
    for (const name of await namesIn(path.join(gitdir, folder))) {
      const ref = `${folder}/${name}`;
      if (!isSafeRef(ref)) continue;
      const id = (await readSmall(path.join(gitdir, ref))).trim();
      if (OBJECT_ID.test(id)) ids.set(ref, id);
      else if (depth < 5) await search(ref, depth + 1);
    }
  }
  await search('refs/heads', 0);
  await search('refs/tags', 0);
  return ids;
}

/** Reads the refs that normal Git has put into one file, for example after "git gc". */
async function readPackedRefs(gitdir: string): Promise<Map<string, string>> {
  const text = await readSmall(path.join(gitdir, 'packed-refs'), 10 * 1024 ** 2);
  const ids = new Map<string, string>();
  for (const line of text.split('\n')) {
    const [id = '', ref = ''] = line.trim().split(' ');
    if (OBJECT_ID.test(id) && isSafeRef(ref)) ids.set(ref, id);
  }
  return ids;
}

/** Reads which versions are the newest. */
export async function readRefs(gitdir: string): Promise<Refs> {
  const read = async (): Promise<Refs> => {
    // HEAD first: a new branch is written before HEAD names it.
    const head = /^ref: (\S+)\s*$/.exec(await readSmall(path.join(gitdir, 'HEAD')))?.[1] ?? '';
    const ids = new Map([...(await readPackedRefs(gitdir)), ...(await readLooseRefs(gitdir))]);
    const names = Object.entries(await readJson(path.join(gitdir, NAMES_FILE))).filter(
      (entry): entry is [string, string] =>
        typeof entry[1] === 'string' && ids.has(`refs/heads/${entry[0]}`),
    );
    return {
      ids,
      current: isSafeRef(head) && head.startsWith('refs/heads/') ? head : null,
      names: new Map(names.map(([branch, name]) => [branch, name.slice(0, 100)])),
    };
  };
  const refs = await read();
  // The user can go to another branch at this moment, and the old one can disappear.
  return refs.ids.size > 0 && !refs.ids.has(refs.current ?? '') ? read() : refs;
}

/** True when a file of the history has the contents that its name promises. */
async function isWholeObject(id: string, data: Uint8Array): Promise<boolean> {
  try {
    const contents = await decompress(data, { maxOutputLength: MAX_OBJECT_BYTES });
    return createHash('sha1').update(contents).digest('hex') === id;
  } catch {
    return false;
  }
}

/**
 * Copies all contents that the other history does not have yet.
 *
 * @param checked Ids that are complete there. The size is only compared once for each, because
 *   that takes long on a network drive.
 * @param beforeChange Called before the first file is written.
 * @returns How many damaged contents were left out.
 */
export async function copyObjects(
  from: string,
  to: string,
  writing: Writing,
  checked: Set<string>,
  beforeChange: () => Promise<void> = async () => {},
): Promise<number> {
  let damaged = 0;
  const target = await ownFolder(to, 'objects');
  for (const folder of await namesIn(path.join(from, 'objects'))) {
    if (!/^[0-9a-f]{2}$/.test(folder)) continue;
    const there = new Set(await namesIn(path.join(target, folder)));
    for (const name of await namesIn(path.join(from, 'objects', folder))) {
      writing.signal?.throwIfAborted();
      const id = folder + name;
      if (!OBJECT_ID.test(id) || (there.has(name) && checked.has(id))) continue;
      const source = path.join(from, 'objects', folder, name);
      const stats = await fs.lstat(source).catch(() => null);
      if (!stats?.isFile()) continue;
      const other = there.has(name)
        ? await fs.lstat(path.join(target, folder, name)).catch(() => null)
        : null;
      if (!other?.isFile() || other.size !== stats.size) {
        const data = stats.size > MAX_OBJECT_BYTES ? null : await fs.readFile(source);
        // Never replaces something good in the copy with something damaged.
        if (!data || !(await isWholeObject(id, data))) {
          damaged++;
          continue;
        }
        await beforeChange();
        await writeCopied(writing, path.join(await ownFolder(target, folder), name), data);
      }
      checked.add(id);
    }
  }

  // Normal Git can put many contents into one file. Its index makes it visible, so that is last.
  const packs = (await namesIn(path.join(from, 'objects/pack'))).filter((name) => PACK.test(name));
  const order = ['.pack', '.rev', '.idx'];
  packs.sort((a, b) => order.indexOf(path.extname(a)) - order.indexOf(path.extname(b)));
  for (const name of packs) {
    const source = path.join(from, 'objects/pack', name);
    const stats = await fs.lstat(source);
    const place = path.join(target, 'pack', name);
    const other = await fs.lstat(place).catch(() => null);
    if (!stats.isFile() || (other?.isFile() && other.size === stats.size)) continue;
    await beforeChange();
    await ownFolder(target, 'pack');
    await copyFile(writing, source, async () => place);
  }
  return damaged;
}

/** True when a history has the contents with this id. */
async function hasObject(gitdir: string, oid: string): Promise<boolean> {
  try {
    await git.readObject({ fs, gitdir, oid, format: 'deflated' });
    return true;
  } catch {
    return false;
  }
}

/** Creates the folders and files that every Git repository has. */
export async function prepareHistory(gitdir: string): Promise<void> {
  // Does nothing when the history exists.
  await git.init({ fs, gitdir, bare: true, defaultBranch: 'main' });
  const refs = await ownFolder(gitdir, 'refs');
  await ownFolder(refs, 'heads');
  await ownFolder(refs, 'tags');
}

/** Removes a ref, and the folders that are empty after that. */
async function removeRef(gitdir: string, ref: string): Promise<void> {
  await fs.rm(path.join(gitdir, ref), { force: true });
  for (let folder = path.posix.dirname(ref); folder.split('/').length > 2;) {
    await fs.rmdir(path.join(gitdir, folder)).catch(() => {});
    folder = path.posix.dirname(folder);
  }
}

/** Two names of refs clash if one would be a folder and a file at the same time. */
const clash = (a: string, b: string) => a.startsWith(`${b}/`) || b.startsWith(`${a}/`);

/**
 * Makes the versions visible whose contents were copied before.
 *
 * Versions in the copy that the project does not know, for example because the user has put an
 * old folder in its place, stay on a branch such as "kept-1a2b3c4".
 *
 * @param from The history that the refs belong to.
 */
export async function writeRefs(
  from: string,
  to: string,
  refs: Refs,
  writing: Writing,
  beforeChange: () => Promise<void> = async () => {},
): Promise<void> {
  const packed = await readPackedRefs(to);
  const loose = await readLooseRefs(to);
  const old = new Map([...packed, ...loose]);
  const wanted = new Map(refs.ids);
  const stale: string[] = [];
  for (const [ref, id] of old) {
    if (wanted.get(ref) === id) continue;
    if (await hasObject(from, id)) {
      if (!wanted.has(ref)) stale.push(ref);
    } else if (!wanted.has(ref)) wanted.set(ref, id);
    else if (ref.startsWith('refs/heads/')) wanted.set(`refs/heads/kept-${id.slice(0, 7)}`, id);
  }

  const write = async (ref: string, contents: string) => {
    await beforeChange();
    let folder = to;
    for (const part of path.posix.dirname(ref).split('/')) {
      if (part !== '.') folder = await ownFolder(folder, part);
    }
    await writeCopied(writing, path.join(to, ref), contents);
  };
  for (const ref of stale) {
    if (![...wanted.keys()].some((other) => clash(ref, other))) continue;
    await beforeChange();
    await removeRef(to, ref);
  }
  for (const [ref, id] of wanted) if (loose.get(ref) !== id) await write(ref, `${id}\n`);
  if (packed.size > 0) {
    // Everything in it that is still wanted is a file of its own now.
    await beforeChange();
    await fs.rm(path.join(to, 'packed-refs'), { force: true });
  }
  const names = `${JSON.stringify(Object.fromEntries(refs.names), null, 2)}\n`;
  if (names !== (await readSmall(path.join(to, NAMES_FILE), 10 * 1024 ** 2))) {
    await write(NAMES_FILE, names);
  }
  const head = `ref: ${refs.current ?? 'refs/heads/main'}\n`;
  if (head !== (await readSmall(path.join(to, 'HEAD')))) await write('HEAD', head);
  for (const ref of stale) await removeRef(to, ref);
}

/** Returns the folder of a history, or null if there is none. Links are not followed. */
export async function findHistory(project: string): Promise<string | null> {
  const reda = path.join(project, '.reda');
  const gitdir = path.join(reda, 'history');
  try {
    if (!(await isRealFolder(reda)) || !(await isRealFolder(gitdir))) return null;
    await fs.access(path.join(gitdir, 'objects'));
    return gitdir;
  } catch (error) {
    if (codeOf(error) === 'ENOENT') return null;
    throw error;
  }
}
