/**
 * Starting point of Reda's MCP server.
 *
 * MCP (Model Context Protocol) is an open standard that lets AI apps use tools from other
 * programs. The AI app starts this program and talks to it through standard input and
 * output, so nothing here may print to the screen with console.log.
 */

import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createServer } from './server.ts';
import { RedaTools } from './tools.ts';

const tools = new RedaTools();
serveStdio(() => createServer(tools), {
  // Standard error is the place for messages: AI apps write it to their log files.
  onerror: (error) => console.error('Reda MCP server:', error.message),
});
