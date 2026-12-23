/**
 * Tests that new documents get a folder of their own, and that templates are complete copies.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addTemplate, createDocument, listTemplates } from './newDocument.ts';

let folder: string;
const DOCUMENT = '\\documentclass{article}\n\\title{Course}\n\\begin{document}\\end{document}\n';

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'reda-new-'));
});
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

/** Creates files in the temporary folder. */
function write(files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), text);
  }
}

describe('createDocument', () => {
  it('names the folder after the title, and never uses an existing one', async () => {
    const details = { title: 'Lab 1: Beams', author: '' };
    const first = await createDocument(folder, { text: '\\title{x}' }, details);
    const second = await createDocument(folder, { text: '\\title{x}' }, details);
    expect([first, second].map((one) => path.basename(one))).toEqual([
      'Lab 1 Beams',
      'Lab 1 Beams 2',
    ]);
    expect(fs.readFileSync(path.join(first, 'main.tex'), 'utf8')).toBe('\\title{Lab 1: Beams}');
  });

  it('explains when the place is gone', async () => {
    const gone = path.join(folder, 'gone');
    await expect(createDocument(gone, { text: '' }, { title: '', author: '' })).rejects.toThrow(
      /does not exist anymore/,
    );
  });
});

describe('templates of the user', () => {
  it('copies everything except hidden folders, and fills in the title', async () => {
    write({
      'Course/thesis.tex': DOCUMENT,
      'Course/style/course.sty': '% style',
      'Course/.git/config': 'secret',
      'Course/.build/thesis.pdf': 'old',
    });
    const templates = path.join(folder, 'templates');
    const name = await addTemplate(templates, path.join(folder, 'Course'));
    expect(name).toBe('Course');
    expect(await listTemplates(templates)).toEqual(['Course']);

    const source = { folder: path.join(templates, name) };
    const made = await createDocument(folder, source, { title: 'Mine', author: 'Me' });
    expect(fs.readdirSync(made).sort()).toEqual(['style', 'thesis.tex']);
    expect(fs.readFileSync(path.join(made, 'thesis.tex'), 'utf8')).toContain('\\title{Mine}');
    expect(fs.readFileSync(path.join(templates, 'Course/thesis.tex'), 'utf8')).toBe(DOCUMENT);
  });

  it('refuses a folder without a document, and leaves nothing behind', async () => {
    write({ 'Photos/readme.tex': 'Only a part.' });
    const templates = path.join(folder, 'templates');
    await expect(addTemplate(templates, path.join(folder, 'Photos'))).rejects.toThrow(
      /no complete LaTeX document/,
    );
    expect(await listTemplates(templates)).toEqual([]);
  });

  it('refuses a folder that contains the templates themselves', async () => {
    write({ 'main.tex': DOCUMENT });
    await expect(addTemplate(path.join(folder, 'templates'), folder)).rejects.toThrow(/cannot be/);
  });
});
