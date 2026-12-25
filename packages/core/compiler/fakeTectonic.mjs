/**
 * A stand-in for Tectonic, used only by tectonicAdapter.test.ts.
 *
 * It prints what the real program printed in a recorded situation, chosen by the name of
 * the document, so the tests run without a compiler and without pulling a network cable.
 */

import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const name = path.basename(args.at(-1), '.tex');
const outDir = args[args.indexOf('--outdir') + 1];
const writeLog = (text) => fs.writeFileSync(path.join(outDir, `${name}.log`), text);

console.error('note: Running TeX ...');
if (name === 'good') {
  console.error('note: downloading cmr10.pfb');
  console.error('note: Running xdvipdfmx ...');
  writeLog(args.join(' '));
} else if (name === 'offline' && !args.includes('--only-cached')) {
  for (const attempt of [1, 2, 3]) {
    console.error(`warning: failure fetching "tikz-cd.sty" from network (${attempt}/3)`);
  }
  // The real program goes on trying other files for a long time; the adapter must stop it.
  setTimeout(() => {}, 60_000);
} else if (name === 'offline') {
  writeLog("! ! LaTeX Error: File `tikz-cd.sty' not found..\nl.2 \\begin\n          {document}\n");
  process.exitCode = 1;
} else if (name === 'first-use') {
  console.error("this bundle isn't cached, and we couldn't get it from the internet.");
  process.exitCode = 101;
} else if (name === 'slow') {
  setTimeout(() => {}, 60_000);
} else if (name === 'endless') {
  fs.writeSync(1, 'note: Running TeX ...\n(endless.tex (part [1]');
  fs.writeFileSync(path.join(outDir, `${name}.pid`), String(process.pid));
  // Busy, so it cannot react to a polite request to end, like the real program.
  process.on('SIGTERM', () => {});
  for (;;);
} else if (name === 'flood') {
  for (;;) fs.writeSync(1, 'hello\n'.repeat(1000));
}
