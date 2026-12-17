/**
 * Builds the MCP server: one JavaScript file, and the .mcpb bundle that Claude Desktop
 * installs. Run with "npm run build".
 *
 * Results in dist/:
 *   bundle/server/index.mjs  the server with every library it uses, for any AI app
 *   reda.mcpb                the same file with a description of its settings
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const here = import.meta.dirname;
const dist = path.join(here, 'dist');
const bundle = path.join(dist, 'bundle');
fs.rmSync(dist, { recursive: true, force: true });

const result = await build({
  root: here,
  configFile: false,
  logLevel: 'warn',
  build: {
    ssr: 'index.ts', // a program for Node.js, not for a browser
    target: 'node22',
    outDir: path.join(bundle, 'server'),
    chunkSizeWarningLimit: 10_000, // PDFium alone is 7 MB
    rolldownOptions: { output: { entryFileNames: 'index.mjs', codeSplitting: false } },
  },
  // Without this, Vite expects the libraries to be installed next to the server.
  ssr: { noExternal: true },
});

// The licenses require their text to travel with the code. The build knows exactly which
// libraries ended up in the file, so the list cannot be forgotten when one is added.
const packages = new Map();
for (const id of result.output.flatMap((chunk) => chunk.moduleIds ?? [])) {
  const found = /^(?:\0)?(.*[\\/]node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+))[\\/]/.exec(id);
  if (found) packages.set(found[2].replace('\\', '/'), found[1]);
}
const notices = [...packages].sort().map(([name, folder]) => {
  const files = fs.readdirSync(folder).filter((file) => /^(licen[cs]e|.*notice)/i.test(file));
  if (files.length === 0) throw new Error(`${name} has no license file; add its text by hand.`);
  const texts = files.map((file) => fs.readFileSync(path.join(folder, file), 'utf8').trim());
  return `# ${name}\n\n${texts.join('\n\n')}`;
});
notices.unshift(fs.readFileSync(path.join(here, '../../THIRD_PARTY_NOTICES.md'), 'utf8').trim());
fs.writeFileSync(path.join(bundle, 'THIRD_PARTY_NOTICES.md'), `${notices.join('\n\n')}\n`);
fs.copyFileSync(path.join(here, '../../LICENSE'), path.join(bundle, 'LICENSE'));

const { version } = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(path.join(here, 'manifest.json'), 'utf8'));
fs.writeFileSync(
  path.join(bundle, 'manifest.json'),
  `${JSON.stringify({ ...manifest, version }, null, 2)}\n`,
);

// "mcpb pack" also checks the manifest.
const mcpb = fileURLToPath(new URL('cli/cli.js', import.meta.resolve('@anthropic-ai/mcpb')));
const packed = spawnSync(process.execPath, [mcpb, 'pack', bundle, path.join(dist, 'reda.mcpb')], {
  encoding: 'utf8',
});
if (packed.status !== 0) throw new Error(`mcpb pack failed:\n${packed.stdout}${packed.stderr}`);

const size = (file) => `${(fs.statSync(path.join(dist, file)).size / 1024 ** 2).toFixed(1)} MB`;
console.log(`MCP server ${size('bundle/server/index.mjs')}, bundle ${size('reda.mcpb')}`);
console.log(`Libraries inside: ${[...packages.keys()].sort().join(', ')}`);
