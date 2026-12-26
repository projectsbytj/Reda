/**
 * Tests second copies with real folders: copying what has changed, what happens when a drive
 * disappears, and bringing a project back.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { History } from '../history/history.ts';
import { keyOf, placeId, preparePlace, problemWithPlace } from './copyFolder.ts';
import { copyProject } from './copyProject.ts';
import { listCopies, restoreCopy } from './restoreCopy.ts';

let folder: string;
let root: string;
let place: string;
let history: History;

const write = (file: string, contents: string | Uint8Array, base = root) => {
  fs.mkdirSync(path.dirname(path.join(base, file)), { recursive: true });
  fs.writeFileSync(path.join(base, file), contents);
};
const read = (file: string, base: string) => fs.readFileSync(path.join(base, file), 'utf8');
/** All files in a folder, with "/" and sorted, without the contents of the history. */
const filesIn = (base: string) =>
  (fs.readdirSync(base, { recursive: true, withFileTypes: true }) as fs.Dirent[])
    .filter((entry) => !entry.isDirectory())
    .map((entry) => path.relative(base, path.join(entry.parentPath, entry.name)))
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => !file.startsWith('.reda/'))
    .sort();
/** Makes a copy as Reda does it: with a version first. */
const copy = async (options = {}) => {
  await history.record('automatic', 'Automatic');
  return copyProject(root, place, await keyOf(root, 'computer'), options);
};
const fsck = (project: string) =>
  execFileSync('git', [`--git-dir=${project}/.reda/history`, 'fsck', '--strict', '--full'], {
    encoding: 'utf8',
    stdio: 'pipe',
  });
const errorWith = (code: string) => Object.assign(new Error(code), { code });
/** The files in "older files", without the folders named after the time. */
const olderFiles = (copyFolder: string) =>
  fs.existsSync(path.join(copyFolder, 'older files'))
    ? filesIn(path.join(copyFolder, 'older files')).map((file) => file.replace(/^[^/]+\//, ''))
    : [];

beforeEach(async () => {
  folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'reda backup ')));
  root = path.join(folder, 'Bachelor thesis');
  place = path.join(folder, 'usb drive');
  fs.mkdirSync(root);
  fs.mkdirSync(place);
  await preparePlace(place);
  history = new History(root);
  write('main.tex', 'One.');
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(folder, { recursive: true, force: true });
});

describe('making a copy', () => {
  it('has every kind of file, and a history that Git accepts', async () => {
    write('chapters/intro.tex', 'Intro.');
    write('data/results.xlsx', 'not a real one');
    write('.latexmkrc', '$pdf_mode = 1;');
    write('.build/main.pdf', 'x');
    write('.git/HEAD', 'x');
    write('node_modules/a/index.js', 'x');
    const { folder: copied, leftOut } = await copy();
    expect(path.basename(copied)).toMatch(/^Bachelor thesis \([0-9a-f]{12}\)$/);
    expect(leftOut).toEqual([]);
    const project = path.join(copied, 'project');
    expect(filesIn(project)).toEqual([
      '.latexmkrc',
      'chapters/intro.tex',
      'data/results.xlsx',
      'main.tex',
    ]);
    expect(fsck(project)).toBe('');
    expect((await new History(project).list()).versions).toHaveLength(1);
    expect(fs.readdirSync(copied).sort()).toEqual(['project', 'reda-copy.json', 'reda-files.json']);
  });

  it('has program code that no document prints, too', async () => {
    write('simulation/run.py', 'print(1)');
    await copy();
    const [found] = await listCopies(place);
    const target = path.join(folder, 'back');
    fs.mkdirSync(target);
    const { folder: restored } = await restoreCopy(found!.folder, target);
    expect(read('simulation/run.py', restored)).toBe('print(1)');
  });

  it('copies only what has changed', async () => {
    write('image.png', 'picture');
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(path.join(root, 'main.tex'), old, old);
    fs.utimesSync(path.join(root, 'image.png'), old, old);
    const { folder: copied } = await copy();
    expect((await copy()).hasChanged).toBe(false);
    const image = () => fs.statSync(path.join(copied, 'project/image.png')).ino;
    const before = image();
    write('main.tex', 'Two.');
    expect((await copy()).hasChanged).toBe(true);
    expect(read('project/main.tex', copied)).toBe('Two.');
    expect(image()).toBe(before);
    // A new time without a change is not a reason to write either.
    fs.utimesSync(path.join(root, 'image.png'), new Date(), new Date());
    await copy();
    expect(image()).toBe(before);
  });

  it('keeps older contents that the history does not have, and deleted files', async () => {
    write('notes.docx', 'first');
    write('old.tex', 'Old.');
    write('main.pdf', 'output 1');
    const { folder: copied } = await copy();
    write('notes.docx', 'second');
    write('main.tex', 'Two.');
    write('main.pdf', 'output 2');
    fs.rmSync(path.join(root, 'old.tex'));
    await copy();
    // main.tex is in the history, and LaTeX makes main.pdf again.
    expect(olderFiles(copied)).toEqual(['notes.docx', 'old.tex']);
    expect(filesIn(path.join(copied, 'project'))).toEqual(['main.pdf', 'main.tex', 'notes.docx']);
    expect(read('project/notes.docx', copied)).toBe('second');
    expect(read('project/main.pdf', copied)).toBe('output 2');
  });

  it('does not lose what someone has changed in the copy itself', async () => {
    const { folder: copied } = await copy();
    write('project/main.tex', 'Edited on another computer.', copied);
    write('project/extra.tex', 'New there.', copied);
    const other = new History(path.join(copied, 'project'));
    await other.record('automatic', 'There');
    write('main.tex', 'Two.');
    await copy();
    expect(read('project/main.tex', copied)).toBe('Two.');
    // Its version has the edited text, so only the new file is moved.
    expect(olderFiles(copied)).toEqual(['extra.tex']);
    const { branches, current } = await new History(path.join(copied, 'project')).list();
    expect(current?.id).toBe('main');
    expect(branches.map(({ id }) => id)).toEqual(['main', expect.stringMatching(/^kept-/)]);
    // The next copy changes nothing about that.
    await copy();
    expect((await new History(path.join(copied, 'project')).list()).branches).toHaveLength(2);
    expect(fsck(path.join(copied, 'project'))).toBe('');
  });

  it('handles a file that becomes a folder, and the other way round', async () => {
    write('a', 'file');
    write('b/c.txt', 'in a folder');
    const { folder: copied } = await copy();
    fs.rmSync(path.join(root, 'a'));
    fs.rmSync(path.join(root, 'b'), { recursive: true });
    write('a/new.txt', 'x');
    write('b', 'y');
    await copy();
    expect(filesIn(path.join(copied, 'project'))).toEqual(['a/new.txt', 'b', 'main.tex']);
    expect(olderFiles(copied)).toEqual(['a', 'b/c.txt']);
  });

  it('names links and does not follow them', async () => {
    write('secret.txt', 'secret', folder);
    fs.symlinkSync(path.join(folder, 'secret.txt'), path.join(root, 'link.txt'));
    const { folder: copied, leftOut } = await copy();
    expect(leftOut).toEqual([{ file: 'link.txt', reason: expect.stringContaining('link') }]);
    // Neither does a link in the copy lead the next copy to another place.
    fs.rmSync(path.join(copied, 'project'), { recursive: true });
    fs.symlinkSync(folder, path.join(copied, 'project'));
    await expect(copy()).rejects.toThrow(/not a normal folder/);
    expect(fs.existsSync(path.join(folder, 'main.tex'))).toBe(false);
  });

  // A Windows drive cannot hold both files, so the test cannot make them there.
  it.skipIf(process.platform === 'win32')(
    'names a file that the other drive cannot tell from another one',
    async () => {
      write('Notes.txt', 'big');
      write('notes.txt', 'small');
      const { folder: copied, leftOut } = await copy();
      expect(leftOut).toEqual([]);
      // Now it looks like a drive that finds a file also with other capitals.
      write('REDA-COPY.JSON', '{}', copied);
      write('notes.txt', 'changed');
      expect((await copy()).leftOut).toEqual([
        { file: 'notes.txt', reason: expect.stringContaining('the same name as Notes.txt') },
      ]);
    },
  );

  it('follows branches that come and go, and refs that Git has packed', async () => {
    await history.record('automatic', 'Automatic');
    await history.startBranch('For the talk');
    write('main.tex', 'Talk.');
    const { folder: copied } = await copy();
    const project = path.join(copied, 'project');
    write('main.tex', 'Talk, longer.');
    await history.record('automatic', 'Automatic');
    execFileSync('git', [`--git-dir=${root}/.reda/history`, 'gc', '--quiet'], { stdio: 'pipe' });
    await copy();
    const ours = await history.list();
    expect(await new History(project).list()).toEqual(ours);
    expect(ours.current?.name).toBe('For the talk');
    expect(fsck(project)).toBe('');
    // A branch that Reda has removed, because it had no version of its own.
    execFileSync('git', [`--git-dir=${root}/.reda/history`, 'branch', '-D', 'main']);
    await copy();
    expect((await new History(project).list()).branches).toHaveLength(1);
  });
});

describe('interrupted copies', () => {
  it('never show a newer version without its contents, and continue the next time', async () => {
    const { folder: copied } = await copy();
    write('main.tex', 'Two.');
    write('chapters/intro.tex', 'Intro.');
    await history.record('automatic', 'Automatic');
    const rename = fsPromises.rename.bind(fsPromises);
    // The drive disappears after 1, 2, 3... finished files, until a copy is complete.
    let failures = 0;
    for (let limit = 1; ; limit++) {
      let count = 0;
      const spy = vi.spyOn(fsPromises, 'rename').mockImplementation(async (from, to) => {
        if (String(to).startsWith(copied) && ++count > limit) throw errorWith('EIO');
        return rename(from, to);
      });
      const result = await copy().catch((error: unknown) => error);
      spy.mockRestore();
      const project = path.join(copied, 'project');
      expect(fsck(project)).not.toMatch(/missing|broken/);
      await new History(project).check();
      const [found] = await listCopies(place);
      expect(found!.isComplete).toBe(!(result instanceof Error));
      if (!(result instanceof Error)) break;
      failures++;
      expect((result as NodeJS.ErrnoException).code).toBe('EIO');
      // Every file is either the old or the new one.
      const text = read('project/main.tex', copied);
      expect(['One.', 'Two.']).toContain(text);
    }
    expect(failures).toBeGreaterThan(0);
    expect(read('project/chapters/intro.tex', copied)).toBe('Intro.');
    expect(await new History(path.join(copied, 'project')).list()).toEqual(await history.list());
    expect(fs.existsSync(path.join(copied, 'unfinished'))).toBe(false);
  });

  it('replaces an object that is only half there', async () => {
    const { folder: copied } = await copy();
    const objects = path.join(copied, 'project/.reda/history/objects');
    const [object] = filesIn(objects);
    fs.chmodSync(path.join(objects, object!), 0o600);
    fs.truncateSync(path.join(objects, object!), 5);
    await copy();
    expect(fsck(path.join(copied, 'project'))).toBe('');
  });

  it('stop when they are told to, also inside a large file', async () => {
    write('video.mp4', Buffer.alloc(8 * 1024 ** 2, 1));
    const stop = new AbortController();
    const open = fsPromises.open.bind(fsPromises);
    vi.spyOn(fsPromises, 'open').mockImplementation(async (file, ...rest) => {
      if (String(file).endsWith('video.mp4')) stop.abort();
      return open(file, ...rest);
    });
    await expect(copy({ signal: stop.signal })).rejects.toThrow(/abort/i);
    vi.restoreAllMocks();
    const [found] = await listCopies(place);
    expect(found).toMatchObject({ isComplete: false, lastCopy: null });
    expect(fs.existsSync(path.join(found!.folder, 'project/video.mp4'))).toBe(false);
  });

  it('report a file that cannot be read, and keep its older copy', async () => {
    write('data.xlsx', 'first');
    const { folder: copied } = await copy();
    write('data.xlsx', 'second');
    const open = fsPromises.open.bind(fsPromises);
    vi.spyOn(fsPromises, 'open').mockImplementation(async (file, ...rest) => {
      if (String(file) === path.join(root, 'data.xlsx')) throw errorWith('EBUSY');
      return open(file, ...rest);
    });
    const { leftOut, isWorthRepeating } = await copy();
    expect(leftOut).toEqual([{ file: 'data.xlsx', reason: expect.stringMatching(/using it/) }]);
    expect(isWorthRepeating).toBe(true);
    expect(read('project/data.xlsx', copied)).toBe('first');
  });
});

describe('telling projects apart', () => {
  it('gives a duplicate, a new project and another computer their own copy', async () => {
    const key = await keyOf(root, 'computer');
    expect(await keyOf(root, 'computer')).toBe(key);
    expect(await keyOf(root, 'another computer')).not.toBe(key);
    // Copied in the file manager, with the hidden folder.
    const duplicate = path.join(folder, 'other', 'Bachelor thesis');
    fs.cpSync(root, duplicate, { recursive: true });
    expect(await keyOf(duplicate, 'computer')).not.toBe(key);
    // Another project in the same folder.
    fs.rmSync(root, { recursive: true });
    write('main.tex', 'Something else.');
    expect(await keyOf(root, 'computer')).not.toBe(key);
  });

  it('refuses places that contain each other', () => {
    expect(problemWithPlace(root, path.join(root, 'copies'))).toMatch(/inside this project/);
    expect(problemWithPlace(root, root)).not.toBeNull();
    expect(problemWithPlace(path.join(place, 'x'), place)).toMatch(/This project is inside/);
    expect(problemWithPlace(root, place)).toBeNull();
  });

  it('keeps the id of a place', async () => {
    const id = await placeId(place);
    expect(await preparePlace(place)).toBe(id);
    expect(await placeId(root)).toBeNull();
  });
});

describe('bringing a project back', () => {
  let target: string;
  beforeEach(() => {
    target = path.join(folder, 'documents');
    fs.mkdirSync(target);
  });

  it('works with branches and restoring, and replaces nothing', async () => {
    await history.record('automatic', 'Automatic');
    const first = (await history.list()).versions[0]!.id;
    await history.startBranch('Short version');
    write('main.tex', 'Two.');
    write('figure.svg', '<svg/>');
    const { folder: copied } = await copy();
    const [found] = await listCopies(place);
    expect(found).toMatchObject({ name: 'Bachelor thesis', folder: copied, isComplete: true });
    fs.mkdirSync(path.join(target, 'Bachelor thesis'));

    const { folder: restored, leftOut } = await restoreCopy(found!.folder, target);
    expect(leftOut).toEqual([]);
    expect(restored).toBe(path.join(target, 'Bachelor thesis 2'));
    expect(filesIn(restored)).toEqual(['figure.svg', 'main.tex']);
    expect(fsck(restored)).toBe('');
    const there = new History(restored);
    expect(await there.list()).toEqual(await history.list());
    await there.restore(first);
    expect(read('main.tex', restored)).toBe('One.');
    await there.switchBranch('short-version');
    expect(read('main.tex', restored)).toBe('Two.');
    // It is a project of its own from now on.
    expect(await keyOf(restored, 'computer')).not.toBe(await keyOf(root, 'computer'));
    expect(fs.existsSync(path.join(restored, '.reda/unfinished'))).toBe(false);
  });

  it('finds a copy also in its own folder, and explains what is missing', async () => {
    const { folder: copied } = await copy();
    expect(await listCopies(copied)).toHaveLength(1);
    expect((await listCopies(path.join(copied, 'project')))[0]!.folder).toBe(copied);
    expect(await listCopies(target)).toEqual([]);
    await expect(listCopies(path.join(folder, 'gone'))).rejects.toThrow(/not there/);
    await expect(restoreCopy(copied, place)).rejects.toThrow(/for second copies/);
    await expect(restoreCopy(target, target)).rejects.toThrow(/not there anymore/);
  });

  it('takes nothing dangerous from a copy of someone else', async () => {
    write('secret.txt', 'secret', folder);
    const { folder: copied } = await copy();
    const gitdir = path.join(copied, 'project/.reda/history');
    write(
      'reda-copy.json',
      JSON.stringify({ key: 'x', name: '../../evil/..', lastCopy: 1e99 }),
      copied,
    );
    fs.appendFileSync(path.join(gitdir, 'config'), '[core]\n\tfsmonitor = touch /tmp/evil\n');
    fs.mkdirSync(path.join(gitdir, 'hooks'), { recursive: true });
    fs.writeFileSync(path.join(gitdir, 'hooks/post-checkout'), 'evil');
    write('project/.git/config', 'evil', copied);
    fs.symlinkSync(path.join(folder, 'secret.txt'), path.join(copied, 'project/notes.tex'));
    fs.symlinkSync(folder, path.join(copied, 'project/all'));
    // Refs that name themselves, another file or something that is not a version.
    fs.writeFileSync(path.join(gitdir, 'refs/heads/loop'), 'ref: refs/heads/loop\n');
    fs.symlinkSync(path.join(folder, 'secret.txt'), path.join(gitdir, 'refs/heads/link'));
    fs.writeFileSync(path.join(gitdir, 'packed-refs'), `${'a'.repeat(40)} refs/heads/../../../x\n`);
    fs.writeFileSync(path.join(gitdir, 'HEAD'), 'ref: refs/heads/../../../x\n');

    const [found] = await listCopies(place);
    expect(found).toMatchObject({ lastCopy: null, isComplete: false });
    expect(found!.name).not.toMatch(/[/\\]|^\./);
    const { folder: restored, leftOut } = await restoreCopy(copied, target);
    expect(path.dirname(restored)).toBe(target);
    expect(leftOut.map(({ file }) => file).sort()).toEqual(['all', 'notes.tex']);
    expect(filesIn(restored)).toEqual(['main.tex']);
    expect(read('.reda/history/config', restored)).not.toContain('evil');
    expect(fs.existsSync(path.join(restored, '.reda/history/hooks/post-checkout'))).toBe(false);
    const { branches, current } = await new History(restored).list();
    expect(branches.map(({ id }) => id)).toEqual(['main']);
    expect(current?.id).toBe('main');
  });

  it('starts a new history if the newest version is damaged', async () => {
    const { folder: copied } = await copy();
    const objects = path.join(copied, 'project/.reda/history/objects');
    for (const object of filesIn(objects)) {
      fs.chmodSync(path.join(objects, object), 0o600);
      fs.writeFileSync(path.join(objects, object), 'broken');
    }
    const { folder: restored, leftOut } = await restoreCopy(copied, target);
    expect(leftOut).toEqual([
      { file: 'Version history', reason: expect.stringContaining('starts a new one') },
    ]);
    expect(read('main.tex', restored)).toBe('One.');
    expect(await new History(restored).record('automatic', 'Automatic')).toBe(true);
  });

  it('leaves nothing behind when the drive disappears', async () => {
    const { folder: copied } = await copy();
    const open = fsPromises.open.bind(fsPromises);
    vi.spyOn(fsPromises, 'open').mockImplementation(async (file, ...rest) => {
      if (String(file).startsWith(copied)) {
        fs.rmSync(place, { recursive: true, force: true });
        throw errorWith('EIO');
      }
      return open(file, ...rest);
    });
    await expect(restoreCopy(copied, target)).rejects.toThrow(/not there anymore/);
    expect(fs.readdirSync(target)).toEqual([]);
  });
});
