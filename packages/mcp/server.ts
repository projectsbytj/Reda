/**
 * Describes Reda's tools to AI assistants.
 *
 * The descriptions are written for the model that reads them. They name no AI company,
 * because every app that supports MCP can use this server.
 */

import { McpServer, type CallToolResult } from '@modelcontextprotocol/server';
import { ProjectFileError } from '@reda/core';
import { z } from 'zod';
import packageInfo from './package.json' with { type: 'json' };
import type { RedaTools } from './tools.ts';

const INSTRUCTIONS = `Reda is a desktop LaTeX editor. These tools work on the folder that the user has open in Reda, and the user sees every edit there immediately.

Usual order: list_documents, read_document, edit_document or create_document, compile, then render_page to check the layout.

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
