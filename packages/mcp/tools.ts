/**
 * What each tool does. The real work happens in @reda/core; this file finds the open
 * project and puts the results into words.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { CallToolResult } from '@modelcontextprotocol/server';
import {
  AI_BUILD_FOLDER,
  answerNoteInFile,
  ASSISTANT_AUTHOR,
  compileProjectFile,
  createFile,
  defaultConnectionFile,
  History,
  listDocuments,
  listNotes,
  ProjectFileError,
  readCompileLimit,
  readConnection,
  readTextFile,
  removeNoteInFile,
  replaceText,
  resolveInside,
  ReviewStore,
  sourceExcerpt,
  TectonicAdapter,
  type CompilerAdapter,
  type Severity,
} from '@reda/core';
import { countPages, renderPage } from '@reda/core/pdf';

type Content = CallToolResult['content'];

/** Enough to work with; a long document can have hundreds of layout warnings. */
const MAX_PROBLEMS = 30;
/** After a pause of this length, the next edit of an assistant counts as new work. */
const NEW_WORK_MS = 10 * 60_000;
/** Lines of the document shown above and below each problem. */
const CONTEXT_LINES = 2;

const ORDER: Record<Severity, number> = { error: 0, warning: 1, badbox: 2 };

/** The last compile of a document. */
interface LastCompile {
  pdfPath: string;
  success: boolean;
  startedAt: number;
}

/** A path as the app writes it: with "/", and without "./" at its start. */
const relativeName = (file: string) => path.posix.normalize(file.replaceAll('\\', '/'));

/** Wraps text as an answer. */
const text = (value: string): Content => [{ type: 'text', text: value }];

/**
 * Reads a setting that the AI app passes on. An app that leaves an optional setting
 * unfilled can pass an empty text or its placeholder, "${user_config...}".
 */
function setting(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const value = env[name]?.trim();
  return value && !value.startsWith('${') ? value : undefined;
}

/** The tools, with the memory they share. */
export class RedaTools {
  readonly #env: NodeJS.ProcessEnv;
  readonly #createCompiler: (tectonicPath: string) => CompilerAdapter;
  readonly #lastCompiles = new Map<string, LastCompile>();
  /** The version history of each project, and when an assistant last edited it. */
  readonly #histories = new Map<string, { history: History; editedAt: number }>();
  #queue: Promise<unknown> = Promise.resolve();

  /**
   * @param env Settings from the AI app: REDA_FOLDER and REDA_TECTONIC replace what the
   *   Reda app recorded, and REDA_CONNECTION_FILE is the place of that record.
   * @param createCompiler Only tests replace this, to work without the real compiler.
   */
  constructor(
    env: NodeJS.ProcessEnv = process.env,
    createCompiler: (tectonicPath: string) => CompilerAdapter = (file) => new TectonicAdapter(file),
  ) {
    this.#env = env;
    this.#createCompiler = createCompiler;
  }

  /** Lists the LaTeX files of the project. */
  async listDocuments(): Promise<Content> {
    const root = await this.#projectFolder();
    const { files, mainDocuments } = await listDocuments(root);
    const lines = files.map((file) =>
      mainDocuments.includes(file) ? `${file} (main document)` : file,
    );
    // Only the name: the full path often contains the user's own name.
    return text(
      `Project: ${path.basename(root)}\n${lines.join('\n') || 'There are no LaTeX files in this folder.'}`,
    );
  }

  /** Returns a file's text. */
  async readDocument(file: string, firstLine?: number, lastLine?: number): Promise<Content> {
    const root = await this.#projectFolder();
    const content = (await readTextFile(await resolveInside(root, file))).text;
    if (firstLine === undefined && lastLine === undefined) return text(content);

    const lines = content.split('\n');
    const first = firstLine ?? 1;
    const last = Math.min(lastLine ?? lines.length, lines.length);
    if (first > last) {
      throw new ProjectFileError(`${file} has ${lines.length} lines, so there is nothing to show.`);
    }
    // The note is separate, so it cannot be mistaken for text of the document.
    return [
      { type: 'text', text: `Lines ${first}-${last} of ${lines.length}:` },
      { type: 'text', text: lines.slice(first - 1, last).join('\n') },
    ];
  }

  /** Replaces an exact piece of text. */
  async editDocument(file: string, oldText: string, newText: string): Promise<Content> {
    const root = await this.#projectFolder();
    await this.#keepVersion(root);
    const { firstLine, lastLine } = await replaceText(
      root,
      file,
      oldText,
      newText,
      (before, edit) =>
        this.#remember(root, (review) => review.addEdit(relativeName(file), before, edit)),
    );
    const place = firstLine === lastLine ? `line ${firstLine}` : `lines ${firstLine}-${lastLine}`;
    return text(`Saved. The new text is at ${place} of ${file}.`);
  }

  /** Creates a new file. */
  async createDocument(file: string, content: string): Promise<Content> {
    const root = await this.#projectFolder();
    await this.#keepVersion(root);
    const name = await createFile(root, file, content);
    await this.#remember(root, (review) => review.addFile(name));
    return text(`Created ${name}.`);
  }

  /** Lists the notes that the user or a reader has written in the text. */
  async listNotes(file?: string): Promise<Content> {
    const root = await this.#projectFolder();
    const notes = await listNotes(root, file && relativeName(file));
    if (notes.length === 0) return text('There are no notes.');
    const shown = notes.map(({ quote, isQuoteThere, ...note }) => ({
      ...note,
      ...(quote === null ? { about: 'the whole paragraph' } : { about_words: quote }),
      ...(!isQuoteThere && { words_have_changed: true }),
    }));
    return text(JSON.stringify(shown, null, 2));
  }

  /** Writes an answer below a note. The PDF does not change, so nothing has to be reviewed. */
  async answerNote(file: string, id: string, answer: string): Promise<Content> {
    const root = await this.#projectFolder();
    await this.#keepVersion(root);
    const name = relativeName(file);
    await answerNoteInFile(
      root,
      name,
      id,
      { author: ASSISTANT_AUTHOR, text: answer },
      (before, edit) => this.#remember(root, (review) => review.follow(name, before, edit)),
    );
    return text('The answer is below the note in Reda.');
  }

  /** Removes a note that is done. */
  async resolveNote(file: string, id: string): Promise<Content> {
    const root = await this.#projectFolder();
    await this.#keepVersion(root);
    const name = relativeName(file);
    await removeNoteInFile(root, name, id, (before, edit) =>
      this.#remember(root, (review) => review.follow(name, before, edit)),
    );
    return text('The note is removed.');
  }

  /** Compiles a document and reports its problems. */
  async compile(file?: string, signal?: AbortSignal): Promise<Content> {
    return this.#inTurn(async () => {
      const root = await this.#projectFolder();
      const compiler = this.#createCompiler(await this.#tectonicPath());
      const startedAt = Date.now();
      const result = await compileProjectFile(compiler, root, await this.#document(root, file), {
        outputFolder: AI_BUILD_FOLDER,
        timeLimitMs: readCompileLimit((await this.#connection()).compileLimitMs),
        ...(signal && { signal }),
      });
      this.#lastCompiles.set(path.join(root, result.rootFile), {
        pdfPath: result.pdfPath,
        success: result.success,
        startedAt,
      });

      const sorted = result.diagnostics.toSorted((a, b) => ORDER[a.severity] - ORDER[b.severity]);
      const problems = sorted.slice(0, MAX_PROBLEMS).map((diagnostic) => {
        const excerpt = diagnostic.line && this.#excerpt(root, diagnostic.file, diagnostic.line);
        return { ...diagnostic, ...(excerpt && { excerpt }) };
      });
      const report = {
        document: result.rootFile,
        success: result.success,
        ...(result.success && { pages: await countPages(result.pdfPath) }),
        ...(result.offline && { offline: true }),
        diagnostics: problems,
        ...(sorted.length > problems.length && { notShown: sorted.length - problems.length }),
      };
      return text(JSON.stringify(report, null, 2));
    });
  }

  /** Draws a page of the last PDF. */
  async renderPage(file: string | undefined, pageNumber: number): Promise<Content> {
    return this.#inTurn(async () => {
      const root = await this.#projectFolder();
      const document = await this.#document(root, file);
      const last = this.#lastCompiles.get(path.join(root, document));
      if (!last || !fs.existsSync(last.pdfPath)) {
        throw new ProjectFileError(`There is no PDF of ${document} yet. Run compile first.`);
      }
      const { png, pages } = await renderPage(last.pdfPath, pageNumber);
      if (!png) throw new ProjectFileError(`The PDF has ${pages} pages; there is no such page.`);

      const notes = [`Page ${pageNumber} of ${pages} of ${document}.`];
      if (!last.success) notes.push('The last compile failed, so this is an older version.');
      else if (await this.#changedSince(root, last.startedAt)) {
        notes.push('The files have changed since this PDF was made. Run compile to update it.');
      }
      return [
        { type: 'text', text: notes.join(' ') },
        { type: 'image', data: png.toString('base64'), mimeType: 'image/png' },
      ];
    });
  }

  /**
   * Saves a version before an assistant starts to change a project, so that the user can go
   * back to their own text in Reda.
   */
  async #keepVersion(root: string): Promise<void> {
    const now = Date.now();
    const project = this.#histories.get(root) ?? { history: new History(root), editedAt: 0 };
    this.#histories.set(root, project);
    const isNewWork = now - project.editedAt > NEW_WORK_MS;
    project.editedAt = now;
    if (!isNewWork) return;
    try {
      await project.history.record('before-ai', 'Before an AI edit');
    } catch (error) {
      // The user asked for the edit, and a folder can be too large for a history. The output
      // for errors is the only one that is not part of the connection with the AI app.
      console.error('Saving a version', error);
    }
  }

  /** Notes a change, so that the user can keep it or undo it in Reda. */
  async #remember(root: string, note: (review: ReviewStore) => Promise<void>): Promise<void> {
    try {
      await note(new ReviewStore(root));
    } catch (error) {
      // The user asked for the edit, and can still go back to the version before it.
      console.error('Remembering an edit', error);
    }
  }

  /** Finds the project folder: the one set in the AI app, or the one open in Reda. */
  async #projectFolder(): Promise<string> {
    const folder = setting(this.#env, 'REDA_FOLDER') ?? (await this.#connection()).projectFolder;
    if (!folder) {
      throw new ProjectFileError('No project is open. Ask the user to open a folder in Reda.');
    }
    try {
      return await fs.promises.realpath(folder);
    } catch {
      throw new ProjectFileError(
        'The project folder does not exist anymore. Ask the user to open a folder in Reda.',
      );
    }
  }

  /** Finds the compiler: the one set in the AI app, or the one that came with Reda. */
  async #tectonicPath(): Promise<string> {
    const file = setting(this.#env, 'REDA_TECTONIC') ?? (await this.#connection()).tectonicPath;
    if (!file || !fs.existsSync(file)) {
      throw new ProjectFileError(
        'The LaTeX compiler was not found. Ask the user to start Reda and open a folder once.',
      );
    }
    return file;
  }

  #connection() {
    return readConnection(setting(this.#env, 'REDA_CONNECTION_FILE') ?? defaultConnectionFile());
  }

  /** Returns the requested file, or the project's main document. */
  async #document(root: string, file: string | undefined): Promise<string> {
    const document = file ?? (await listDocuments(root)).startFile;
    if (!document) throw new ProjectFileError('There are no LaTeX files in this folder.');
    return document;
  }

  /** Returns the lines around a problem, or undefined for files outside the project. */
  #excerpt(root: string, file: string, line: number): string | undefined {
    try {
      const source = fs.readFileSync(path.join(root, file), 'utf8');
      return sourceExcerpt(source, line, CONTEXT_LINES);
    } catch {
      return undefined;
    }
  }

  /** True when a LaTeX file was saved after a moment. */
  async #changedSince(root: string, moment: number): Promise<boolean> {
    const { files } = await listDocuments(root);
    return files.some((file) => {
      const stats = fs.statSync(path.join(root, file), { throwIfNoEntry: false });
      return stats !== undefined && stats.mtimeMs > moment;
    });
  }

  /** Runs one task after the other, because they share the folder with the results. */
  #inTurn<T>(task: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(task);
    // The next task must also run when this one fails.
    this.#queue = result.catch(() => {});
    return result;
  }
}
