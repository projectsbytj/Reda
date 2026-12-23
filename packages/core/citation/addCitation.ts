/**
 * Adds a source to the document's list of references (the .bib file).
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  encodeText,
  isInside,
  listProjectFiles,
  ProjectFileError,
  readTextFile,
  resolveInside,
} from '../project/projectFiles.ts';
import { documentFiles, findRootDocument, readOrNull } from '../project/rootDocument.ts';
import { suggestKey, writeBibEntry } from './bibEntry.ts';
import type { AddedCitation } from './addedCitation.ts';
import { lookUpDoi, type Fetch } from './lookUpDoi.ts';

/** Name of the list that Reda creates when the document has none. */
const NEW_LIST = 'references';

const withoutComments = (text: string) => text.replace(/(?<!\\)%.*$/gm, '');

/** Finds the list that the document uses, as a path without its ending. */
function findList(texts: readonly string[]): string | null {
  for (const text of texts) {
    // \bibliography can name several lists, separated by commas; the first one is used.
    const match =
      /\\(?:bibliography\s*\{([^},]+)|addbibresource\s*(?:\[[^\]]*\]\s*)?\{([^}]+))/.exec(text);
    const name = (match?.[1] ?? match?.[2])?.trim();
    if (name) return name.replace(/\.bib$/i, '');
  }
  return null;
}

/** Finds the key of a source that is already in the list. */
function findKey(list: string, doi: string): string | null {
  const wanted = doi.toLowerCase();
  for (const entry of list.split(/^[ \t]*(?=@)/m)) {
    const found = /\bdoi\s*=\s*["{]+\s*(?:https?:\/\/(?:dx\.)?doi\.org\/)?([^"}\s]+)/i.exec(entry);
    // Other programs can write a special character with a backslash.
    if (found?.[1]?.replaceAll('\\', '').toLowerCase() === wanted) {
      return /^@\w+\s*[{(]\s*([^,\s]+)/.exec(entry)?.[1] ?? null;
    }
  }
  return null;
}

/** Makes a key that the list does not have yet: smith2020, smith2020a, smith2020b... */
function freeKey(list: string, key: string): string {
  const taken = new Set(
    [...list.matchAll(/@\w+\s*[{(]\s*([^,\s]+)/g)].map((match) => match[1]!.toLowerCase()),
  );
  if (!taken.has(key)) return key;
  for (let number = 0; ; number++) {
    const letter = String.fromCharCode(97 + (number % 26));
    const candidate = key + letter.repeat(Math.floor(number / 26) + 1);
    if (!taken.has(candidate)) return candidate;
  }
}

/**
 * Looks up a DOI and adds the source to the list of the document, unless it is there already.
 *
 * @param root Project folder.
 * @param file The LaTeX file that cites the source, relative to the project folder.
 */
export async function addCitation(
  root: string,
  file: string,
  doi: string,
  fetch: Fetch,
): Promise<AddedCitation> {
  const realRoot = await fs.realpath(root);
  const document = await resolveInside(realRoot, file);
  const files = (await listProjectFiles(realRoot)).map((entry) => path.join(realRoot, entry));
  const main = findRootDocument(document, files, readOrNull) ?? document;
  const texts = documentFiles(main, readOrNull).map((entry) =>
    withoutComments(readOrNull(entry) ?? ''),
  );

  const existing = findList(texts);
  if (!existing && texts.some((text) => /\\begin\s*\{thebibliography\}/.test(text))) {
    throw new ProjectFileError(
      'This document has a list of references written by hand, so Reda cannot add to it.',
    );
  }
  if (!existing && texts.some((text) => /\\usepackage[^{}]*\{[^}]*\bbiblatex\b/.test(text))) {
    throw new ProjectFileError(
      `This document uses biblatex. Add \\addbibresource{${NEW_LIST}.bib} below that line, then paste the DOI again.`,
    );
  }
  const name = existing ?? NEW_LIST;
  // LaTeX looks up the list from the folder of the main document.
  const listFile = path.resolve(path.dirname(main), `${name}.bib`);
  if (!isInside(realRoot, listFile)) {
    throw new ProjectFileError(`The list ${name}.bib is outside the project folder.`);
  }

  const readList = async () => {
    const exists = await fs.stat(listFile).then(
      () => true,
      () => false,
    );
    if (!exists) return null;
    // Checks that it is not a link to a place outside the project.
    return readTextFile(await resolveInside(realRoot, path.relative(realRoot, listFile)));
  };
  const result = (key: string): AddedCitation => ({
    key,
    list: path.relative(realRoot, listFile).split(path.sep).join('/'),
    missingIn: existing ? null : path.relative(realRoot, main).split(path.sep).join('/'),
    bibliography: existing
      ? null
      : {
          name: NEW_LIST,
          // The package natbib does not work with the simplest style.
          style: texts.some((text) => /\\bibliographystyle\s*\{/.test(text))
            ? null
            : texts.some((text) => /\\usepackage[^{}]*\{[^}]*\bnatbib\b/.test(text))
              ? 'plainnat'
              : 'plain',
        },
  });

  const known = findKey((await readList())?.text ?? '', doi);
  if (known) return result(known);

  const facts = await lookUpDoi(doi, fetch);
  // Read again: the answer can take seconds, and another source may have been added.
  const list = await readList();
  const text = list?.text ?? '';
  const added = findKey(text, doi);
  if (added) return result(added);
  const key = freeKey(text, suggestKey(facts));
  const separator = text.trim() === '' ? '' : text.endsWith('\n') ? '\n' : '\n\n';
  const addition = separator + writeBibEntry(facts, key, doi);
  const format = list?.format ?? { lineEnding: '\n', byteOrderMark: false };
  await fs.mkdir(path.dirname(listFile), { recursive: true });
  // Only adds to the end, so nothing that is in the file can get lost.
  await fs.appendFile(listFile, encodeText(addition, { ...format, byteOrderMark: false }), 'utf8');
  return result(key);
}
