/**
 * Tests the version history with real files, and with the installed Git as a second opinion.
 */

import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import git from 'isomorphic-git';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { compareTexts } from './compareTexts.ts';
import { History } from './history.ts';

let folder: string;
let root: string;
let history: History;

const write = (file: string, contents: string | Uint8Array) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), contents);
};
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const runGit = (...args: string[]) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();
const names = async () => (await history.list()).versions.map(({ name }) => name);
const newest = async () => (await history.list()).versions[0]!.id;

beforeEach(() => {
  folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'reda history ')));
  root = path.join(folder, 'project');
  fs.mkdirSync(root);
  history = new History(root);
});
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

describe('saving versions', () => {
  it('saves a version only when something has changed', async () => {
    write('main.tex', 'One.');
    expect(await history.record('automatic', 'Automatic')).toBe(true);
    expect(await history.record('automatic', 'Automatic')).toBe(false);
    write('main.tex', 'Two.');
    expect(await history.record('automatic', 'Automatic')).toBe(true);
    // The size is the same, and maybe even the time.
    write('main.tex', 'Six.');
    expect(await history.record('automatic', 'Automatic')).toBe(true);
    expect(await names()).toHaveLength(3);
  });

  it('saves a named version also without changes, with a tag', async () => {
    write('main.tex', 'One.');
    await history.record('automatic', 'Automatic');
    const before = Date.now();
    await history.saveNamed('  Sent to professor\n(draft 2) ');
    const [version] = (await history.list()).versions;
    expect(version).toMatchObject({ kind: 'named', name: 'Sent to professor (draft 2)' });
    expect(Math.abs(version!.time - before)).toBeLessThan(5000);
    const tags = await git.listTags({ fs, gitdir: path.join(root, '.reda/history') });
    expect(tags).toEqual([`Sent-to-professor-draft-2-${version!.id.slice(0, 7)}`]);
    await history.saveNamed('最終版');
    expect(await names()).toEqual(['最終版', 'Sent to professor (draft 2)', 'Automatic']);
  });

  it('refuses a name that is empty or too long', async () => {
    write('main.tex', 'One.');
    await expect(history.saveNamed(' \n')).rejects.toThrow(/name/);
    await expect(history.saveNamed('x'.repeat(101))).rejects.toThrow(/100/);
  });

  it('creates nothing in a folder without documents', async () => {
    write('photo.png', 'x');
    expect(await history.record('automatic', 'Automatic')).toBe(false);
    await expect(history.saveNamed('x')).rejects.toThrow(/no LaTeX files/);
    expect(await history.list()).toEqual({
      versions: [],
      hasOlder: false,
      branches: [],
      current: null,
    });
    expect(fs.readdirSync(root)).toEqual(['photo.png']);
  });

  it('includes images and data, but no build files and no PDF of the document', async () => {
    write('main.tex', 'x');
    write('main.pdf', 'output');
    write('figures/plot.pdf', 'drawing');
    write('figures/beam.png', randomBytes(100));
    write('data/run 1.csv', '1,2');
    write('.build/main.log', 'log');
    write('notes.docx', 'other');
    await history.record('automatic', 'Automatic');
    const files = runGit('--git-dir=.reda/history', 'ls-tree', '-r', '--name-only', 'main');
    expect(files.split('\n')).toEqual([
      'data/run 1.csv',
      'figures/beam.png',
      'figures/plot.pdf',
      'main.tex',
    ]);
  });

  it('is a complete repository for normal Git, without personal details', async () => {
    write('main.tex', 'One.');
    write('parts/å.tex', 'Two.');
    await history.record('automatic', 'Automatic');
    await history.saveNamed('Done');
    expect(runGit('--git-dir=.reda/history', 'fsck', '--strict')).not.toMatch(/error|missing/);
    expect(runGit('--git-dir=.reda/history', 'log', '--format=%s %an %ae %cn')).toBe(
      'Done Reda reda@localhost Reda\nAutomatic Reda reda@localhost Reda',
    );
  });

  it("does not touch the project's own Git repository", async () => {
    write('main.tex', 'One.');
    runGit('init', '-q');
    runGit('add', '.');
    const state = () => [runGit('status', '--porcelain'), runGit('ls-files', '--stage')];
    const before = state();
    await history.record('automatic', 'Automatic');
    expect(state()).toEqual(before);
    expect(fs.readdirSync(path.join(root, '.git/refs/heads'))).toEqual([]);
  });

  it('lets two programs save at the same time without losing a version', async () => {
    write('main.tex', 'One.');
    const other = new History(root);
    await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        (index % 2 ? history : other).saveNamed(`Version ${index}`),
      ),
    );
    expect((await names()).sort()).toEqual(
      Array.from({ length: 10 }, (_, index) => `Version ${index}`),
    );
    expect(fs.readdirSync(path.join(root, '.reda')).sort()).toEqual(['.gitignore', 'history']);
  });

  it('continues after a program has crashed while saving', async () => {
    write('main.tex', 'One.');
    await history.record('automatic', 'Automatic');
    const lock = path.join(root, '.reda/history.lock');
    // A program that has ended for certain.
    const ended = execFileSync(process.execPath, ['-p', 'process.pid'], { encoding: 'utf8' });
    fs.writeFileSync(lock, ended.trim());
    await history.saveNamed('After');

    // Its number can belong to another program by now, so an old lock does not count either.
    fs.writeFileSync(lock, `${process.pid}`);
    const longAgo = new Date(Date.now() - 60 * 60_000);
    fs.utimesSync(lock, longAgo, longAgo);
    await history.saveNamed('Later');
    expect(await names()).toEqual(['Later', 'After', 'Automatic']);
  });

  it('lists more versions when asked', async () => {
    write('main.tex', 'One.');
    for (let index = 0; index < 205; index++) await history.saveNamed(`${index}`);
    const first = await history.list();
    expect(first.versions).toHaveLength(200);
    expect(first.hasOlder).toBe(true);
    const all = await history.list(400);
    // All were saved within a few seconds, so this also checks the order at equal times.
    expect(all.versions.map(({ name }) => name)).toEqual(
      Array.from({ length: 205 }, (_, index) => `${204 - index}`),
    );
    expect(all.hasOlder).toBe(false);
  }, 60_000);
});

describe('comparing', () => {
  it('lists what is different now', async () => {
    write('main.tex', 'One.\r\n');
    write('old.tex', 'Old.');
    write('same.tex', 'Same.');
    write('a.png', 'image');
    await history.record('automatic', 'Automatic');
    const id = await newest();
    expect(await history.compare(id)).toEqual([]);

    write('main.tex', 'Two.\r\n');
    write('new.tex', 'New.');
    write('a.png', 'other');
    fs.rmSync(path.join(root, 'old.tex'));
    expect(await history.compare(id)).toEqual([
      { file: 'a.png', status: 'changed', texts: null },
      { file: 'main.tex', status: 'changed', texts: { before: 'One.\n', now: 'Two.\n' } },
      { file: 'new.tex', status: 'added', texts: { before: '', now: 'New.' } },
      { file: 'old.tex', status: 'deleted', texts: { before: 'Old.', now: '' } },
    ]);
  });

  it('finds a file again that was renamed since, also twice', async () => {
    const rename = async (from: string, to: string) => {
      fs.renameSync(path.join(root, from), path.join(root, to));
      await history.record('changed', `Renamed ${from}`, { from, to });
    };
    write('main.tex', 'Main.');
    write('a.tex', 'First.');
    await history.record('automatic', 'Automatic');
    const old = await newest();
    await rename('a.tex', 'b.tex');
    await rename('b.tex', 'c.tex');
    // Another file with the old name.
    write('a.tex', 'Other.');
    write('c.tex', 'Second.');
    history = new History(root);
    expect(await history.compare(old)).toEqual([
      { file: 'a.tex', status: 'added', texts: { before: '', now: 'Other.' } },
      {
        file: 'c.tex',
        oldFile: 'a.tex',
        status: 'changed',
        texts: { before: 'First.', now: 'Second.' },
      },
    ]);
    expect(await history.restoreFile(old, 'c.tex')).toEqual(['c.tex']);
    expect(read('c.tex')).toBe('First.');
    expect(read('a.tex')).toBe('Other.');
    // The complete version has the old name.
    await history.restore(old);
    expect(read('a.tex')).toBe('First.');
  });

  it('refuses ids that are not versions', async () => {
    write('main.tex', 'One.');
    await history.record('automatic', 'Automatic');
    await expect(history.compare('../../main')).rejects.toThrow(/does not exist/);
    await expect(history.compare('0'.repeat(40))).rejects.toThrow(/does not exist/);
  });
});

describe('restoring', () => {
  it('brings everything back exactly, keeps new files, and can be undone', async () => {
    const image = randomBytes(5000);
    write('main.tex', '\uFEFFOne.\r\nTwo.\r\n');
    write('figures/a.png', image);
    await history.saveNamed('First');
    const id = await newest();
    write('main.tex', 'Changed.');
    fs.rmSync(path.join(root, 'figures'), { recursive: true });
    write('new.tex', 'New.');

    expect(await history.restore(id)).toEqual(['figures/a.png', 'main.tex']);
    expect(read('main.tex')).toBe('\uFEFFOne.\r\nTwo.\r\n');
    expect(fs.readFileSync(path.join(root, 'figures/a.png'))).toEqual(image);
    expect(read('new.tex')).toBe('New.');
    expect(await names()).toEqual(['Before restoring', 'First']);

    await history.restore((await history.list()).versions[0]!.id);
    expect(read('main.tex')).toBe('Changed.');
  });

  it('brings back one file', async () => {
    write('a.tex', 'A');
    write('b.tex', 'B');
    await history.record('automatic', 'Automatic');
    const id = await newest();
    write('a.tex', 'A2');
    write('b.tex', 'B2');
    expect(await history.restoreFile(id, 'a.tex')).toEqual(['a.tex']);
    expect([read('a.tex'), read('b.tex')]).toEqual(['A', 'B2']);
    await expect(history.restoreFile(id, 'c.tex')).rejects.toThrow(/not in this version/);
  });

  it('brings back one passage and keeps the line endings', async () => {
    write('main.tex', 'One.\r\n\r\nTwo.\r\n');
    await history.record('automatic', 'Automatic');
    write('main.tex', 'One!\r\n\r\nTwo!\r\n');
    const texts = (await history.compare(await newest()))[0]!.texts!;
    const [, second] = compareTexts(texts.before, texts.now);
    await history.restorePassage('main.tex', second!);
    expect(read('main.tex')).toBe('One!\r\n\r\nTwo.\r\n');
    expect(await names()).toEqual([
      'Restored a passage of main.tex',
      'Before restoring',
      'Automatic',
    ]);
    // The same passage does not fit anymore.
    write('main.tex', 'Something else.');
    await expect(history.restorePassage('main.tex', second!)).rejects.toThrow(/has changed/);
    expect(read('main.tex')).toBe('Something else.');
  });

  it('never writes outside the project, whatever a history contains', async () => {
    write('main.tex', 'One.');
    await history.record('automatic', 'Automatic');
    const gitdir = path.join(root, '.reda/history');
    const oid = await git.writeBlob({ fs, gitdir, blob: Buffer.from('evil') });
    const author = { name: 'x', email: 'x', timestamp: 0, timezoneOffset: 0 };
    for (const name of ['..', '.git', 'C:']) {
      const inner = await git.writeTree({
        fs,
        gitdir,
        tree: [{ mode: '100644', path: 'evil.tex', oid, type: 'blob' }],
      });
      // By hand, because the library refuses some of these names.
      const entry = Buffer.concat([Buffer.from(`40000 ${name}\0`), Buffer.from(inner, 'hex')]);
      const tree = await git.writeObject({
        fs,
        gitdir,
        type: 'tree',
        object: entry,
        format: 'content',
      });
      const id = await git.writeCommit({
        fs,
        gitdir,
        commit: { message: 'x\n', tree, parent: [], author, committer: author },
      });
      await expect(history.restore(id)).rejects.toThrow();
    }
    expect(fs.readdirSync(folder)).toEqual(['project']);
    expect(fs.readdirSync(root).sort()).toEqual(['.reda', 'main.tex']);
    expect(await names()).toEqual(['Automatic']);
  });

  it('refuses a history folder that is a link to another place', async () => {
    write('main.tex', 'One.');
    fs.mkdirSync(path.join(folder, 'elsewhere/history'), { recursive: true });
    // "junction" works on Windows without administrator rights; other systems ignore it.
    fs.symlinkSync(path.join(folder, 'elsewhere'), path.join(root, '.reda'), 'junction');
    await expect(history.saveNamed('x')).rejects.toThrow(/is a link/);
    expect(fs.readdirSync(path.join(folder, 'elsewhere/history'))).toEqual([]);
  });
});

describe('branches', () => {
  /** Saves versions with these texts, and returns their ids. */
  const saveAll = async (...texts: string[]) => {
    const ids: string[] = [];
    for (const text of texts) {
      write('main.tex', text);
      await history.saveNamed(text);
      ids.push((await history.list()).current!.newest);
    }
    return ids;
  };
  const branches = async () => (await history.list()).branches.map(({ name }) => name);
  const current = async () => (await history.list()).current!;

  it('goes on beside the newer versions after going back', async () => {
    const [one, two] = await saveAll('One.', 'Two.');
    await history.restore(one!);
    expect(await current()).toEqual({ id: 'branch-2', name: 'Branch 2', newest: one });
    const [three] = await saveAll('Three.');

    const { versions, branches } = await history.list();
    expect(Object.fromEntries(versions.map(({ id, parents }) => [id, parents]))).toEqual({
      [one!]: [],
      [two!]: [one],
      [three!]: [one],
    });
    expect(versions.at(-1)!.id).toBe(one);
    expect(branches).toEqual([
      { id: 'main', name: 'Main', newest: two },
      { id: 'branch-2', name: 'Branch 2', newest: three },
    ]);
    // Another program, such as the MCP server, goes on at the same place.
    write('main.tex', 'Four.');
    await new History(root).record('before-ai', 'Before an AI edit');
    const after = await history.list();
    const last = after.versions.find(({ id }) => id === after.current!.newest)!;
    expect(last).toMatchObject({ kind: 'before-ai', parents: [three] });
    expect(runGit('--git-dir=.reda/history', 'fsck', '--strict')).not.toMatch(/error|missing/);
    expect(runGit('--git-dir=.reda/history', 'branch', '--show-current')).toBe('branch-2');
  });

  it('switches between branches and saves unsaved text on its own branch', async () => {
    const [one] = await saveAll('One.', 'Two.');
    expect(await history.startBranch('  Short\nversion ', one)).toEqual(['main.tex']);
    expect(read('main.tex')).toBe('One.');
    write('main.tex', 'Short.');
    expect(await history.switchBranch('main')).toEqual(['main.tex']);
    expect(read('main.tex')).toBe('Two.');
    expect(await history.switchBranch('short-version')).toEqual(['main.tex']);
    expect(read('main.tex')).toBe('Short.');
    expect((await current()).name).toBe('Short version');

    // Text that is not saved yet belongs to the current branch, so nothing happens to it.
    write('main.tex', 'Shorter.');
    expect(await history.switchBranch('short-version')).toEqual([]);
    expect(read('main.tex')).toBe('Shorter.');
    await expect(history.switchBranch('other')).rejects.toThrow(/not exist/);
  });

  it('starts a branch with the text as it is now', async () => {
    await saveAll('One.');
    write('main.tex', 'One and a half.');
    expect(await history.startBranch('Try')).toEqual([]);
    expect(read('main.tex')).toBe('One and a half.');
    const list = await history.list();
    expect(list.versions.map(({ name }) => name)).toEqual(['Automatic', 'One.']);
    // Both end at the same version until something is written.
    expect(new Set(list.branches.map(({ newest }) => newest)).size).toBe(1);
    expect(list.current!.name).toBe('Try');
  });

  it('leaves no branch behind after only looking at old versions', async () => {
    const [one, two, three] = await saveAll('One.', 'Two.', 'Three.');
    await history.restore(one!);
    await history.restore(two!);
    expect(await branches()).toHaveLength(2);
    await history.restore(three!);
    expect(await branches()).toEqual(['Main']);
    expect((await current()).id).toBe('main');
    // One that the user has named stays.
    await history.startBranch('Keep', one);
    await history.switchBranch('main');
    expect(await branches()).toEqual(['Main', 'Keep']);
  });

  it('names and renames branches', async () => {
    const [one] = await saveAll('One.', 'Two.');
    await history.startBranch('最終版', one);
    await history.startBranch('Branch 2', one);
    await expect(history.startBranch('branch 2')).rejects.toThrow(/already/);
    await expect(history.startBranch(' ')).rejects.toThrow(/name/);
    await history.renameBranch('main', 'For the journal');
    await expect(history.renameBranch('main', '最終版')).rejects.toThrow(/already/);
    await expect(history.renameBranch('other', 'x')).rejects.toThrow(/not exist/);
    expect((await branches()).sort()).toEqual(['Branch 2', 'For the journal', '最終版'].sort());
    // A damaged file with names does not hide the branches.
    fs.writeFileSync(path.join(root, '.reda/history/reda-branches.json'), '{');
    expect(await branches()).toHaveLength(3);
  });

  it('always lists the newest version of each branch', async () => {
    const [one] = await saveAll('One.', 'Two.', 'Three.', 'Four.');
    await history.startBranch('Old', one);
    const list = await history.list(1);
    expect(list.versions.map(({ id }) => id)).toContain(one);
  });

  it('never writes a branch outside the history', async () => {
    write('main.tex', 'One.');
    await history.record('automatic', 'Automatic');
    for (const ref of ['refs/heads/../../../evil', 'refs/heads/..\\..\\..\\evil']) {
      fs.writeFileSync(path.join(root, '.reda/history/HEAD'), `ref: ${ref}\n`);
      write('main.tex', `Two ${ref}`);
      await history.record('automatic', 'Automatic').catch(() => {});
    }
    expect(fs.readdirSync(root).sort()).toEqual(['.reda', 'main.tex']);
    expect(fs.readdirSync(folder)).toEqual(['project']);
    expect(fs.readdirSync(path.join(root, '.reda')).sort()).toEqual(['.gitignore', 'history']);
  });
});

describe('merging', () => {
  /** Starts with these files on Main and a branch "Side" from there; Main is current. */
  const start = async (files: Record<string, string | Uint8Array>) => {
    for (const [file, contents] of Object.entries(files)) write(file, contents);
    await history.saveNamed('Start');
    await history.startBranch('Side');
    await history.switchBranch('main');
  };
  /** Changes a file on the other branch, and comes back to Main. */
  const onSide = async (change: () => void) => {
    await history.switchBranch('side');
    change();
    await history.switchBranch('main');
  };

  it('joins what both branches have changed, as a version with two parents', async () => {
    await start({ 'main.tex': 'One.\r\n\r\nTwo.\r\n\r\nThree.\r\n', 'same.tex': 'Same.' });
    await onSide(() => {
      write('main.tex', 'One.\n\nTwo.\n\nThree!\n');
      write('parts/new.tex', 'New.');
      write('plot.png', 'image');
    });
    write('main.tex', 'One!\r\n\r\nTwo.\r\n\r\nThree.\r\n');

    const plan = await history.prepareMerge('side');
    expect(plan).toMatchObject({ from: { name: 'Side' }, into: { name: 'Main' }, questions: [] });
    expect(plan.files).toContain('main.tex');
    await history.merge(plan, []);
    expect(read('main.tex')).toBe('One!\r\n\r\nTwo.\r\n\r\nThree!\r\n');
    expect([read('parts/new.tex'), read('plot.png')]).toEqual(['New.', 'image']);

    const { versions, current, branches } = await history.list();
    expect(current!.id).toBe('main');
    expect(versions[0]).toMatchObject({
      id: current!.newest,
      kind: 'merged',
      name: 'Merged Side',
      parents: [plan.into.newest, plan.from.newest],
    });
    expect(branches.map(({ name }) => name)).toEqual(['Main', 'Side']);
    expect(runGit('--git-dir=.reda/history', 'fsck', '--strict')).not.toMatch(/error|missing/);

    // The next merge starts from this one, so nothing is asked or changed twice.
    await expect(history.prepareMerge('side')).rejects.toThrow(/already in Main/);
    await onSide(() => write('main.tex', 'One.\n\nTwo!\n\nThree!\n'));
    const second = await history.prepareMerge('side');
    expect(second.questions).toEqual([]);
    await history.merge(second, []);
    expect(read('main.tex')).toBe('One!\r\n\r\nTwo!\r\n\r\nThree!\r\n');
  });

  it('asks about passages and images that both have changed', async () => {
    await start({ 'a.tex': 'We used steel. End.\n', 'b.png': 'old', 'c.tex': 'X\n\nY\n\nZ\n' });
    await onSide(() => {
      write('a.tex', 'We used wood. End.\n');
      write('b.png', 'theirs');
      write('c.tex', 'X2\n\nY\n\nZ2\n');
    });
    write('a.tex', 'We used iron. End.\n');
    write('b.png', 'ours');
    write('c.tex', 'X3\n\nY\n\nZ3\n');
    const plan = await history.prepareMerge('side');
    expect(plan.questions).toEqual([
      {
        file: 'a.tex',
        passage: {
          line: 1,
          base: 'We used steel. ',
          ours: 'We used iron. ',
          theirs: 'We used wood. ',
        },
      },
      { file: 'b.png', passage: null },
      { file: 'c.tex', passage: { line: 1, base: 'X\n', ours: 'X3\n', theirs: 'X2\n' } },
      { file: 'c.tex', passage: { line: 5, base: 'Z\n', ours: 'Z3\n', theirs: 'Z2\n' } },
    ]);
    // Nothing changes before every question has an answer.
    await expect(history.merge(plan, ['ours'])).rejects.toThrow(/every passage/);
    expect([read('a.tex'), read('b.png')]).toEqual(['We used iron. End.\n', 'ours']);

    await history.merge(plan, ['both', 'theirs', 'theirs', 'ours']);
    expect(read('a.tex')).toBe('We used iron. We used wood. End.\n');
    expect(read('b.png')).toBe('theirs');
    expect(read('c.tex')).toBe('X2\n\nY\n\nZ3\n');
  });

  it('refuses when something has changed since the questions', async () => {
    await start({ 'main.tex': 'One.' });
    await onSide(() => write('main.tex', 'Two.'));
    const plan = await history.prepareMerge('side');
    write('main.tex', 'Written in the meantime.');
    await expect(history.merge(plan, [])).rejects.toThrow(/in the meantime/);
    expect(read('main.tex')).toBe('Written in the meantime.');
    await expect(history.prepareMerge('main')).rejects.toThrow(/itself/);
    await expect(history.prepareMerge('other')).rejects.toThrow(/not exist/);
  });

  it('does not ask about an old copy that was left in the folder', async () => {
    await start({ 'main.tex': 'One.' });
    await onSide(() => write('new.tex', 'First try.'));
    // Saved on Main too, because going to another branch never deletes files.
    await history.saveNamed('With the copy');
    await onSide(() => write('new.tex', 'Finished.'));
    // That was the only change there, so the copy on Main is the old one again.
    expect(read('new.tex')).toBe('First try.');
    const plan = await history.prepareMerge('side');
    expect(plan.questions).toEqual([]);
    await history.merge(plan, []);
    expect(read('new.tex')).toBe('Finished.');
  });

  it('keeps files that one branch has deleted', async () => {
    await start({ 'main.tex': 'One.', 'a.tex': 'A', 'b.tex': 'B' });
    await onSide(() => {
      fs.rmSync(path.join(root, 'a.tex'));
      write('b.tex', 'B2');
    });
    fs.rmSync(path.join(root, 'b.tex'));
    await history.merge(await history.prepareMerge('side'), []);
    expect([read('a.tex'), read('b.tex')]).toEqual(['A', 'B2']);
  });
});

describe('program code', () => {
  const save = () => history.record('automatic', 'Automatic');

  it('keeps the files that a document prints, and brings them back', async () => {
    write('main.tex', '\\documentclass{article} \\lstinputlisting{code/a.m}');
    write('code/a.m', 'one');
    write('tool/other.py', 'x');
    await save();
    const first = await newest();
    write('code/a.m', 'two');
    expect(await save()).toBe(true);
    expect((await history.compare(first)).map(({ file, status }) => [file, status])).toEqual([
      ['code/a.m', 'changed'],
    ]);
    await history.restore(first);
    expect(read('code/a.m')).toBe('one');
    expect(runGit('--git-dir=.reda/history', 'ls-tree', '-r', '--name-only', 'HEAD')).toBe(
      'code/a.m\nmain.tex',
    );
  });

  it('is not disturbed by a large program in the same folder', async () => {
    write('main.tex', '\\documentclass{article}');
    for (let index = 0; index < 2100; index++) write(`src/${index}.py`, `${index}`);
    expect(await save()).toBe(true);
  });

  it('keeps a file that was taken out of the document, until it is deleted', async () => {
    write('main.tex', '\\documentclass{article} \\lstinputlisting{a.m}');
    write('a.m', 'one');
    await save();
    const first = await newest();
    write('main.tex', '\\documentclass{article}');
    await save();
    expect((await history.compare(first)).map(({ file }) => file)).toEqual(['main.tex']);
    fs.rmSync(path.join(root, 'a.m'));
    await save();
    await history.restoreFile(first, 'a.m');
    expect(read('a.m')).toBe('one');
  });

  it('saves a file before an older version replaces it', async () => {
    write('main.tex', '\\documentclass{article}');
    await save();
    const empty = await newest();
    write('main.tex', '\\documentclass{article} \\lstinputlisting{a.m}');
    write('a.m', 'one');
    await save();
    const listed = await newest();
    await history.restore(empty);
    // No document prints it now, but it is still there and can change.
    write('a.m', 'two');
    await history.restore(listed);
    expect(read('a.m')).toBe('one');
    const { versions } = await history.list();
    const texts = await Promise.all(
      versions.map(async ({ id }) => runGit('--git-dir=.reda/history', 'ls-tree', id, 'a.m')),
    );
    expect(new Set(texts.filter(Boolean)).size).toBe(2);
  });
});
