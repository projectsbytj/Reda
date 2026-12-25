import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { replaceText } from '../project/replaceText.ts';
import { ReviewStore } from './reviewStore.ts';

let root: string;
let store: ReviewStore;
const write = (file: string, text: string) => fs.writeFileSync(path.join(root, file), text);
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
/** Edits a file as the MCP server does. */
const edit = (oldText: string, newText: string) =>
  replaceText(root, 'a.tex', oldText, newText, (text, change) =>
    store.addEdit('a.tex', text, change),
  );

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'reda-review-'));
  store = new ReviewStore(root);
  write('a.tex', 'One two.\r\nThree four.\r\n');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

it('remembers edits until the user has decided', async () => {
  expect(await store.list()).toEqual([]);
  expect(fs.existsSync(path.join(root, '.reda'))).toBe(false);
  await edit('two', '2');
  await edit('four', '4');
  const [entry] = await new ReviewStore(root).list();
  expect(entry!.changes.map(({ oldText }) => oldText)).toEqual(['two', 'four']);

  const ids = entry!.changes.map(({ id }) => id);
  await edit('Three', '3');
  // The user has decided about the first change, and did not know the newest one.
  await store.decide('a.tex', ids, [entry!.changes[1]!]);
  const [left] = await store.list();
  expect(left!.changes.map(({ oldText }) => oldText)).toEqual(['Three', 'four']);
  await store.undo('a.tex');
  expect(read('a.tex')).toBe('One 2.\r\nThree four.\r\n');
  expect(await store.list()).toEqual([]);
});

it('follows a file that gets another name', async () => {
  await store.rename('a.tex', 'b.tex');
  expect(fs.existsSync(path.join(root, '.reda'))).toBe(false);
  await edit('two', '2');
  fs.renameSync(path.join(root, 'a.tex'), path.join(root, 'b.tex'));
  await store.rename('a.tex', 'b.tex');
  expect(await store.list()).toMatchObject([{ file: 'b.tex', changes: [{ oldText: 'two' }] }]);
});

it('remembers new files as one change', async () => {
  write('b.tex', 'New');
  await store.addFile('b.tex');
  await store.addEdit('b.tex', 'New', { from: 0, to: 3, insert: 'Newer' });
  expect(await store.list()).toEqual([{ file: 'b.tex', isNew: true, changes: [] }]);
  await store.undo('b.tex');
  expect(read('b.tex')).toBe('New');
  fs.rmSync(path.join(root, 'b.tex'));
  expect(await store.list()).toEqual([]);
});

it('ignores a damaged file and paths outside the project', async () => {
  await edit('two', '2');
  write('.reda/ai-changes.json', '{');
  expect(await store.list()).toEqual([]);
  write('.reda/ai-changes.json', JSON.stringify([{ file: '../x.tex', isNew: true }, 5]));
  expect(await store.list()).toEqual([]);
});
