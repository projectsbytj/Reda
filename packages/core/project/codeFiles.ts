/** Files with program code: adding one to the project, reading it, and finding the used ones. */

import fs from 'node:fs/promises';
import path from 'node:path';
import { hasWideCharacters, isPrintable, listedFiles } from '../latex/codeListing.ts';
import { SHOWN_LINES, type AddedCode, type CodeResult } from './codeResult.ts';
import { countLines, decodeCode, MAX_CODE_BYTES, type CodeText } from './codeText.ts';
import { isInside, ProjectFileError } from './projectFiles.ts';
import { isMainDocument, mainDocumentOf } from './rootDocument.ts';
import { saveNewFile } from './saveNewFile.ts';

/** The folder for copies, next to the main document. */
const CODE_FOLDER = 'code';
/** Characters with a meaning in LaTeX, also in the name of a file. */
const UNUSABLE = /[%#{}~^$\\]/;
/** A card shows no more of a line. A file made by a program can have one endless line. */
const MAX_SHOWN_LENGTH = 300;

/**
 * Makes a file with program code ready for a document. A file in the project stays where it is,
 * so that the document follows it. Any other file is copied to the folder "code".
 *
 * @param file The LaTeX file that will use it, relative to the project folder.
 * @param source Full path of the file; empty if it has none.
 */
export async function addCodeFile(
  root: string,
  file: string,
  name: string,
  source: string,
  bytes: Uint8Array,
): Promise<AddedCode> {
  if (!isPrintable(name)) {
    throw new ProjectFileError(`Reda does not know ${name} as a file with program code.`);
  }
  if (bytes.length > MAX_CODE_BYTES) {
    throw new ProjectFileError('This file is larger than 5 MB. A document cannot print so much.');
  }
  const code = decodeCode(bytes);
  if (!code) throw new ProjectFileError(`${name} is not a text file, so it cannot be printed.`);
  const facts = {
    hasWideCharacters: hasWideCharacters(code.text),
    lineCount: countLines(code.text),
  };
  const isUtf8 = code.encoding !== 'windows-1252';

  const realRoot = await fs.realpath(root);
  const realSource = source && (await fs.realpath(source).catch(() => ''));
  if (realSource && isPrintable(realSource) && isInside(realRoot, realSource)) {
    const main = await mainDocumentOf(realRoot, file);
    const relative = path.relative(path.dirname(main), realSource).split(path.sep).join('/');
    if (UNUSABLE.test(relative)) {
      throw new ProjectFileError(
        `LaTeX cannot read ${relative}, because of a special character in its name. Rename it first.`,
      );
    }
    return { path: relative, isCopy: false, isConverted: false, isUnreadable: !isUtf8, ...facts };
  }
  const saved = await saveNewFile(root, file, {
    folder: CODE_FOLDER,
    name,
    otherName: 'code',
    ending: path.extname(name).slice(1),
    bytes: isUtf8 ? bytes : new TextEncoder().encode(convert(bytes)),
    isCode: true,
  });
  return { path: saved, isCopy: true, isConverted: !isUtf8, isUnreadable: false, ...facts };
}

/** Changes a file from Windows-1252 to UTF-8, with its own line endings. */
const convert = (bytes: Uint8Array) => new TextDecoder('windows-1252').decode(bytes);

/** Finds a file that a document names. */
async function findCode(
  root: string,
  file: string,
  code: string,
): Promise<{ name: string; target: string } | 'missing' | 'outside'> {
  const realRoot = await fs.realpath(root);
  const target = path.resolve(path.dirname(await mainDocumentOf(realRoot, file)), code);
  // Checked before the disk is touched, as in readImage.
  if (!isInside(realRoot, target)) return 'outside';
  const real = await fs.realpath(target).catch(() => null);
  if (!real || !(await fs.stat(real)).isFile()) return 'missing';
  if (!isInside(realRoot, real)) return 'outside';
  return { name: path.relative(realRoot, target).split(path.sep).join('/'), target: real };
}

/** Returns the full path of a file that a document names, to show it in its folder. */
export async function resolveCodeFile(root: string, file: string, code: string): Promise<string> {
  const place = await findCode(root, file, code);
  if (typeof place !== 'string') return place.target;
  throw new ProjectFileError(
    place === 'missing' ? `${code} was not found.` : `${code} is outside the project folder.`,
  );
}

/**
 * Reads some lines of a file that a document names, for its card in the visual view.
 *
 * @param code The path in the document.
 * @param first The first line, counted from 1.
 * @param last The last line, or null for the end of the file.
 */
export async function readCodeFile(
  root: string,
  file: string,
  code: string,
  first = 1,
  last: number | null = null,
): Promise<CodeResult> {
  const place = await findCode(root, file, code);
  if (typeof place === 'string') return { status: place };
  const { name, target } = place;
  const stats = await fs.stat(target);
  if (stats.size > MAX_CODE_BYTES) return { status: 'unsupported' };
  const read: CodeText | null = decodeCode(await fs.readFile(target));
  if (!read) return { status: 'unsupported' };
  const start = Math.max(1, first) - 1;
  const end = Math.min(last ?? Infinity, start + SHOWN_LINES, countLines(read.text));
  return {
    status: 'found',
    file: name,
    lines: read.text
      .split('\n')
      .slice(start, Math.max(start, end))
      .map((line) => line.slice(0, MAX_SHOWN_LENGTH)),
    lineCount: countLines(read.text),
  };
}

/**
 * Finds the files with program code that the documents of a project print.
 *
 * The version history keeps only these. A folder can also hold a large program that has nothing
 * to do with the report, which would make the history slow and full.
 *
 * @param sources The LaTeX files of the project with their names, relative to the project folder.
 * @returns Names relative to the project folder, with "/". The files may not exist.
 */
export function usedCodeFiles(sources: readonly { file: string; text: string }[]): string[] {
  // LaTeX starts at the folder of the main document. Without any, it is the project folder.
  const folders = new Set(['']);
  for (const { file, text } of sources) {
    if (isMainDocument(text)) folders.add(path.posix.dirname(file));
  }
  const names = sources.flatMap(({ text }) => listedFiles(text)).map((listed) => listed.path);
  const found = names.flatMap((name) =>
    [...folders].map((folder) => path.posix.normalize(path.posix.join(folder, name))),
  );
  return [...new Set(found)].filter(
    (name) =>
      isPrintable(name) &&
      !path.posix.isAbsolute(name) &&
      // Neither outside the project nor in a hidden folder, where nothing can be restored to.
      !name.split('/').some((part) => part.startsWith('.') || part === 'node_modules'),
  );
}
