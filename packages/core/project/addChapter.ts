/**
 * Adds a chapter to a document: a new file with its heading, and the line that includes it.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  CHAPTER_FOLDER,
  chapterHeading,
  chapterText,
  findChapterPlaces,
  firstHeading,
  includeChapter,
  type ChapterPlace,
  type ChapterPlan,
} from '../latex/chapters.ts';
import { relativeToProject } from './compileProjectFile.ts';
import { CHANGED_MEANWHILE, changeFiles, readExact, type ExactText } from './changeFiles.ts';
import { encodeText, isInside, ProjectFileError } from './projectFiles.ts';
import { documentFiles, isMainDocument, mainDocumentOf, readOrNull } from './rootDocument.ts';
import { saveNewFile } from './saveNewFile.ts';

interface PlannedChapter extends ChapterPlan {
  realRoot: string;
  /** Full path of the main document. */
  mainFile: string;
  /** What the main document contains. */
  content: ExactText;
  /** The same with LF line endings, which the places belong to. */
  text: string;
}

/** Finds the main document and the places in it. */
async function makePlan(root: string, openFile: string): Promise<PlannedChapter> {
  const realRoot = await fs.realpath(root);
  const mainFile = await mainDocumentOf(realRoot, openFile);
  const main = relativeToProject(realRoot, mainFile);
  const content = await readExact(mainFile);
  const text = content.text.replaceAll('\r\n', '\n');
  if (!isMainDocument(text)) {
    throw new ProjectFileError(
      `Reda cannot tell which document ${openFile} belongs to. Open the main document first.`,
    );
  }
  const read = (file: string) => (isInside(realRoot, file) ? readOrNull(file) : null);
  const others = documentFiles(mainFile, read).map((file) => read(file) ?? '');
  const heading = chapterHeading(text, others);
  if (!heading) {
    throw new ProjectFileError(`${main} is a kind of document that has no chapters or sections.`);
  }
  const titleOf = (name: string) => {
    const file = path.resolve(path.dirname(mainFile), name);
    return firstHeading(read(`${file}.tex`) ?? read(file) ?? '');
  };
  const found = findChapterPlaces(text, heading, titleOf);
  if (!found) {
    throw new ProjectFileError(
      `${main} has no \\begin{document}, so there is no place for a chapter.`,
    );
  }
  return { ...found, main, heading, realRoot, mainFile, content, text };
}

/**
 * Says where a new chapter can go.
 *
 * @param openFile Any file of the document, relative to the project folder.
 */
export async function planChapter(root: string, openFile: string): Promise<ChapterPlan> {
  const { main, heading, command, places, suggested } = await makePlan(root, openFile);
  return { main, heading, command, places, suggested };
}

/**
 * Creates the file of a chapter and includes it in the main document.
 *
 * @param place One of the places of planChapter. It is refused if the document has changed since.
 * @returns The new file and the main document, both relative to the project folder.
 */
export async function addChapter(
  root: string,
  openFile: string,
  title: string,
  place: ChapterPlace,
): Promise<{ file: string; main: string }> {
  if (title.trim() === '') throw new ProjectFileError('Type a title for the chapter.');
  const plan = await makePlan(root, openFile);
  const { realRoot, main, mainFile, content, text } = plan;
  if (!plan.places.some(({ at, label }) => at === place.at && label === place.label)) {
    throw new ProjectFileError(CHANGED_MEANWHILE);
  }
  // The new file and the new line get the line endings of the main document.
  const lineEnding = content.text.includes('\r\n') ? '\r\n' : '\n';
  const store = (code: string) => encodeText(code, { lineEnding, byteOrderMark: false });
  const created = await saveNewFile(realRoot, main, {
    folder: CHAPTER_FOLDER,
    // A title such as "Results vs. theory" has no ending to remove.
    name: `${title}.tex`,
    otherName: 'chapter',
    ending: 'tex',
    bytes: new TextEncoder().encode(store(chapterText(title, plan.heading, text))),
  });
  const newFile = path.join(path.dirname(mainFile), created);
  const name = created.replace(/\.tex$/, '');
  const changes = includeChapter(text, place.at, plan.command, name).map(
    ({ from, to, insert }) => ({
      from: storedPosition(content.text, from),
      to: storedPosition(content.text, to),
      insert: store(insert),
    }),
  );
  try {
    await changeFiles([{ file: mainFile, old: content, changes }]);
  } catch (error) {
    // Made a moment ago by this call, so nothing of the user can be in it.
    await fs.rm(newFile, { force: true });
    throw error;
  }
  return { file: relativeToProject(realRoot, newFile), main };
}

/** Finds a position of a text with LF line endings in the text as it is stored. */
function storedPosition(storedText: string, position: number): number {
  let left = position;
  let at = 0;
  for (;;) {
    const end = storedText.indexOf('\r\n', at);
    if (end === -1 || end - at >= left) return at + left;
    left -= end - at + 1;
    at = end + 2;
  }
}
