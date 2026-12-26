/**
 * Tests the tools the way an AI app uses them: through an MCP client. A stand-in replaces
 * the compiler; e2e/ has the test with the real one.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  History,
  ReviewStore,
  type CompilerAdapter,
  type CompileRequest,
  type CompileResult,
} from '@reda/core';
import manifest from './manifest.json' with { type: 'json' };
import { createServer } from './server.ts';
import { RedaTools } from './tools.ts';

let folder: string;
let project: string;
let client: Client;
let requests: CompileRequest[];
let nextResult: Partial<CompileResult>;
/** Compiles until someone stops it. */
let waitForStop: boolean;

/** Stands in for Tectonic: returns what the test prepared. */
const compiler: CompilerAdapter = {
  name: 'Stand-in',
  compile: async (request) => {
    requests.push(request);
    if (waitForStop) {
      await new Promise((resolve) => request.signal?.addEventListener('abort', resolve));
    }
    return {
      success: false,
      pdfPath: path.join(project, 'missing.pdf'),
      log: '',
      output: '',
      exitCode: 1,
      durationMs: 1,
      offline: false,
      notDownloaded: [],
      ...nextResult,
    };
  },
};

/** Connects a client to a new server with these settings. */
async function connect(env: NodeJS.ProcessEnv): Promise<void> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer(new RedaTools(env, () => compiler)).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
}

/** Calls a tool and joins the text it returns. */
async function call(name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const texts = result.content.map((part) => (part.type === 'text' ? part.text : `(${part.type})`));
  return { text: texts.join('\n'), isError: result.isError === true };
}

beforeEach(async () => {
  // The long name. GitHub's Windows computers give a short one (RUNNER~1), which Reda never uses.
  folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'reda-mcp-')));
  project = path.join(folder, 'report');
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(project, 'main.tex'), '\\documentclass{article}\n\\input{part}\n');
  fs.writeFileSync(path.join(project, 'part.tex'), 'one\ntwo\nthree\n');
  const tectonic = path.join(folder, 'tectonic');
  fs.writeFileSync(tectonic, '');
  requests = [];
  nextResult = {};
  waitForStop = false;
  await connect({ REDA_FOLDER: project, REDA_TECTONIC: tectonic });
});

afterEach(async () => {
  await client.close();
  fs.rmSync(folder, { recursive: true, force: true });
});

describe('MCP server', () => {
  it('offers exactly the tools that the bundle announces', async () => {
    const { tools } = await client.listTools();
    expect(tools.map(({ name }) => name)).toEqual(manifest.tools.map(({ name }) => name));
  });

  it('lists documents without revealing where they are', async () => {
    const { text } = await call('list_documents');
    expect(text).toBe('Project: report\nmain.tex (main document)\npart.tex');
  });

  it('reads a whole file or some lines', async () => {
    expect((await call('read_document', { file: 'part.tex' })).text).toBe('one\ntwo\nthree\n');
    const part = await call('read_document', { file: 'part.tex', first_line: 2, last_line: 3 });
    expect(part.text).toBe('Lines 2-3 of 4:\ntwo\nthree');
  });

  it('edits a file, and reports text that is missing', async () => {
    const edit = { file: 'part.tex', old_text: 'two', new_text: '2' };
    expect((await call('edit_document', edit)).text).toContain('line 2 of part.tex');
    expect(fs.readFileSync(path.join(project, 'part.tex'), 'utf8')).toBe('one\n2\nthree\n');
    expect(await call('edit_document', edit)).toMatchObject({
      isError: true,
      text: expect.stringContaining('not found') as string,
    });
  });

  it('remembers its changes, so the user can decide about them', async () => {
    await call('edit_document', { file: './part.tex', old_text: 'two', new_text: '2' });
    await call('create_document', { file: 'new.tex', text: 'New' });
    expect(await new ReviewStore(project).list()).toMatchObject([
      { file: 'part.tex', isNew: false, changes: [{ oldText: 'two', newText: '2' }] },
      { file: 'new.tex', isNew: true },
    ]);
  });

  it('saves a version before its first edit, so the user can go back', async () => {
    const edit = (old_text: string, new_text: string) =>
      call('edit_document', { file: 'part.tex', old_text, new_text });
    await edit('two', '2');
    await edit('three', '3');
    const history = new History(project);
    const { versions } = await history.list();
    expect(versions).toMatchObject([{ kind: 'before-ai', name: 'Before an AI edit' }]);
    await history.restore(versions[0]!.id);
    expect(fs.readFileSync(path.join(project, 'part.tex'), 'utf8')).toBe('one\ntwo\nthree\n');
  });

  it('lists, answers and removes notes', async () => {
    const start = 'Zero.\r\n\r\n';
    const note = '% Note by You on "one two"\r\n% | make this shorter\r\n';
    const target = path.join(project, 'part.tex');
    fs.writeFileSync(target, `${start}${note}one two three\r\nfour\r\n`);
    const list = async () =>
      JSON.parse((await call('list_notes')).text) as Record<string, unknown>[];
    const [found] = await list();
    expect(found).toEqual({
      id: expect.any(String) as string,
      file: 'part.tex',
      line: 5,
      author: 'You',
      note: 'make this shorter',
      answers: [],
      paragraph: 'one two three\nfour',
      about_words: 'one two',
    });

    // The text is changed, and only that is something to review.
    await call('edit_document', { file: 'part.tex', old_text: 'one two', new_text: 'one' });
    expect((await list())[0]).toMatchObject({ id: found!.id, words_have_changed: true });
    const answer = { file: './part.tex', note: found!.id, answer: 'Done.\n100 % shorter' };
    expect(await call('answer_note', answer)).toMatchObject({ isError: false });
    expect(fs.readFileSync(target, 'utf8')).toBe(
      `${start}${note}% Answer by AI assistant\r\n% | Done.\r\n% | 100 % shorter\r\none three\r\nfour\r\n`,
    );
    expect(await new ReviewStore(project).list()).toMatchObject([
      { file: 'part.tex', changes: [{ oldText: ' two', newText: '' }] },
    ]);

    expect(await call('resolve_note', { file: 'part.tex', note: 'other' })).toMatchObject({
      isError: true,
      text: expect.stringContaining('list the notes again') as string,
    });
    await call('resolve_note', { file: 'part.tex', note: found!.id });
    expect(fs.readFileSync(target, 'utf8')).toBe(`${start}one three\r\nfour\r\n`);
    expect((await call('list_notes', { file: 'part.tex' })).text).toBe('There are no notes.');
    expect(await new ReviewStore(project).list()).toHaveLength(1);
  });

  it('creates a file once', async () => {
    const file = { file: 'chapters/new.tex', text: 'New.' };
    expect((await call('create_document', file)).text).toBe('Created chapters/new.tex.');
    expect((await call('list_documents')).text).toContain('chapters/new.tex');
    expect(await call('create_document', file)).toMatchObject({ isError: true });
  });

  it('refuses files outside the project', async () => {
    fs.writeFileSync(path.join(folder, 'secret.tex'), 'secret');
    const { isError, text } = await call('read_document', { file: '../secret.tex' });
    expect(isError).toBe(true);
    expect(text).toContain('outside the project');
  });

  it('compiles in its own folder and returns errors with the lines around them', async () => {
    nextResult = {
      log: '(main.tex (part.tex\n! Undefined control sequence.\nl.2 \\twoo\n           \n))',
    };
    const report = JSON.parse((await call('compile', { file: 'part.tex' })).text) as {
      document: string;
      diagnostics: { file: string; line: number; excerpt: string }[];
    };
    expect(requests[0]).toMatchObject({ outputFolder: '.build/ai' });
    expect(report).toMatchObject({ document: 'main.tex', success: false });
    expect(report.diagnostics[0]).toMatchObject({ file: 'part.tex', line: 2 });
    expect(report.diagnostics[0]?.excerpt).toContain('> 2: two');
  });

  it('stops an endless compile after the limit that the user has set, and says so', async () => {
    const file = path.join(folder, 'connection.json');
    const tectonicPath = path.join(folder, 'tectonic');
    fs.writeFileSync(
      file,
      JSON.stringify({ projectFolder: project, tectonicPath, compileLimitMs: 1000 }),
    );
    const readingFile = path.join(project, 'part.tex');
    nextResult = { readingFile };
    waitForStop = true;
    await connect({ REDA_CONNECTION_FILE: file });
    const { text, isError } = await call('compile');
    expect(isError).toBe(false);
    expect(JSON.parse(text)).toMatchObject({
      success: false,
      diagnostics: [
        {
          file: 'part.tex',
          title: 'Reda stopped the compile after 1 second',
          explanation: expect.stringContaining('was reading `part.tex`') as string,
        },
      ],
    });
  });

  it('explains what to do when there is no PDF', async () => {
    expect((await call('render_page')).text).toContain('Run compile first');
    await call('compile');
    expect((await call('render_page')).text).toContain('Run compile first');
  });

  it('uses the folder that is open in Reda, also after it changes', async () => {
    const other = path.join(folder, 'thesis');
    fs.mkdirSync(other);
    const file = path.join(folder, 'connection.json');
    const open = (projectFolder: string) =>
      fs.writeFileSync(file, JSON.stringify({ projectFolder }));
    open(project);
    // The placeholder is what some AI apps pass on for a setting that was left empty.
    await connect({ REDA_CONNECTION_FILE: file, REDA_FOLDER: '${user_config.folder}' });
    expect((await call('list_documents')).text).toContain('Project: report');
    open(other);
    expect((await call('list_documents')).text).toContain('Project: thesis');
    expect((await call('compile')).text).toContain('compiler was not found');
    fs.rmSync(file);
    expect(await call('list_documents')).toMatchObject({
      isError: true,
      text: expect.stringContaining('open a folder in Reda') as string,
    });
  });
});
