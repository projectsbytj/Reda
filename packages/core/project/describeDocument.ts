/**
 * Collects what the interface needs to know about a complete document: the text of all its
 * files, the numbers that LaTeX gave its labels, and its sources.
 */

import path from 'node:path';
import { readBibitems, readBibliography } from '../citation/readBibliography.ts';
import { BUILD_FOLDER } from '../compiler/tectonicAdapter.ts';
import { readAux } from '../latex/auxFile.ts';
import { findCommands } from '../latex/commands.ts';
import { relativeToProject } from './compileProjectFile.ts';
import type { DocumentInfo } from './documentInfo.ts';
import { isInside } from './projectFiles.ts';
import { documentFiles, mainDocumentOf, readOrNull } from './rootDocument.ts';

/** The package natbib, told to print numbers. */
const NUMBERS =
  /\\usepackage\s*\[[^\]]*\b(?:numbers|super)\b[^\]]*\]\s*\{natbib\}|\\setcitestyle\s*\{[^}]*\b(?:numbers|super)\b/;

/**
 * Describes a document after a compile.
 *
 * @param root Project folder, with links already followed.
 * @param openFile Any file of the document, relative to it.
 */
export async function describeDocument(root: string, openFile: string): Promise<DocumentInfo> {
  const main = await mainDocumentOf(root, openFile);
  const folder = path.dirname(main);
  // A document can name any file of the computer. Only those of the project are read.
  const read = (file: string) => (isInside(root, file) ? readOrNull(file) : null);
  const sources = documentFiles(main, read).flatMap((file) => {
    const text = read(file);
    return text === null ? [] : [{ file: relativeToProject(root, file), text }];
  });

  const styles = [
    ...new Set(
      sources.flatMap(({ text }) =>
        findCommands(text, /^(?:usepackage|RequirePackage|documentclass)$/).flatMap(
          ({ name, args }) =>
            args[0]
              ? text
                  .slice(args[0].from, args[0].to)
                  .split(',')
                  .map((item) => item.trim() + (name === 'documentclass' ? '.cls' : '.sty'))
              : [],
        ),
      ),
    ),
  ].flatMap((name) => {
    const file = path.resolve(folder, name);
    const text = read(file);
    return text === null ? [] : [{ file: relativeToProject(root, file), text }];
  });

  const lists = sources.flatMap(({ text }) =>
    findCommands(text, /^(?:bibliography|addbibresource)$/).flatMap(({ args }) =>
      args[0] ? text.slice(args[0].from, args[0].to).split(',') : [],
    ),
  );
  const bibliography = [...new Set(lists.map((name) => name.trim().replace(/\.bib$/i, '')))]
    .filter(Boolean)
    .flatMap((name) => readBibliography(read(path.resolve(folder, `${name}.bib`)) ?? ''));
  bibliography.push(...sources.flatMap(({ text }) => readBibitems(text)));

  const build = path.join(folder, BUILD_FOLDER);
  const usesNumbers = sources.some(({ text }) => NUMBERS.test(text));
  const readFacts = (name: string) => readAux(read(path.resolve(build, name)) ?? '', usesNumbers);
  const facts = readFacts(`${path.parse(main).name}.aux`);
  const info: DocumentInfo = {
    rootFile: relativeToProject(root, main),
    sources,
    ...(styles.length > 0 && { styles }),
    labels: facts.labels,
    citations: facts.citations,
    bibliography,
  };
  for (const name of facts.inputs) {
    const part = readFacts(name);
    Object.assign(info.labels, part.labels);
    Object.assign(info.citations, part.citations);
  }
  return info;
}
