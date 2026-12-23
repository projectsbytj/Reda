/**
 * Tests the complete app: window, editor, compiler and PDF view together.
 */

import { Client } from '@modelcontextprotocol/client';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppDriver } from './appDriver.ts';

/** Wraps text in a minimal document. */
const doc = (body: string) =>
  `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;

let driver: AppDriver;

/** Starts the app for one test. */
async function start(files: Record<string, string>): Promise<AppDriver> {
  driver = await AppDriver.start(files);
  return driver;
}

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

describe('editing and compiling', () => {
  it('compiles about 3 seconds after the last keystroke', async () => {
    const app = await start({ 'main.tex': doc('Hello.') });
    await app.typeAfter('Hello', ' More text.');
    const typed = Date.now();
    await app.see('Unsaved changes');
    await app.status(/Compiling/);
    expect(Date.now() - typed).toBeGreaterThan(2500);
    expect(Date.now() - typed).toBeLessThan(5000);
    await app.compiled();
    expect(app.read('main.tex')).toContain('Hello. More text.');
  });

  it('keeps the last PDF after an error, and fixes the error with one click', async () => {
    const app = await start({ 'main.tex': doc('Hello.') });
    const ink = await app.pdfInk();
    await app.typeAfter('Hello', ' \\emphh x');
    await app.page.keyboard.press('Control+s');
    await app.see('Errors - showing last good version');
    expect(await app.pdfInk()).toBe(ink);
    expect(await app.page.locator('.cm-lintRange-error').innerText()).toBe('\\emphh');

    await app.click(/Replace with/);
    await app.see('No problems found.');
    expect(app.read('main.tex')).toContain('\\emph x');
  });

  it('opens the included file that contains the error', async () => {
    const app = await start({
      'main.tex': doc('\\input{parts/one}'),
      'parts/one.tex': 'Fine.\n\\emphh{x}\n',
    });
    await app.page.getByRole('button', { name: /is not a command/ }).click();
    await app.page.locator('header', { hasText: 'parts/one.tex' }).waitFor();
    expect(await app.page.locator('.cm-activeLine').innerText()).toContain('\\emphh');
  });

  it('shows the PDF of the open document after switching', async () => {
    // A resize during loading once kept the previous document on screen.
    const app = await start({
      'a.tex': doc('Short.'),
      'b.tex': doc('Much longer text. '.repeat(99)),
    });
    const inkA = await app.pdfInk();
    await app.open('b.tex');
    await vi.waitFor(async () => expect(await app.pdfInk()).toBeGreaterThan(inkA * 5), 15_000);
    await app.open('a.tex');
    await vi.waitFor(async () => expect(await app.pdfInk()).toBe(inkA), 15_000);
  });

  it('saves when the window closes, and keeps Windows line endings', async () => {
    const app = await start({ 'main.tex': doc('Hello.').replaceAll('\n', '\r\n') });
    await app.typeAfter('Hello', '!');
    await app.close();
    expect(app.read('main.tex')).toBe(doc('Hello.!').replaceAll('\n', '\r\n'));
  });
});

describe('changes by another program', () => {
  it('shows the new version when there are no unsaved edits', async () => {
    const app = await start({ 'main.tex': doc('Hello.') });
    const ink = await app.pdfInk();
    app.write('main.tex', doc('Hello from outside.'));
    await app.see('Hello from outside.');
    await vi.waitFor(async () => expect(await app.pdfInk()).toBeGreaterThan(ink), 15_000);
    // The accepted version is the new starting point, so editing goes on normally.
    await app.typeAfter('outside', ' And inside.');
    await app.page.keyboard.press('Control+s');
    await vi.waitFor(() => expect(app.read('main.tex')).toContain('outside. And inside.'), 5000);
  });

  it('asks before replacing anything when there are unsaved edits', async () => {
    const app = await start({ 'main.tex': doc('Hello.') });
    await app.typeAfter('Hello', ' Mine.');
    app.write('main.tex', doc('Theirs.'));
    await app.see('Which version do you want to keep?');
    // Waiting longer than the countdown: saving must not happen without an answer.
    await app.page.waitForTimeout(4000);
    expect(app.read('main.tex')).toBe(doc('Theirs.'));
    expect(await app.editorText()).toContain('Hello. Mine.');

    await app.click('Keep my version');
    await vi.waitFor(() => expect(app.read('main.tex')).toBe(doc('Hello. Mine.')), 5000);
  });

  it('can continue with the other version', async () => {
    const app = await start({ 'main.tex': doc('Hello.') });
    await app.typeAfter('Hello', ' Mine.');
    app.write('main.tex', doc('Theirs.'));
    await app.click('Use the other version');
    await app.see('Theirs.');
    expect(await app.editorText()).not.toContain('Mine');
    expect(app.read('main.tex')).toBe(doc('Theirs.'));
  });

  it('updates the file list, and compiles again when an included file changes', async () => {
    const app = await start({ 'main.tex': doc('\\input{one}'), 'one.tex': 'One.' });
    const ink = await app.pdfInk();
    app.write('one.tex', 'One, two, three, four.');
    await vi.waitFor(async () => expect(await app.pdfInk()).toBeGreaterThan(ink), 15_000);
    app.write('new.tex', 'New.');
    await app.page.getByTitle('new.tex').waitFor();
  });

  it('offers to save a deleted file again', async () => {
    const app = await start({ 'main.tex': doc('Hello.'), 'other.tex': doc('Other.') });
    app.delete('main.tex');
    await app.page.getByTitle('main.tex', { exact: true }).waitFor({ state: 'detached' });
    await app.typeAfter('Hello', ' Still here.');
    await app.page.keyboard.press('Control+s');
    await app.click('Save it again');
    await vi.waitFor(() => expect(app.read('main.tex')).toContain('Still here.'), 5000);
  });
});

describe('AI apps', () => {
  it('lets an AI app work on the open folder, with the settings that Reda shows', async () => {
    const app = await start({ 'main.tex': doc('Hello.\n\\emphh{x}') });
    await app.page.getByRole('button', { name: 'Settings', exact: true }).click();
    // The window opens a moment before the settings are in it.
    await app.see('mcpServers');
    const shown = JSON.parse(await app.page.getByLabel('MCP settings').innerText()) as {
      mcpServers: { reda: { command: string; args: string[]; env: Record<string, string> } };
    };
    await app.page.keyboard.press('Escape');

    const { command, args, env } = shown.mcpServers.reda;
    const client = new Client({ name: 'test', version: '0' });
    // Only this test needs the extra variable: it keeps the app's data in a temporary folder.
    const transport = new StdioClientTransport({
      command,
      args,
      env: { ...getDefaultEnvironment(), ...env, REDA_CONNECTION_FILE: app.connectionFile },
    });
    await client.connect(transport);
    const call = async (name: string, args: Record<string, unknown> = {}) =>
      (await client.callTool({ name, arguments: args })).content;
    const compile = async () => {
      const [answer] = await call('compile');
      return JSON.parse(answer?.type === 'text' ? answer.text : '') as {
        success: boolean;
        pages?: number;
        diagnostics: { line: number; title: string }[];
      };
    };

    try {
      const broken = await compile();
      expect(broken).toMatchObject({ success: false, diagnostics: [{ line: 4 }] });

      // The edit appears in the open window without any action by the user.
      await call('edit_document', { file: 'main.tex', old_text: '\\emphh{x}', new_text: 'Fixed.' });
      await app.see('Fixed.');
      await app.see('No problems found.');

      // A new file appears in the list, and including it changes the PDF.
      await call('create_document', { file: 'parts/new.tex', text: 'Added.' });
      await app.page.getByTitle('parts/new.tex').waitFor();
      const edit = { file: 'main.tex', old_text: 'Fixed.', new_text: 'Fixed. \\input{parts/new}' };
      await call('edit_document', edit);

      expect(await compile()).toMatchObject({ success: true, pages: 1, diagnostics: [] });
      const [note, image] = await call('render_page');
      expect(note).toMatchObject({ type: 'text', text: 'Page 1 of 1 of main.tex.' });
      expect(image).toMatchObject({ type: 'image', mimeType: 'image/png' });
    } finally {
      await client.close();
    }
  });
});
