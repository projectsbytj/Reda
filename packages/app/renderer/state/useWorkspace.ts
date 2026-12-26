/**
 * Everything the interface knows and does: the open project and file, saving, compiling
 * and the problems found. The components only show this and pass on clicks.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  activeSources,
  activeText,
  changeVersions,
  dataVersion,
  decodeData,
  keepTable,
  linkComment,
  linkedTables,
  readData,
  updateTable,
  AutoCompiler,
  VALUES_FILE,
  DEFAULT_COMPILE_DELAY_MS,
  DEFAULT_COMPILE_LIMIT_MS,
  DEFAULT_NOTE_AUTHOR,
  bibliographyCode,
  cleanAuthor,
  checkDocument,
  changeSetting,
  countUses,
  countWords,
  findBlurry,
  findQuantity,
  formatForAi,
  imageSize,
  includeValues,
  keepNumbers,
  canChangePdf,
  knowDocument,
  type AddedCode,
  referenceTargets,
  valueCode,
  type CompileProgress,
  type Diagnostic,
  type Finding,
  type KnownDocument,
  type PdfArea,
  type PlacedTarget,
  type Quantity,
  type Range,
  type DataFile,
  type DocumentInfo,
  type VersionChange,
  type Versions,
  type ReportValue,
  type ReviewedFile,
  type SettingName,
  type TextContext,
  type ValueChange,
  type ValueDraft,
} from '@reda/core/browser';
import type {
  CompileReport,
  DocumentChoices,
  FileAction,
  NewDocument,
  Project,
  ProjectChange,
  Theme,
} from '../../shared/api.ts';
import type { Picked, PickerContents } from '../components/InsertPicker.tsx';
import type { DataChoice } from '../components/DataDialog.tsx';
import type { TableUpdate } from '../components/TableUpdateBar.tsx';
import { placesOf, type ReviewPlace } from '../components/ReviewBar.tsx';
import type { ShownValues } from '../components/ValuesPanel.tsx';
import type { InsertKind } from '../editor/insertCommands.ts';
import {
  LatexEditor,
  type EditorMode,
  type FormatCommand,
  type ReplaceDoi,
  type ShowImages,
} from '../editor/latexEditor.ts';
import { isOfferOff, setOfferOff } from '../editor/visual/quantityOffer.ts';
import { describeAddedCode } from '../editor/addedCode.ts';
import { isTallFile } from '../editor/visual/pictures.ts';
import type { PdfClick } from '../pdf/pdfDisplay.ts';
import { printedImages } from '../pdf/printedImages.ts';
import { printPdf } from '../pdf/printPdf.ts';

/** What is happening right now, for the status bar. */
export type Activity = { phase: 'idle' } | CompileProgress;

/** The PDF on screen. */
export interface ShownPdf {
  /** The document it belongs to. */
  rootFile: string;
  data: Uint8Array;
}

/** The open file has unsaved edits, but another program changed it. */
export interface Conflict {
  /** True when the file was deleted. */
  deleted: boolean;
}

/** What the panels show about the complete document. */
interface DocumentSummary {
  headings: PlacedTarget[];
  words: number;
  /** Words in the selection; 0 without one. */
  selected: number;
  values: readonly ReportValue[];
  /** How often the document uses each command. */
  uses: ReadonlyMap<string, number>;
  versions: Versions | null;
}

const EMPTY_SUMMARY: DocumentSummary = {
  headings: [],
  words: 0,
  selected: 0,
  values: [],
  uses: new Map(),
  versions: null,
};

/** A new value whose number is in other places too. The user decides about each of them. */
interface SameNumber {
  value: ReportValue;
  /** The number as it was in the text. */
  quantity: Quantity;
  /** The files that are left, starting with the one on screen. */
  files: string[];
  /** The place that is selected now. */
  range: Range;
}

const NO_CHOICES: DocumentChoices = { ignored: [] };

/** The open list of targets or sources. */
interface Picker {
  contents: PickerContents;
  /** The reference to change or the citation to extend; null to insert a new one. */
  replaced: Range | null;
}

/** Saving stopped because of a conflict. The banner explains it, so no extra message. */
class ConflictError extends Error {}

/** A compile that was stopped, and what it was made from. */
interface StoppedCompile {
  report: CompileReport;
  /** The texts of the document; see sourcesOf. */
  sources: string;
  /** The number of changes to other files, such as images. */
  otherChanges: number;
}

/** The texts of all files of a document in one text, to notice every change. */
const sourcesOf = (info: DocumentInfo) =>
  JSON.stringify(info.sources.map(({ file, text }) => [file, text]));

/** Only .tex files contain text; the others are lists of references or definitions. */
const canBeVisual = (file: string | null) => file?.toLowerCase().endsWith('.tex') ?? false;

/** The panels are drawn again this long after the last keystroke, so typing stays fast. */
const TEXT_DELAY_MS = 200;

/** Turns an unknown error into text for the user. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Creates the workspace.
 *
 * Values that only the actions need are kept in refs: the actions run long after the
 * drawing that created them, and a ref always holds the newest value.
 */
export function useWorkspace() {
  const [project, setProject] = useState<Project | null>(null);
  const [openFile, setOpenFile] = useState<string | null>(null);
  const [unsaved, setUnsaved] = useState(false);
  const [activity, setActivity] = useState<Activity>({ phase: 'idle' });
  const [report, setReport] = useState<CompileReport | null>(null);
  const [pdf, setPdf] = useState<ShownPdf | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [mode, setMode] = useState<EditorMode>('code');
  const [context, setContext] = useState<TextContext | null>(null);
  const [pdfTarget, setPdfTarget] = useState<PdfArea | null>(null);
  const [theme, setTheme] = useState<Theme>('system');
  /** The data file in the window for a table or plot. */
  const [dataFile, setDataFile] = useState<{ file: File; text: string; data: DataFile } | null>(
    null,
  );
  /** A table whose data file has changed. */
  const [tableUpdate, setTableUpdate] = useState<TableUpdate | null>(null);
  /** Texts of the files of the document that are not open. */
  const [otherTexts, setOtherTexts] = useState<string[]>([]);
  const [reviewAiEdits, setReviewAiEdits] = useState(true);
  const [review, setReview] = useState<ReviewedFile[]>([]);
  /** The change on screen; null while the user has not started to review. */
  const [reviewPlace, setReviewPlace] = useState<ReviewPlace | null>(null);
  const [automaticUpdates, setAutomaticUpdates] = useState(true);
  const [noteName, setNoteName] = useState(DEFAULT_NOTE_AUTHOR);
  const noteNameRef = useRef(DEFAULT_NOTE_AUTHOR);
  const [isStarting, setIsStarting] = useState(true);
  const [showsHistory, setShowsHistory] = useState(false);
  const [showsDocumentSettings, setShowsDocumentSettings] = useState(false);
  /** The text of the open file, for the panels around the editor. */
  const [documentText, setDocumentText] = useState('');
  const [summary, setSummary] = useState<DocumentSummary>(EMPTY_SUMMARY);
  const [rootFile, setRootFile] = useState<string | null>(null);
  const [choices, setChoices] = useState<DocumentChoices>(NO_CHOICES);
  const [checkCount, setCheckCount] = useState(0);
  const [showsCheck, setShowsCheck] = useState(false);
  const [findings, setFindings] = useState<Finding[] | null>(null);
  const [shownValues, setShownValues] = useState<ShownValues | null>(null);
  const [showsSymbols, setShowsSymbols] = useState(false);
  const [sameNumber, setSameNumber] = useState<SameNumber | null>(null);
  const [picker, setPicker] = useState<Picker | null>(null);
  const [compileDelayMs, setCompileDelayMs] = useState(DEFAULT_COMPILE_DELAY_MS);
  const [compileLimitMs, setCompileLimitMs] = useState(DEFAULT_COMPILE_LIMIT_MS);

  const editor = useRef<LatexEditor | null>(null);
  const openFileRef = useRef<string | null>(null);
  const modeRef = useRef<EditorMode>('code');
  const pdfRef = useRef<ShownPdf | null>(null);
  const pdfRootRef = useRef<string | null>(null);
  const filesRef = useRef<string[]>([]);
  const unsavedRef = useRef(false);
  /** Words in the other files of the document. */
  const otherWordsRef = useRef(0);
  /** How often the files of the document use each command. */
  const otherUsesRef = useRef<[file: string, uses: Map<string, number>][]>([]);
  const knownRef = useRef<KnownDocument | null>(null);
  const reviewRef = useRef<ReviewedFile[]>([]);
  const reviewPlaceRef = useRef<ReviewPlace | null>(null);
  /** The last decision about changes by an assistant, while it is being saved and after that. */
  const decisionRef = useRef<Promise<void>>(Promise.resolve());
  const textTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const savingRef = useRef<Promise<void>>(Promise.resolve());
  const diagnosticsRef = useRef<Diagnostic[]>([]);
  /** How often Reda has saved the open file, to notice a save during a compile. */
  const saveCountRef = useRef(0);
  /** How often anything but the open file has changed. */
  const otherChangesRef = useRef(0);
  /** Main documents whose last compile was stopped. */
  const stoppedRef = useRef(new Map<string, StoppedCompile>());
  /** A message that must stay when the next compile ends, which removes older problems. */
  const lastingNoticeRef = useRef<string | null>(null);

  const markUnsaved = useCallback((value: boolean) => {
    unsavedRef.current = value;
    setUnsaved(value);
  }, []);

  /** Shows a message until the user closes it or opens another file. */
  const showLasting = useCallback((message: string | null) => {
    lastingNoticeRef.current = message;
    setNotice(message);
  }, []);

  /** Shows an unexpected problem to the user. */
  const showError = useCallback((error: unknown) => {
    if (!(error instanceof ConflictError)) setNotice(messageOf(error));
  }, []);

  /** Looks for a table in the open file whose data file has changed. */
  const checkTables = useCallback(async () => {
    const file = openFileRef.current;
    if (!file || !canBeVisual(file) || !editor.current) return;
    let found: TableUpdate | null = null;
    for (const linked of linkedTables(editor.current.text)) {
      const text = await window.reda.readData(file, linked.path);
      if (text === null || dataVersion(text) === linked.version) continue;
      const data = readData(text);
      const update = data && updateTable(editor.current.text, linked, data, text);
      // The user can have typed a new value already, or only the end of the file is different.
      if (update?.cells.length === 0) continue;
      found = { path: linked.path, cells: update?.cells ?? null };
      break;
    }
    if (openFileRef.current === file) setTableUpdate(found);
  }, []);

  /** Shows a list of changes by an assistant, and remembers it for the actions. */
  const updateReview = useCallback((files: ReviewedFile[], place: ReviewPlace | null) => {
    const left = files.filter(({ isNew, changes }) => isNew || changes.length > 0);
    reviewRef.current = left;
    reviewPlaceRef.current = left.length > 0 ? place : null;
    setReview(left);
    setReviewPlace(reviewPlaceRef.current);
  }, []);

  /**
   * Saves a decision after the ones before it. At the same time, an older one could finish
   * last and win.
   */
  const saveDecision = useCallback((save: () => Promise<void>): Promise<void> => {
    decisionRef.current = decisionRef.current.catch(() => {}).then(save);
    return decisionRef.current;
  }, []);

  /** Reads the changes by an assistant again and marks those of the open file. */
  const loadReview = useCallback(async () => {
    let files: ReviewedFile[];
    let decision: Promise<void>;
    do {
      decision = decisionRef.current;
      await decision.catch(() => {});
      files = await window.reda.readReview();
      // A decision during the reading is not in this list, which would bring the change back.
    } while (decision !== decisionRef.current);
    const place = reviewPlaceRef.current;
    const file = openFileRef.current;
    const entry = files.find((known) => known.file === file);
    editor.current?.setReview(entry?.changes ?? [], place !== null, place?.id ?? null);
    updateReview(files, place);
  }, [updateReview]);

  /** Saves which changes of the open file are left, and where they are now. */
  const saveReview = useCallback(async () => {
    const file = openFileRef.current;
    if (!file || !editor.current) return;
    const entry = reviewRef.current.find((known) => known.file === file);
    if (entry?.isNew) return;
    const changes = editor.current.review;
    if (!entry && changes.length === 0) return;
    const known = [...new Set([...(entry?.changes ?? []), ...changes].map(({ id }) => id))];
    const others = reviewRef.current.map((other) =>
      other === entry ? { ...other, changes } : other,
    );
    updateReview(
      entry ? others : [...others, { file, isNew: false, changes }],
      reviewPlaceRef.current,
    );
    await saveDecision(() => window.reda.decideReview(file, known, changes));
  }, [saveDecision, updateReview]);

  /** Writes the editor's text to the open file. */
  const write = useCallback(
    async (file: string, text: string, overwrite: boolean) => {
      // Before waiting, so that a keystroke during the saving counts as a new edit.
      markUnsaved(false);
      saveCountRef.current += 1;
      try {
        const result = await window.reda.saveFile(file, text, overwrite);
        if (!result.saved) {
          setConflict({ deleted: result.diskText === null });
          throw new ConflictError(
            'Another program changed the open file. Choose first which version to keep.',
          );
        }
        setConflict(null);
        // With the new places of the changes that the user has not decided about.
        if (openFileRef.current === file && reviewRef.current.some((known) => known.file === file))
          await saveReview();
      } catch (error) {
        markUnsaved(true);
        throw error;
      }
    },
    [markUnsaved, saveReview],
  );

  /** Saves the open file if it has unsaved edits. */
  const save = useCallback(async () => {
    // One after the other, so an older text can never replace a newer one.
    await savingRef.current.catch(() => {});
    const file = openFileRef.current;
    if (!file || !editor.current || !unsavedRef.current) return;
    savingRef.current = write(file, editor.current.text, false);
    await savingRef.current;
  }, [write]);

  /** Marks the problems of the open file in the editor. */
  const showMarks = useCallback(() => {
    editor.current?.showDiagnostics(
      diagnosticsRef.current.filter(({ file }) => file === openFileRef.current),
    );
  }, []);

  /** Shows the headings and words of the text of now. */
  const summarize = useCallback(() => {
    if (!editor.current || !canBeVisual(openFileRef.current)) {
      setSummary(EMPTY_SUMMARY);
      return;
    }
    const { text, selection, facts } = editor.current;
    const uses = countUses(text);
    for (const [file, counts] of otherUsesRef.current) {
      if (file === openFileRef.current) continue;
      for (const [command, count] of counts) uses.set(command, (uses.get(command) ?? 0) + count);
    }
    setSummary({
      headings: facts.targets.filter(({ kind }) => kind === 'heading'),
      words: countWords(activeText(text, facts.versions)) + otherWordsRef.current,
      versions: facts.versions,
      selected: selection.from < selection.to ? countWords(text, selection) : 0,
      values: facts.values,
      uses,
    });
  }, []);
  /** Does this a moment after the last change. */
  const summarizeSoon = useCallback(() => {
    clearTimeout(textTimerRef.current);
    textTimerRef.current = setTimeout(() => {
      setDocumentText(editor.current?.text ?? '');
      summarize();
    }, TEXT_DELAY_MS);
  }, [summarize]);

  /**
   * Reads all files of the document again, with the numbers that LaTeX gave its labels.
   *
   * @param hasNumbers False after a compile that failed, which leaves no new numbers.
   */
  const describe = useCallback(
    async (file: string, hasNumbers: boolean) => {
      const info = await window.reda.describeDocument(file);
      if (openFileRef.current !== file) return;
      const old = knownRef.current;
      const isSame = old?.info.rootFile === info.rootFile;
      knownRef.current = !hasNumbers && old && isSame ? keepNumbers(old, info) : knowDocument(info);
      editor.current?.setKnowledge(knownRef.current, file);
      const others = info.sources.filter((source) => source.file !== file);
      setOtherTexts(others.map(({ text }) => text));
      const active = activeSources(info.sources, info.rootFile);
      otherWordsRef.current = active
        .filter((source) => source.file !== file)
        .reduce((sum, { text }) => sum + countWords(text), 0);
      otherUsesRef.current = others
        // The definition of a value does not use it.
        .filter((source) => source.file.split('/').at(-1) !== VALUES_FILE)
        .map((source) => [source.file, countUses(source.text)]);
      summarize();
      setRootFile(info.rootFile);
    },
    [summarize],
  );

  /** Shows the result of a compile. */
  const showReport = useCallback(
    (result: CompileReport) => {
      setReport(result);
      diagnosticsRef.current = result.diagnostics;
      showMarks();
      setPdf((shown) => {
        // After a failed compile the PDF on screen already is the last good one.
        if (!result.success && shown?.rootFile === result.rootFile) return shown;
        return result.pdf && { rootFile: result.rootFile, data: result.pdf };
      });
    },
    [showMarks],
  );

  /** Compiles the open document and shows the result; see AutoCompileOptions.compile. */
  const compile = useCallback(
    async (signal: AbortSignal): Promise<boolean> => {
      const file = openFileRef.current;
      if (!file) return false;
      const saveCount = saveCountRef.current;
      const otherChanges = otherChangesRef.current;
      const stop = () => void window.reda.stopCompile().catch(showError);
      signal.addEventListener('abort', stop);
      setActivity({ phase: 'compiling' });
      try {
        const result = await window.reda.compile(file);
        // Another project or document may have been opened in the meantime, or a newer text
        // waits. Its own compile follows, so this result is of no use anymore.
        const isOld = () => signal.aborted || openFileRef.current !== file;
        if (isOld()) return false;
        // LaTeX reads the files while it runs. If one was saved meanwhile, it can have read half
        // of each text, and the error may not exist. The compile of the new text follows.
        if (!result.success && saveCountRef.current !== saveCount) return false;
        setNotice(lastingNoticeRef.current);
        await describe(file, result.success);
        if (isOld()) return false;
        showReport(result);
        stoppedRef.current.delete(result.rootFile);
        if (result.isStopped && knownRef.current) {
          const sources = sourcesOf(knownRef.current.info);
          stoppedRef.current.set(result.rootFile, { report: result, sources, otherChanges });
        }
        return result.success;
      } catch (error) {
        // The result on screen would belong to another document.
        if (openFileRef.current === file && !signal.aborted) {
          setReport(null);
          setPdf(null);
          diagnosticsRef.current = [];
          showMarks();
        }
        throw error;
      } finally {
        signal.removeEventListener('abort', stop);
        setActivity({ phase: 'idle' });
      }
    },
    [describe, showError, showMarks, showReport],
  );

  const scheduler = useRef<AutoCompiler | null>(null);
  scheduler.current ??= new AutoCompiler({
    save,
    hasUnsaved: () => unsavedRef.current,
    compile,
    onError: showError,
  });

  /** Stops the running compile because the user wants it. The text stays as it is. */
  const stopCompile = useCallback(() => {
    window.reda.stopCompile().catch(showError);
    // The button disappears, and typing should go on in the text.
    editor.current?.focus();
  }, [showError]);

  /** Opens a file in the editor and compiles its document. */
  const open = useCallback(
    async (file: string): Promise<boolean> => {
      if (file === openFileRef.current) return true;
      try {
        await save();
        const text = await window.reda.readFile(file);
        // The compile of the old file can take minutes, and nobody needs it anymore.
        scheduler.current?.cancel();
        openFileRef.current = file;
        setOpenFile(file);
        // A list of references opens as code, and the next document is visual again.
        editor.current?.setMode(canBeVisual(file) ? modeRef.current : 'code');
        editor.current?.load(text);
        markUnsaved(false);
        showLasting(null);
        setConflict(null);
        showMarks();
        await loadReview().catch(showError);
        checkTables().catch(showError);
        // The numbers of the last compile, until this one is done.
        await describe(file, true).catch(showError);
        const info = knownRef.current?.info;
        const stopped = info && stoppedRef.current.get(info.rootFile);
        // For example after a click on the problem, which can lead to an included file. The
        // same text would only run forever again.
        if (
          stopped &&
          stopped.sources === sourcesOf(info) &&
          stopped.otherChanges === otherChangesRef.current
        ) {
          showReport(stopped.report);
        } else scheduler.current?.compileNow();
        return true;
      } catch (error) {
        showError(error);
        return false;
      }
    },
    [
      checkTables,
      describe,
      loadReview,
      markUnsaved,
      save,
      showError,
      showLasting,
      showMarks,
      showReport,
    ],
  );

  /** Shows a newly opened project. */
  const enterProject = useCallback(
    async (next: Project | null) => {
      if (!next) return;
      scheduler.current?.cancel();
      openFileRef.current = null;
      knownRef.current = null;
      stoppedRef.current.clear();
      setRootFile(null);
      setShowsCheck(false);
      setFindings(null);
      setShownValues(null);
      setShowsSymbols(false);
      setSameNumber(null);
      setTableUpdate(null);
      updateReview([], null);
      diagnosticsRef.current = [];
      setOpenFile(null);
      setReport(null);
      setPdf(null);
      setNotice(null);
      setConflict(null);
      editor.current?.load('');
      markUnsaved(false);
      setProject(next);
      setShowsHistory(false);
      if (next.startFile) await open(next.startFile);
    },
    [markUnsaved, open, updateReview],
  );

  /** Opens another folder. The request returns null if the user cancels it. */
  const openProject = useCallback(
    async (request: () => Promise<Project | null>) => {
      try {
        // Saved first: once the other folder is open, this file cannot be saved anymore.
        await save();
        await enterProject(await request());
      } catch (error) {
        showError(error);
      }
    },
    [enterProject, save, showError],
  );
  const chooseFolder = useCallback(
    () => openProject(() => window.reda.chooseFolder()),
    [openProject],
  );
  const openRecent = useCallback(
    (id: string) => openProject(() => window.reda.openRecent(id)),
    [openProject],
  );
  const openSample = useCallback(() => openProject(() => window.reda.openSample()), [openProject]);

  /** Brings a project back from a second copy and shows it. Returns false if the user cancels. */
  const openCopy = useCallback(
    async (id: string): Promise<boolean> => {
      await save();
      const restored = await window.reda.openCopy(id);
      if (!restored) return false;
      await enterProject(restored.project);
      if (restored.notice) showLasting(restored.notice);
      return true;
    },
    [enterProject, save, showLasting],
  );

  /** Reacts to changes in the project folder, for example edits made by an AI assistant. */
  const handleChange = useCallback(
    async ({ files, changed }: ProjectChange) => {
      setProject((current) => current && { ...current, files });
      editor.current?.refreshImages(changed);
      // A save that is under way would look like someone else's change.
      await savingRef.current.catch(() => {});
      const file = openFileRef.current;
      const text =
        file !== null && changed.includes(file) ? await window.reda.changedText(file) : null;
      if (file !== openFileRef.current) return;

      if (file !== null && text !== null) {
        if (unsavedRef.current) {
          setConflict({ deleted: false });
          return;
        }
        editor.current?.update(text);
        await window.reda.acceptChange(file, text);
      }
      // Also for files that are not open.
      await loadReview();
      await checkTables();
      // Reda's own save of the open file needs no extra compile; anything else does.
      const texts = [
        ...(knownRef.current?.info.sources ?? []).map((source) => source.text),
        editor.current?.text ?? '',
      ];
      if (text !== null || changed.some((name) => name !== file && canChangePdf(texts, name))) {
        otherChangesRef.current += 1;
        scheduler.current?.compileNow();
      }
    },
    [checkTables, loadReview],
  );

  /**
   * Shows files that an older version has replaced. The editor would notice this by itself a
   * moment later, together with the changes of other programs.
   */
  const showRestored = useCallback(
    async (change: ProjectChange) => {
      await handleChange(change);
      const file = openFileRef.current;
      // Without an open file, for example after all of them were deleted, show the first one.
      if (file === null && change.files[0]) await open(change.files[0]);
    },
    [handleChange, open],
  );

  /** Opens the version history. It compares files on disk, so the last edits are saved first. */
  const openHistory = useCallback(async () => {
    try {
      await save();
      setShowsHistory(true);
    } catch (error) {
      showError(error);
    }
  }, [save, showError]);

  const closeHistory = useCallback(() => setShowsHistory(false), []);
  useEffect(() => {
    if (!showsHistory) return;
    // After the page has disappeared, because the editor cannot have the focus behind it.
    return () => editor.current?.focus();
  }, [showsHistory]);

  /** Ends a conflict with the version the user chose. */
  const resolveConflict = useCallback(
    async (keep: 'mine' | 'theirs') => {
      const file = openFileRef.current;
      if (!file || !editor.current) return;
      try {
        if (keep === 'mine') {
          savingRef.current = write(file, editor.current.text, true);
          await savingRef.current;
        } else {
          const text = await window.reda.changedText(file);
          if (text !== null) {
            editor.current.update(text);
            await window.reda.acceptChange(file, text);
            markUnsaved(false);
          }
          setConflict(null);
        }
        await loadReview();
        scheduler.current?.compileNow();
      } catch (error) {
        showError(error);
      }
    },
    [loadReview, markUnsaved, showError, write],
  );

  /** Creates a document from a template and shows it. Throws if that fails. */
  const createDocument = useCallback(
    async (document: NewDocument) => {
      await save();
      const created = await window.reda.createDocument(document);
      // The example text is there to be typed over, which is easiest in the visual view.
      modeRef.current = 'visual';
      setMode('visual');
      await enterProject(created);
    },
    [enterProject, save],
  );

  /** Puts the cursor on the page of a new document that has no text yet. */
  const startTyping = useCallback(() => editor.current?.startTyping(), []);

  /**
   * Waits until the PDF contains the newest text. Returns its main document, or null if there
   * is no PDF or if the text could not be saved, which has a message of its own.
   */
  const newestPdf = useCallback(async (): Promise<string | null> => {
    await scheduler.current?.finish();
    return unsavedRef.current ? null : pdfRootRef.current;
  }, []);

  /** Saves the PDF where the user wants it. */
  const savePdf = useCallback(
    async (chooseAgain: boolean) => {
      try {
        const rootFile = await newestPdf();
        if (!rootFile) return;
        const name = await window.reda.savePdf(rootFile, chooseAgain);
        if (name) showLasting(`Saved as ${name}.`);
      } catch (error) {
        showError(error);
      }
    },
    [newestPdf, showError, showLasting],
  );

  /** Opens the print window of the system. */
  const print = useCallback(async () => {
    try {
      if ((await newestPdf()) && pdfRef.current) await printPdf(pdfRef.current.data);
    } catch (error) {
      showError(error);
    }
  }, [newestPdf, showError]);

  /** Shows the saved PDF in the file manager. */
  const showSavedPdf = useCallback(() => {
    if (pdfRootRef.current) window.reda.showSavedPdf(pdfRootRef.current).catch(showError);
  }, [showError]);

  /** Switches between the code and the visual view. */
  const changeMode = useCallback((next: EditorMode) => {
    if (!canBeVisual(openFileRef.current)) return;
    modeRef.current = next;
    setMode(next);
    editor.current?.setMode(next);
  }, []);

  /** Shows the cursor's place in the PDF. */
  const showInPdf = useCallback(async () => {
    const file = openFileRef.current;
    const rootFile = pdfRootRef.current;
    if (!file || !rootFile || !editor.current) return;
    try {
      const area = await window.reda.pdfAreaOf(rootFile, file, editor.current.line);
      if (area) setPdfTarget(area);
      else setNotice('This file has no place in the PDF yet. Compile first.');
    } catch (error) {
      showError(error);
    }
  }, [showError]);

  /** Opens the source of a place in the PDF. */
  const showSource = useCallback(
    async ({ page, x, y, word }: PdfClick) => {
      const rootFile = pdfRootRef.current;
      if (!rootFile) return;
      try {
        const source = await window.reda.sourceAt(rootFile, page, x, y);
        if (!source || !filesRef.current.includes(source.file)) return;
        if (await open(source.file)) editor.current?.goToLine(source.line, word);
      } catch (error) {
        showError(error);
      }
    },
    [open, showError],
  );

  /** Runs a formatting button. */
  const format = useCallback((command: FormatCommand) => editor.current?.format(command), []);

  /** Adds, removes or shows a version of the document. */
  const changeVersion = useCallback(
    async (change: VersionChange) => {
      const root = knownRef.current?.info.rootFile;
      if (!editor.current || !root) return;
      try {
        if (openFileRef.current === root) {
          const edit = changeVersions(editor.current.text, change);
          if (edit) editor.current.apply(edit);
        } else {
          await save();
          await window.reda.changeVersion(root, change);
        }
        summarize();
        scheduler.current?.compileNow();
      } catch (error) {
        showError(error);
      }
    },
    [save, showError, summarize],
  );

  /** Puts the selection in only one version, or in all of them. */
  const setVersion = useCallback((version: string | null) => {
    if (!editor.current) return;
    if (editor.current.setVersion(version)) scheduler.current?.compileNow();
    else {
      setNotice(
        version === null
          ? 'The cursor is not in text that is in only one version.'
          : 'Select the text first. It cannot contain text that is in only one version already.',
      );
    }
  }, []);

  /** Saves a PDF of every version. */
  const saveVersions = useCallback(async () => {
    try {
      const rootFile = await newestPdf();
      if (!rootFile) return;
      setNotice('Making the PDF of every version...');
      // Alone, so that Stop has one meaning and an edit waits for its turn.
      const names = await scheduler.current?.runAlone(() =>
        window.reda.saveAllVersions(rootFile).finally(() => setActivity({ phase: 'idle' })),
      );
      if (names) showLasting(`Saved ${names.join(' and ')}.`);
      else setNotice(null);
    } catch (error) {
      showError(error);
    }
  }, [newestPdf, showError, showLasting]);

  /** Saves a PDF with the notes in its margin, for a reader. */
  const saveNotesPdf = useCallback(async () => {
    try {
      const rootFile = await newestPdf();
      if (!rootFile) return;
      const saved = await scheduler.current?.runAlone(() =>
        window.reda.saveNotesPdf(rootFile).finally(() => setActivity({ phase: 'idle' })),
      );
      if (!saved) return;
      showLasting(
        saved.isBesideText
          ? `Saved as ${saved.name}.`
          : `Saved as ${saved.name}. The notes are on its last page, because this document uses code that does not allow marks in the text.`,
      );
    } catch (error) {
      showError(error);
    }
  }, [newestPdf, showError, showLasting]);

  /** Adds a note on the selected words. */
  const addNote = useCallback(() => {
    if (!editor.current || editor.current.addNote(noteNameRef.current)) return;
    setNotice('Select the words that the note is about.');
  }, []);

  /** Changes the name on new notes. */
  const changeNoteName = useCallback(
    (typed: string) => {
      const name = cleanAuthor(typed);
      if (name === noteNameRef.current) return;
      noteNameRef.current = name;
      setNoteName(name);
      window.reda.saveSettings({ noteName: name }).catch(showError);
    },
    [showError],
  );

  /** Changes a setting of the open document and shows the effect in the PDF. */
  const changeDocumentSetting = useCallback((name: SettingName, value: string) => {
    const edit = editor.current && changeSetting(editor.current.text, name, value);
    if (!edit) return;
    editor.current?.apply(edit);
    scheduler.current?.compileNow();
  }, []);

  /** Opens or closes the panel with the settings. After closing, typing goes on in the text. */
  const toggleDocumentSettings = useCallback((isShown: boolean) => {
    setShownValues(null);
    setShowsSymbols(false);
    setShowsDocumentSettings(isShown);
    if (!isShown) editor.current?.focus();
  }, []);

  /** Saves pasted or dropped images in the project and shows them as figures. */
  const insertImages = useCallback(
    async (images: File[]) => {
      const file = openFileRef.current;
      if (!file) return;
      if (!canBeVisual(file)) {
        setNotice('Open a .tex file to insert an image.');
        return;
      }
      try {
        for (const image of images) {
          const data = new Uint8Array(await image.arrayBuffer());
          const isTall = await isTallFile(data);
          const saved = await window.reda.saveImage(file, image.name, data);
          // Another file may have been opened while a large image was being saved.
          if (openFileRef.current !== file || !editor.current?.insertFigure(saved, isTall)) {
            showLasting(`The image was saved as ${saved}, but there was no place to insert it.`);
            return;
          }
        }
      } catch (error) {
        showError(error);
      }
    },
    [showError, showLasting],
  );

  /** Reads a dropped or chosen data file and asks what to make of it. */
  const showData = useCallback(
    async (file: File) => {
      try {
        const text = decodeData(new Uint8Array(await file.arrayBuffer()));
        const data = readData(text);
        if (data) setDataFile({ file, text, data });
        else setNotice(`${file.name} does not look like a table with at least two columns.`);
      } catch (error) {
        showError(error);
      }
    },
    [showError],
  );

  /** Inserts the table or plot. The window shows the message if this throws. */
  const insertData = useCallback(
    async (choice: DataChoice) => {
      const file = openFileRef.current;
      if (!file || !dataFile) return;
      const { data, text } = dataFile;
      const path = await window.reda.addData(file, dataFile.file);
      const isInserted =
        openFileRef.current === file &&
        (choice.kind === 'table'
          ? editor.current?.insertDataTable(data.cells, linkComment(path, text))
          : editor.current?.insertPlot(data, { ...choice.options, path }));
      if (!isInserted) {
        throw new Error(
          `The file is in the project as ${path}, but there was no place to insert it.`,
        );
      }
      scheduler.current?.compileNow();
    },
    [dataFile],
  );

  /** Closes the window for data. */
  const closeData = useCallback(() => {
    setDataFile(null);
    editor.current?.focus();
  }, []);

  /** Updates the table with a newer data file, or leaves it until the file changes again. */
  const decideTable = useCallback(
    async (isUpdated: boolean) => {
      try {
        const file = openFileRef.current;
        if (!file || !tableUpdate || !editor.current) return;
        const dataText = await window.reda.readData(file, tableUpdate.path);
        const { text } = editor.current;
        const linked = linkedTables(text).find(
          ({ path, version }) =>
            path === tableUpdate.path && dataText !== null && version !== dataVersion(dataText),
        );
        if (linked && dataText !== null && openFileRef.current === file) {
          const data = readData(dataText);
          const update = isUpdated && data && updateTable(text, linked, data, dataText);
          editor.current.apply(update ? update.edit : keepTable(linked, dataText));
          scheduler.current?.compileNow();
        }
        await checkTables();
      } catch (error) {
        showError(error);
      }
    },
    [checkTables, showError, tableUpdate],
  );

  /** Saves images in the project and shows them in a figure that is there already. */
  const showInFigure = useCallback(
    async (images: File[], show: ShowImages) => {
      const file = openFileRef.current;
      if (!file) return;
      try {
        const saved = [];
        for (const image of images) {
          const data = new Uint8Array(await image.arrayBuffer());
          const isTall = await isTallFile(data);
          saved.push({ path: await window.reda.saveImage(file, image.name, data), isTall });
        }
        if (!show(saved)) {
          const paths = saved.map(({ path }) => path).join(', ');
          showLasting(`The image was saved as ${paths}, but the figure is not there anymore.`);
        }
      } catch (error) {
        showError(error);
      }
    },
    [showError, showLasting],
  );

  /** Adds files with program code to the project and shows them in the text. */
  const insertCode = useCallback(
    async (code: File[]) => {
      const file = openFileRef.current;
      if (!file) return;
      const messages: string[] = [];
      try {
        for (const one of code) {
          const added = await window.reda.addCode(file, one);
          const missingIn = editor.current?.listingsMissingIn;
          if (openFileRef.current !== file || !editor.current?.insertListing(added)) {
            messages.push(
              `The file is in the project as ${added.path}, but there was no place to insert it.`,
            );
            break;
          }
          messages.push(...describeAddedCode(one.name, added));
          if (missingIn && one === code[0]) {
            messages.push(
              `Program code needs a package. Add \\usepackage{listings} in ${missingIn}, on its own line below \\documentclass.`,
            );
          }
        }
        scheduler.current?.compileNow();
      } catch (error) {
        showError(error);
      }
      if (messages.length > 0) showLasting(messages.join(' '));
    },
    [showError, showLasting],
  );

  /** Adds a file with program code to the project and shows it in place of another one. */
  const replaceCode = useCallback(
    async (code: File, show: (added: AddedCode) => boolean) => {
      const file = openFileRef.current;
      if (!file) return;
      try {
        const added = await window.reda.addCode(file, code);
        const messages = show(added)
          ? describeAddedCode(code.name, added)
          : [`The file is in the project as ${added.path}, but its place in the text is gone.`];
        if (messages.length > 0) showLasting(messages.join(' '));
      } catch (error) {
        showError(error);
      }
    },
    [showError, showLasting],
  );

  /** Looks up a pasted DOI and replaces it with a citation. */
  const cite = useCallback(
    async (doi: string, replace: ReplaceDoi) => {
      const file = openFileRef.current;
      if (!file) return;
      showLasting(`Looking up ${doi}...`);
      try {
        // The document on disk says which list of references it uses.
        await save();
        const { key, list, bibliography, missingIn } = await window.reda.addCitation(file, doi);
        const isMain = missingIn === file;
        if (openFileRef.current !== file || !replace(key, isMain ? bibliography : null)) {
          showLasting(`The source is in ${list} now. To cite it, write \\cite{${key}}.`);
        } else if (bibliography && !isMain) {
          const code = bibliographyCode(bibliography).replace('\n', ' and ');
          showLasting(`To show the references in the PDF, add ${code} at the end of ${missingIn}.`);
        } else showLasting(null);
      } catch (error) {
        showLasting(null);
        if (!(error instanceof ConflictError)) showLasting(messageOf(error));
      }
    },
    [save, showLasting],
  );

  /** Opens the list of targets or sources. */
  const openPicker = useCallback((kind: 'reference' | 'citation', replaced: Range | null) => {
    if (!editor.current) return;
    const { targets, openFile: file, bibliography } = editor.current.facts;
    setPicker({
      replaced,
      contents:
        kind === 'reference'
          ? { kind, targets: referenceTargets(targets, file) }
          : { kind, sources: bibliography, canAdd: replaced === null },
    });
  }, []);
  const closePicker = useCallback(() => {
    setPicker(null);
    editor.current?.focus();
  }, []);
  /** Inserts what the user chose there. */
  const pick = useCallback((picked: Picked, replaced: Range | null) => {
    if (picked.kind === 'target') editor.current?.insertReference(picked.target, replaced);
    else if (picked.kind === 'source') editor.current?.insertSource(picked.key, replaced);
    else editor.current?.insertDoi(picked.doi);
  }, []);

  /** Shows a heading, figure, table or equation, which can be in another file. */
  const goToTarget = useCallback(
    async (target: PlacedTarget) => {
      if (await open(target.file)) editor.current?.showTarget(target);
    },
    [open],
  );

  /** Opens the panel with the values; see EditorEvents.onValues. */
  const showValues = useCallback((shown: ValueDraft | string | null) => {
    setShowsDocumentSettings(false);
    setShowsSymbols(false);
    const command = typeof shown === 'string' ? shown : null;
    setShownValues({ command, draft: typeof shown === 'string' ? null : shown });
  }, []);
  const closeValues = useCallback(() => {
    setShownValues(null);
    editor.current?.focus();
  }, []);

  /** Opens the panel with the symbols, in the place of the other panels. */
  const openSymbols = useCallback(() => {
    setShowsDocumentSettings(false);
    setShownValues(null);
    setShowsSymbols(true);
  }, []);
  const closeSymbols = useCallback(() => {
    setShowsSymbols(false);
    editor.current?.focus();
  }, []);

  /** Changes the file with the values. Returns false if that failed. */
  const changeValue = useCallback(
    async (change: ValueChange, edit?: () => void): Promise<boolean> => {
      const file = openFileRef.current;
      if (!file) return false;
      try {
        // The main process reads the document from the disk.
        await save();
        const { mustInclude } = await window.reda.changeValue(file, change);
        if (openFileRef.current !== file || !editor.current) return false;
        edit?.();
        const include = mustInclude && includeValues(editor.current.text);
        if (include) editor.current.apply(include);
        await save();
        await describe(file, true);
        scheduler.current?.compileNow();
        return true;
      } catch (error) {
        showError(error);
        return false;
      }
    },
    [describe, save, showError],
  );

  /** Shows the next place with the same number, from a position in the first file on. */
  const showNextSame = useCallback(
    async (job: Omit<SameNumber, 'range'>, from: number) => {
      for (const [index, file] of job.files.entries()) {
        const isOpen = file === openFileRef.current;
        const known = knownRef.current?.info.sources.find((source) => source.file === file)?.text;
        const text = isOpen ? editor.current?.text : known;
        if (!text || findQuantity(text, job.quantity).length === 0) continue;
        if (!(await open(file)) || !editor.current) break;
        const start = index === 0 ? from : 0;
        const range = findQuantity(editor.current.text, job.quantity).find(
          (place) => place.from >= start,
        );
        if (!range) continue;
        editor.current.select(range);
        setSameNumber({ ...job, files: job.files.slice(index), range });
        return;
      }
      setSameNumber(null);
      editor.current?.focus();
    },
    [open],
  );

  /** Adds a value. With a draft, the selected number becomes this value. */
  const addValue = useCallback(
    async (value: ReportValue, draft: ValueDraft | null) => {
      const file = openFileRef.current;
      const code =
        editor.current && draft && editor.current.text.slice(draft.range.from, draft.range.to);
      const isAdded = await changeValue({ kind: 'set', value }, () => {
        if (!draft || !editor.current) return;
        const { from, to } = draft.range;
        // The user can have typed since the panel was opened.
        if (editor.current.text.slice(from, to) !== code) return;
        editor.current.apply({ changes: [{ from, to, insert: valueCode(value) }] });
      });
      if (!isAdded || !file) return;
      setShownValues({ draft: null, command: null });
      if (!draft) return;
      const sources = knownRef.current?.info.sources.map((source) => source.file) ?? [];
      const others = sources.filter(
        (name) => name !== file && name.split('/').at(-1) !== VALUES_FILE,
      );
      const quantity = { number: draft.number, unit: draft.unit };
      await showNextSame({ value, quantity, files: [file, ...others] }, 0);
    },
    [changeValue, showNextSame],
  );

  /** Uses the value at the selected place, or leaves the number there, and goes on. */
  const decideSame = useCallback(
    async (isReplaced: boolean) => {
      if (!sameNumber || !editor.current) return;
      const { range, value, quantity } = sameNumber;
      const isThere = findQuantity(editor.current.text, quantity).some(
        ({ from, to }) => from === range.from && to === range.to,
      );
      const code = valueCode(value);
      const isChanged = isReplaced && isThere;
      if (isChanged) {
        editor.current.apply({ changes: [{ ...range, insert: code }] });
        scheduler.current?.onEdit();
      }
      await showNextSame(sameNumber, isChanged ? range.from + code.length : range.to);
    },
    [sameNumber, showNextSame],
  );

  /** Shows a change by an assistant, which can be in another file. */
  const showChange = useCallback(
    async (place: ReviewPlace) => {
      reviewPlaceRef.current = place;
      if (!(await open(place.file))) return;
      updateReview(reviewRef.current, place);
      if (place.id !== null) editor.current?.showChange(place.id);
    },
    [open, updateReview],
  );

  /** Closes files that are about to disappear, so that the editor does not save them again. */
  const leaveFiles = useCallback(
    async (files: string[]) => {
      if (!openFileRef.current || !files.includes(openFileRef.current)) return;
      const main = knownRef.current?.info.rootFile;
      const others = filesRef.current.filter((file) => canBeVisual(file) && !files.includes(file));
      const other = others.find((file) => file === main) ?? others[0];
      if (other && (await open(other))) return;
      scheduler.current?.cancel();
      openFileRef.current = null;
      setOpenFile(null);
      setReport(null);
      setPdf(null);
      editor.current?.load('');
      markUnsaved(false);
    },
    [markUnsaved, open],
  );

  /**
   * Runs a request that changes, adds or removes files on the disk, and shows the result.
   *
   * The open file is saved first, and a running compile is stopped, because it would read some
   * files before the change and others after it.
   */
  const changeFiles = useCallback(
    async <T extends FileAction | ProjectChange>(
      request: () => Promise<T>,
      show?: (result: T) => Promise<void>,
    ): Promise<T> => {
      await save();
      scheduler.current?.cancel();
      try {
        const result = await request();
        await show?.(result);
        await handleChange('change' in result ? result.change : result);
        return result;
      } catch (error) {
        scheduler.current?.compileNow();
        throw error;
      }
    },
    [handleChange, save],
  );

  /** Goes on with a file that has another name now. The undo history and the cursor stay. */
  const followRename = useCallback(
    async (from: string, to: string) => {
      setSameNumber(null);
      // If the next compile fails, this stays the last good PDF of the document.
      setPdf((shown) => (shown?.rootFile === from ? { ...shown, rootFile: to } : shown));
      if (openFileRef.current !== from) return;
      const text = await window.reda.readFile(to);
      openFileRef.current = to;
      setOpenFile(to);
      editor.current?.update(text);
      await describe(to, true);
    },
    [describe],
  );

  /** Opens a file and selects a place in it. */
  const openAt = useCallback(
    async (file: string, placeIn: (text: string) => Range | null) => {
      if (!(await open(file)) || !editor.current) return;
      const place = placeIn(editor.current.text);
      if (place) editor.current.showPlace(place);
    },
    [open],
  );

  /** Opens a file and does something in it. */
  const withEditor = useCallback(
    async (file: string, action: (editor: LatexEditor) => void) => {
      if ((await open(file)) && editor.current) action(editor.current);
    },
    [open],
  );

  /** The file in the editor with its text of now, which may not be saved yet. */
  const readEditor = useCallback(() => {
    const file = openFileRef.current;
    if (!file || !editor.current) return null;
    const { text, selection } = editor.current;
    return { file, text, selected: text.slice(selection.from, selection.to) };
  }, []);

  /** Keeps or undoes the change on screen, and shows the next one. */
  const decide = useCallback(
    (isKept: boolean) => {
      const place = reviewPlaceRef.current;
      if (!place) return;
      const run = async () => {
        const before = placesOf(reviewRef.current);
        const isPlace = ({ file, id }: ReviewPlace) => file === place.file && id === place.id;
        const index = before.findIndex(isPlace);
        if (place.id !== null) {
          editor.current?.decide([place.id], isKept);
          await saveReview();
          if (!isKept) scheduler.current?.compileNow();
        } else {
          if (!isKept) await leaveFiles([place.file]);
          await saveDecision(() =>
            isKept ? window.reda.keepReview([place.file]) : window.reda.undoReview([place.file]),
          );
        }
        if (place.id === null) await loadReview();
        const left = placesOf(reviewRef.current);
        const next = left[Math.min(Math.max(index, 0), left.length - 1)];
        if (next) await showChange(next);
        else {
          updateReview([], null);
          editor.current?.setReview([], false, null);
          editor.current?.focus();
        }
      };
      run().catch(showError);
    },
    [leaveFiles, loadReview, saveDecision, saveReview, showChange, showError, updateReview],
  );

  /** Keeps or undoes all changes in all files. */
  const decideAll = useCallback(
    async (isKept: boolean) => {
      try {
        await save();
        const files = reviewRef.current;
        if (isKept) await saveDecision(() => window.reda.keepReview());
        else {
          await leaveFiles(files.filter(({ isNew }) => isNew).map(({ file }) => file));
          const open = files.find(({ file }) => file === openFileRef.current);
          if (open) {
            // In the editor, so that Ctrl+Z works.
            editor.current?.decide(
              open.changes.map(({ id }) => id),
              false,
            );
            await save();
          }
          await saveDecision(() =>
            window.reda.undoReview(files.filter((file) => file !== open).map(({ file }) => file)),
          );
        }
        reviewPlaceRef.current = null;
        await loadReview();
        scheduler.current?.compileNow();
      } catch (error) {
        showError(error);
      }
    },
    [leaveFiles, loadReview, save, saveDecision, showError],
  );

  /** Changes and remembers whether the user decides about changes by an assistant. */
  const changeReviewAiEdits = useCallback(
    (isOn: boolean) => {
      setReviewAiEdits(isOn);
      window.reda.saveSettings({ reviewAiEdits: isOn }).then(loadReview).catch(showError);
    },
    [loadReview, showError],
  );

  /** Creates the editor in an element of the page. Returns a function that removes it. */
  const attachEditor = useCallback(
    (parent: HTMLElement) => {
      const created = new LatexEditor(parent, {
        onEdit: () => {
          if (!openFileRef.current) return;
          markUnsaved(true);
          scheduler.current?.onEdit();
        },
        onText: summarizeSoon,
        onSelection: summarizeSoon,
        onPick: openPicker,
        onGoToTarget: (target) => void goToTarget(target),
        onNote: addNote,
        onSymbols: openSymbols,
        onNotesRemoved: (count) =>
          showLasting(
            count === 1
              ? 'A note was deleted with its text. Ctrl+Z brings both back.'
              : `${count} notes were deleted with their text. Ctrl+Z brings them back.`,
          ),
        onNoPlace: () => setNotice('This file has no text to insert something in yet.'),
        onSettings: () => toggleDocumentSettings(true),
        onValues: showValues,
        onDecide: decide,
        onReview: () => void saveReview().catch(showError),
        onSave: () => scheduler.current?.compileOnRequest(),
        onShowInPdf: () => void showInPdf(),
        onSwitchMode: () => changeMode(modeRef.current === 'code' ? 'visual' : 'code'),
        isDocument: () => canBeVisual(openFileRef.current),
        // The next compile would hide a normal message before anybody has read it.
        onPasteReport: showLasting,
        onDoi: (doi, replace) => void cite(doi, replace),
        onImages: (images) => void insertImages(images),
        onData: (file) => void showData(file),
        onCode: (files) => void insertCode(files),
        onListingFile: (code, show) => void replaceCode(code, show),
        onShowCode: (path) => {
          const file = openFileRef.current;
          if (file) void window.reda.showCode(file, path).catch(showError);
        },
        readCode: async (path, first, last) => {
          const file = openFileRef.current;
          return file ? window.reda.readCode(file, path, first, last) : { status: 'missing' };
        },
        onFigureImages: (images, show) => void showInFigure(images, show),
        onMessage: showLasting,
        readImage: async (path) => {
          const file = openFileRef.current;
          return file ? window.reda.readImage(file, path) : { status: 'missing' };
        },
        onContext: setContext,
      });
      editor.current = created;
      return () => {
        created.destroy();
        editor.current = null;
      };
    },
    [
      addNote,
      changeMode,
      cite,
      decide,
      goToTarget,
      insertCode,
      insertImages,
      markUnsaved,
      openPicker,
      openSymbols,
      replaceCode,
      saveReview,
      showData,
      showError,
      showInFigure,
      showInPdf,
      showLasting,
      showValues,
      summarizeSoon,
      toggleDocumentSettings,
    ],
  );

  /** Opens the file of a problem and puts the cursor on its line. */
  const goTo = useCallback(
    async (diagnostic: Diagnostic) => {
      if (!project?.files.includes(diagnostic.file)) return;
      if ((await open(diagnostic.file)) && diagnostic.line !== null) {
        editor.current?.goToLine(diagnostic.line);
      }
    },
    [open, project],
  );

  /** Applies the one-click fix of a problem and compiles again. */
  const applyFix = useCallback(
    async (diagnostic: Diagnostic) => {
      if (!diagnostic.fix || !(await open(diagnostic.file))) return;
      if (editor.current?.applyFix(diagnostic.fix)) scheduler.current?.compileNow();
      else setNotice('This text has already changed, so there is nothing to replace.');
    },
    [open],
  );

  /** Copies a question about a problem, ready to paste into any AI assistant. */
  const copyForAi = useCallback(async (diagnostic: Diagnostic) => {
    const isOpen = diagnostic.file === openFileRef.current;
    const source = isOpen
      ? (editor.current?.text ?? null)
      : await window.reda.readFile(diagnostic.file).catch(() => null);
    await navigator.clipboard.writeText(formatForAi(diagnostic, diagnostic.file, source));
  }, []);

  /** Changes and remembers the countdown before a compile. */
  const changeCompileDelay = useCallback((delayMs: number) => {
    setCompileDelayMs(delayMs);
    scheduler.current?.setDelay(delayMs);
    window.reda
      .saveSettings({ compileDelayMs: delayMs })
      .catch((error: unknown) => setNotice(messageOf(error)));
  }, []);

  /** Changes and remembers how long a compile may take. It applies from the next one. */
  const changeCompileLimit = useCallback((limitMs: number) => {
    setCompileLimitMs(limitMs);
    scheduler.current?.setLimit(limitMs);
    window.reda
      .saveSettings({ compileLimitMs: limitMs })
      .catch((error: unknown) => setNotice(messageOf(error)));
  }, []);

  /** Changes and remembers the colours. */
  const changeTheme = useCallback((next: Theme) => {
    setTheme(next);
    window.reda
      .saveSettings({ theme: next })
      .catch((error: unknown) => setNotice(messageOf(error)));
  }, []);

  /** Changes and remembers whether Reda looks for new versions. */
  const changeAutomaticUpdates = useCallback((automatic: boolean) => {
    setAutomaticUpdates(automatic);
    window.reda
      .saveSettings({ automaticUpdates: automatic })
      .catch((error: unknown) => setNotice(messageOf(error)));
  }, []);

  // Every document has its own ignored findings.
  useEffect(() => {
    let isCurrent = true;
    const load =
      rootFile === null ? Promise.resolve(NO_CHOICES) : window.reda.documentChoices(rootFile);
    load.then((loaded) => {
      if (isCurrent) setChoices(loaded);
    }, showError);
    return () => {
      isCurrent = false;
    };
  }, [rootFile, showError]);
  const ignoreFindings = useCallback(
    (ignored: string[]) => {
      setChoices({ ignored });
      if (rootFile !== null)
        window.reda.saveDocumentChoices(rootFile, { ignored }).catch(showError);
    },
    [rootFile, showError],
  );

  /** Starts the check with the newest text. After that, it runs again with every compile. */
  const startCheck = useCallback(async () => {
    setFindings(null);
    setShowsCheck(true);
    await scheduler.current?.finish();
    setCheckCount((count) => count + 1);
  }, []);
  const closeCheck = useCallback(() => {
    setShowsCheck(false);
    setFindings(null);
  }, []);
  useEffect(() => {
    // Zero until the first check has the newest text.
    if (!showsCheck || checkCount === 0 || !report || !knownRef.current) return;
    const known = knownRef.current.info;
    if (known.rootFile !== report.rootFile) return;
    // The PDF does not have the text of the other versions.
    const info = { ...known, sources: activeSources(known.sources, known.rootFile) };
    let isCurrent = true;
    const run = async () => {
      const printed = report.pdf ? await printedImages(report.pdf) : [];
      const images = await findBlurry(info, printed, async (file, name) => {
        const image = await window.reda.readImage(file, name);
        return image.status === 'found' ? imageSize(image.bytes) : null;
      });
      const { diagnostics } = report;
      const found = checkDocument({ info, diagnostics, images });
      if (isCurrent) setFindings(found);
    };
    run().catch(showError);
    return () => {
      isCurrent = false;
    };
  }, [checkCount, report, showError, showsCheck]);

  // The actions above need these, but must not be created again for every change.
  useEffect(() => {
    pdfRef.current = pdf;
    pdfRootRef.current = pdf?.rootFile ?? null;
    filesRef.current = project?.files ?? [];
  }, [pdf, project]);

  // Connect to the main process while the window is open.
  useEffect(() => {
    const stopProgress = window.reda.onCompileProgress((progress) => {
      setActivity(progress);
      if (progress.phase === 'downloading') scheduler.current?.onDownload();
    });
    const stopChange = window.reda.onProjectChange((change) => {
      handleChange(change).catch(showError);
    });
    const stopOpen = window.reda.onOpenRequest(
      () => void openProject(() => window.reda.openRequested()),
    );
    const stopClose = window.reda.onBeforeClose(save);
    // The editor handles Ctrl+S itself; this is for when the PDF or an equation has the focus.
    const onKeyDown = (event: KeyboardEvent) => {
      const isShortcut = (event.ctrlKey || event.metaKey) && !event.altKey;
      if (!isShortcut || event.defaultPrevented) return;
      const key = (event.shiftKey ? 'shift+' : '') + event.key.toLowerCase();
      if (!['s', 'o', 'p', 'shift+s'].includes(key)) return;
      event.preventDefault();
      if (key === 's') scheduler.current?.compileOnRequest();
      else if (key === 'shift+s') void savePdf(false);
      else if (key === 'p') void print();
      else if (!event.repeat) void chooseFolder();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      stopProgress();
      stopChange();
      stopOpen();
      stopClose();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [chooseFolder, handleChange, openProject, print, save, savePdf, showError]);

  // At the start: load the settings and continue where the user stopped.
  useEffect(() => {
    let active = true;
    void (async () => {
      const settings = await window.reda.getSettings();
      if (!active) return;
      setCompileDelayMs(settings.compileDelayMs);
      setTheme(settings.theme);
      setAutomaticUpdates(settings.automaticUpdates);
      setReviewAiEdits(settings.reviewAiEdits);
      noteNameRef.current = settings.noteName;
      setNoteName(settings.noteName);
      setCompileLimitMs(settings.compileLimitMs);
      scheduler.current?.setDelay(settings.compileDelayMs);
      scheduler.current?.setLimit(settings.compileLimitMs);
      const last = await window.reda.reopenLastFolder();
      if (active) await enterProject(last);
    })()
      .catch((error: unknown) => setNotice(messageOf(error)))
      .finally(() => {
        if (active) setIsStarting(false);
      });
    return () => {
      active = false;
    };
  }, [enterProject]);

  /** All files of the document with their text of now, in the order in which it names them. */
  const allSources = useCallback((): DocumentInfo['sources'] => {
    const open = { file: openFileRef.current ?? '', text: editor.current?.text ?? '' };
    const sources = knownRef.current?.info.sources ?? [];
    return sources.some(({ file }) => file === open.file)
      ? sources.map((source) => (source.file === open.file ? open : source))
      : [open, ...sources];
  }, []);

  return {
    project,
    openFile,
    unsaved,
    activity,
    report,
    pdf,
    notice,
    conflict,
    mode: canBeVisual(openFile) ? mode : ('code' as const),
    canBeVisual: canBeVisual(openFile),
    context,
    pdfTarget,
    changeMode,
    format,
    insert: useCallback((kind: InsertKind) => editor.current?.insert(kind), []),
    find: useCallback(() => editor.current?.find(), []),
    toggleQuantityOffer: useCallback(() => {
      const isOff = !isOfferOff();
      setOfferOff(isOff);
      setNotice(
        isOff
          ? 'Reda does not offer to write numbers with units anymore.'
          : 'After typing a number with a unit, such as 5 Nm, a button offers to write it properly.',
      );
    }, []),
    picker,
    pick,
    closePicker,
    summary,
    goToTarget,
    showsCheck,
    findings,
    ignored: choices.ignored,
    ignoreFindings,
    startCheck,
    closeCheck,
    dataFile,
    insertData,
    closeData,
    tableUpdate,
    decideTable,
    review,
    reviewPlace,
    showChange,
    decide,
    decideAll,
    reviewAiEdits,
    changeReviewAiEdits,
    shownValues,
    closeValues,
    addValue,
    changeValue: useCallback(
      (value: ReportValue) => void changeValue({ kind: 'set', value }),
      [changeValue],
    ),
    removeValue: useCallback(
      (command: string) => void changeValue({ kind: 'remove', command }),
      [changeValue],
    ),
    insertValue: useCallback(
      (value: ReportValue) => editor.current?.insertCode(valueCode(value)),
      [],
    ),
    allTexts: useCallback(() => allSources().map(({ text }) => text), [allSources]),
    allSources,
    withEditor,
    rootFile,
    showsSymbols,
    closeSymbols,
    addNote,
    noteName,
    changeNoteName,
    saveNotesPdf,
    // It belongs to the file where it was found.
    sameNumber: sameNumber?.files[0] === openFile ? sameNumber : null,
    decideSame,
    stopSame: useCallback(() => setSameNumber(null), []),
    documentText,
    showsDocumentSettings,
    toggleDocumentSettings,
    changeDocumentSetting,
    otherTexts,
    changeVersion,
    setVersion,
    saveVersions,
    showSettingsCode: useCallback(() => editor.current?.showSettingsCode(), []),
    showInPdf,
    showSource,
    compileDelayMs,
    compileLimitMs,
    theme,
    automaticUpdates,
    isStarting,
    open,
    save,
    changeFiles,
    followRename,
    leaveFiles,
    openAt,
    readEditor,
    showLasting,
    focusEditor: useCallback(() => editor.current?.focus(), []),
    showsHistory,
    openHistory,
    closeHistory,
    showRestored,
    chooseFolder,
    openRecent,
    openSample,
    openCopy,
    createDocument,
    startTyping,
    savePdf,
    print,
    showSavedPdf,
    attachEditor,
    goTo,
    applyFix,
    copyForAi,
    changeCompileDelay,
    changeCompileLimit,
    changeTheme,
    changeAutomaticUpdates,
    resolveConflict,
    showError,
    compileNow: useCallback(() => scheduler.current?.compileOnRequest(), []),
    stopCompile,
    dismissNotice: useCallback(() => showLasting(null), [showLasting]),
  };
}

/** The workspace as the components see it. */
export type Workspace = ReturnType<typeof useWorkspace>;
