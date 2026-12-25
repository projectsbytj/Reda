/**
 * Tests for reading project files and for finding the main document.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodeText, listProjectFiles, readTextFile, resolveInside } from './projectFiles.ts';
import { findRootDocument } from './rootDocument.ts';

const outer = fs.mkdtempSync(path.join(os.tmpdir(), 'reda-project-'));
const root = path.join(outer, 'report');

/** Writes a file, creating its folder. */
function write(relativePath: string, content: string | Buffer): string {
  const file = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}

beforeAll(() => {
  write('main.tex', '\\documentclass{article}');
  write('chapters/one.tex', 'One');
  write('refs.bib', '');
  write('photo.png', '');
  write('.build/main.tex', 'hidden');
  fs.writeFileSync(path.join(outer, 'secret.tex'), 'secret');
});
afterAll(() => fs.rmSync(outer, { recursive: true, force: true }));

describe('listProjectFiles', () => {
  it('lists LaTeX files with forward slashes and skips hidden folders', async () => {
    expect(await listProjectFiles(root)).toEqual(['chapters/one.tex', 'main.tex', 'refs.bib']);
  });
});

describe('resolveInside', () => {
  it('accepts files in the project', async () => {
    const file = await resolveInside(root, 'chapters/one.tex');
    expect(fs.readFileSync(file, 'utf8')).toBe('One');
  });

  it.each(['../secret.tex', 'chapters/../../secret.tex', path.join(outer, 'secret.tex')])(
    'refuses %s',
    async (file) => {
      await expect(resolveInside(root, file)).rejects.toThrow('outside the project folder');
    },
  );

  it('refuses other kinds of files', async () => {
    await expect(resolveInside(root, 'photo.png')).rejects.toThrow('not a LaTeX file');
  });
});

describe('readTextFile and encodeText', () => {
  it.each(['a\nå\n', 'a\r\nå\r\n', '\uFEFFa\r\n', ''])('keeps %j unchanged', async (content) => {
    const { text, format } = await readTextFile(write('round-trip.tex', content));
    expect(text).not.toContain('\r');
    expect(encodeText(text, format)).toBe(content);
  });

  it('refuses a file that is not UTF-8 instead of damaging it', async () => {
    const file = write('latin1.tex', Buffer.from('b\xe5t', 'latin1'));
    await expect(readTextFile(file)).rejects.toThrow('not saved as UTF-8');
  });
});

describe('findRootDocument', () => {
  const at = (name: string) => path.resolve('/report', name);
  const MAIN = '\\documentclass{article}\n';

  /** Runs the search on a project that only exists in memory. */
  function find(open: string, files: Record<string, string>): string | null {
    const contents = new Map(Object.entries(files).map(([name, text]) => [at(name), text]));
    return findRootDocument(at(open), [...contents.keys()], (file) => contents.get(file) ?? null);
  }

  it('compiles a main document itself', () => {
    expect(find('b.tex', { 'a.tex': MAIN, 'b.tex': MAIN })).toBe(at('b.tex'));
  });

  it('finds the document that includes a part, also through another part', () => {
    const files = {
      'other.tex': `${MAIN}% \\input{parts/deep}`,
      'main.tex': `${MAIN}\\input{parts/one}`,
      'parts/one.tex': '\\input{parts/deep} \\input{parts/one}',
      'parts/deep.tex': 'text',
    };
    expect(find('parts/deep.tex', files)).toBe(at('main.tex'));
  });

  it('follows the "!TEX root" comment', () => {
    const files = {
      'a.tex': MAIN,
      'b.tex': MAIN,
      'parts/one.tex': '% !TEX root = ../b.tex\ntext',
    };
    expect(find('parts/one.tex', files)).toBe(at('b.tex'));
  });

  it('prefers a document to a copy of it, and adds missing endings', () => {
    const files = {
      'main-copy.tex': `${MAIN}\\input{part-1.2}`,
      'main.tex': `${MAIN}\\input{part-1.2}`,
      'part-1.2.tex': 'text',
      'other.tex': '% !TEX root = main-copy',
    };
    expect(find('part-1.2.tex', files)).toBe(at('main.tex'));
    expect(find('other.tex', files)).toBe(at('main-copy.tex'));
  });

  it('uses the only main document for a .bib file, and gives up when there are two', () => {
    expect(find('refs.bib', { 'a.tex': MAIN, 'refs.bib': '' })).toBe(at('a.tex'));
    expect(find('refs.bib', { 'a.tex': MAIN, 'b.tex': MAIN, 'refs.bib': '' })).toBeNull();
  });
});
