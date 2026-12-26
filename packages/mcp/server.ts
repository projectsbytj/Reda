/**
 * Describes Reda's tools to AI assistants.
 *
 * The descriptions are written for the model that reads them. They name no AI company,
 * because every app that supports MCP can use this server.
 */

import { McpServer, type CallToolResult } from '@modelcontextprotocol/server';
import { MAX_NOTE_LENGTH, ProjectFileError } from '@reda/core';
import { z } from 'zod';
import packageInfo from './package.json' with { type: 'json' };
import type { RedaTools } from './tools.ts';

const INSTRUCTIONS = `Reda is a desktop LaTeX editor. These tools work on the folder that the user has open in Reda, and the user sees every edit there immediately.

Usual order: list_documents, read_document, edit_document or create_document, compile, then render_page to check the layout.

The user can attach notes to words of the text, for example "make this shorter". list_notes shows them. In a file, a note is a comment above its paragraph: a line that starts with "% Note by", and lines that start with "% |". Leave these lines as they are when you edit the text below them, and use answer_note and resolve_note instead of editing them.

Documents are compiled with Tectonic (XeTeX). Its packages are from about 2021-2022, missing ones are downloaded automatically, and \\write18 (shell escape) is off.`;

const file = z
  .string()
  .describe('File path relative to the project folder, as returned by list_documents');

/** Runs a tool and turns a problem into an answer that the assistant can act on. */
async function answer(run: () => Promise<CallToolResult['content']>): Promise<CallToolResult> {
  try {
    return { content: await run() };
  } catch (error) {
    // Unexpected problems also go to the AI app's log, with their technical details.
    if (!(error instanceof ProjectFileError)) console.error(error);
    const message = error instanceof Error ? error.message : String(error);
    return { content: [{ type: 'text', text: message }], isError: true };
  }
}

/** Creates the server with all its tools. */
export function createServer(tools: RedaTools): McpServer {
  const server = new McpServer(
    { name: 'reda', title: 'Reda', version: packageInfo.version },
    { instructions: INSTRUCTIONS },
  );

  server.registerTool(
    'list_documents',
    {
      title: 'List documents',
      description:
        'Lists the LaTeX files (.tex, .bib, .sty, .cls) in the folder that is open in Reda, and says which of them are main documents.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => answer(() => tools.listDocuments()),
  );

  server.registerTool(
    'read_document',
    {
      title: 'Read a document',
      description: 'Returns the text of a LaTeX file, or only some of its lines.',
      inputSchema: z.object({
        file,
        first_line: z.int().min(1).optional().describe('First line to return, counted from 1'),
        last_line: z.int().min(1).optional().describe('Last line to return'),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ file, first_line, last_line }) =>
      answer(() => tools.readDocument(file, first_line, last_line)),
  );

  server.registerTool(
    'edit_document',
    {
      title: 'Edit a document',
      description:
        'Replaces one exact piece of text in a LaTeX file and saves it. old_text must appear exactly once in the file; otherwise nothing changes and an error is returned. To insert text, repeat the surrounding text in new_text.',
      inputSchema: z.object({
        file,
        old_text: z.string().min(1).describe('Exact text to replace, including line breaks'),
        new_text: z.string().describe('Text to put in its place; empty to delete'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    ({ file, old_text, new_text }) => answer(() => tools.editDocument(file, old_text, new_text)),
  );

  server.registerTool(
    'create_document',
    {
      title: 'Create a document',
      description:
        'Creates a new LaTeX file (.tex, .bib, .sty or .cls), and its folders if needed. It never replaces an existing file. A new chapter only appears in the PDF after it is included in the main document, for example with \\input.',
      inputSchema: z.object({
        file: z.string().describe('Path of the new file, relative to the project folder'),
        text: z.string().describe('Complete text of the new file'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    ({ file, text }) => answer(() => tools.createDocument(file, text)),
  );

  server.registerTool(
    'list_notes',
    {
      title: 'List notes',
      description:
        'Lists the notes that the user or a reader has attached to the text, as JSON: the note, its answers, the exact words that it is about, the paragraph with these words, and its file and line. Notes are not in the PDF.',
      inputSchema: z.object({
        file: file.optional().describe('Only the notes of this file; leave out for all files'),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ file }) => answer(() => tools.listNotes(file)),
  );

  const note = z.string().min(1).describe('The id of the note, as returned by list_notes');

  server.registerTool(
    'answer_note',
    {
      title: 'Answer a note',
      description:
        'Writes an answer below a note, for example what you changed because of it, or a question. The user sees it in Reda beside the text. It does not change the text of the document; use edit_document for that.',
      inputSchema: z.object({
        file,
        note,
        answer: z.string().min(1).max(MAX_NOTE_LENGTH).describe('Plain text, not LaTeX'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    ({ file, note, answer: text }) => answer(() => tools.answerNote(file, note, text)),
  );

  server.registerTool(
    'resolve_note',
    {
      title: 'Mark a note as done',
      description:
        'Removes a note with its answers, because what it asks for is done. If the user should first see what you did, answer the note instead and let the user remove it.',
      inputSchema: z.object({ file, note }),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    ({ file, note }) => answer(() => tools.resolveNote(file, note)),
  );

  server.registerTool(
    'compile',
    {
      title: 'Compile',
      description:
        'Compiles a LaTeX document to PDF and returns its errors and warnings with explanations, as JSON. Given an included file, it compiles the main document. The compiler stops at the first error, so compile again after fixing it.',
      inputSchema: z.object({
        file: file.optional().describe('File to compile; leave out for the main document'),
      }),
      // It only writes build files, but may download LaTeX packages from the internet.
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    ({ file }, context) => answer(() => tools.compile(file, context.mcpReq.signal)),
  );

  server.registerTool(
    'render_page',
    {
      title: 'Look at a page',
      description:
        'Returns one page of the PDF as an image, to check the layout. It shows the result of the last compile, so run compile first.',
      inputSchema: z.object({
        file: file.optional().describe('The document; leave out for the main document'),
        page: z.int().min(1).default(1).describe('Page number, counted from 1'),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ file, page }) => answer(() => tools.renderPage(file, page)),
  );

  return server;
}
