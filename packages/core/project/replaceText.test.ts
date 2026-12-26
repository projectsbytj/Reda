/**
 * Tests that an assistant's edit changes exactly what it names, or nothing at all.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { replaceText } from './replaceText.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'reda-replace-'));
const file = path.join(root, 'main.tex');
const original = 'one\r\ntwo two\r\nthree\r\n';

beforeEach(() => fs.writeFileSync(file, original));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe('replaceText', () => {
  it('replaces text over several lines, keeps line endings and reports the lines', async () => {
    const lines = await replaceText(root, 'main.tex', 'two\nthree', 'a\nb\nc');
    expect(fs.readFileSync(file, 'utf8')).toBe('one\r\ntwo a\r\nb\r\nc\r\n');
    expect(lines).toEqual({ firstLine: 2, lastLine: 4 });
  });

  it('inserts "$" signs literally', async () => {
    // JavaScript's own replace() gives "$&" and "$1" a special meaning.
    await replaceText(root, 'main.tex', 'one', "$x$ $& $1 $'");
    expect(fs.readFileSync(file, 'utf8')).toContain("$x$ $& $1 $'");
  });

  it('means the text itself if a note repeats it', async () => {
    const note = '% Note by You on "one"\r\n% | why one?\r\n';
    fs.writeFileSync(file, note + original);
    await replaceText(root, 'main.tex', 'one', '1');
    expect(fs.readFileSync(file, 'utf8')).toBe(note + original.replace('one', '1'));
  });

  it.each([
    ['missing text', 'four', /not found/],
    ['text that appears twice', 'two', /more than once/],
    ['empty text', '', /empty/],
  ])('changes nothing for %s', async (_name, find, message) => {
    await expect(replaceText(root, 'main.tex', find, 'x')).rejects.toThrow(message);
    expect(fs.readFileSync(file, 'utf8')).toBe(original);
  });

  it('refuses files outside the project', async () => {
    const outside = `${root}-outside.tex`;
    fs.writeFileSync(outside, 'secret');
    const name = `../${path.basename(outside)}`;
    await expect(replaceText(root, name, 'secret', 'x')).rejects.toThrow(/outside/);
    expect(fs.readFileSync(outside, 'utf8')).toBe('secret');
    fs.rmSync(outside);
  });
});
