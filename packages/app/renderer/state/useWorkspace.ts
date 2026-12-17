/**
 * Everything the interface knows and does: the open project and file, saving, compiling
 * and the problems found. The components only show this and pass on clicks.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AutoCompiler,
  DEFAULT_COMPILE_DELAY_MS,
  formatForClaude,
  type CompileProgress,
  type Diagnostic,
} from '@reda/core/browser';
import type { CompileReport, Project } from '../../shared/api.ts';
import { LatexEditor } from '../editor/latexEditor.ts';

/** What is happening right now, for the status bar. */
export type Activity = { phase: 'idle' } | CompileProgress;

/** The PDF on screen. */
export interface ShownPdf {
  /** The document it belongs to. */
  rootFile: string;
  data: Uint8Array;
}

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
  const [compileDelayMs, setCompileDelayMs] = useState(DEFAULT_COMPILE_DELAY_MS);

  const editor = useRef<LatexEditor | null>(null);
  const openFileRef = useRef<string | null>(null);
  const unsavedRef = useRef(false);
  const diagnosticsRef = useRef<Diagnostic[]>([]);

  const markUnsaved = useCallback((value: boolean) => {
    unsavedRef.current = value;
    setUnsaved(value);
  }, []);

  /** Saves the open file if it has unsaved edits. */
  const save = useCallback(async () => {
    const file = openFileRef.current;
    if (!file || !editor.current || !unsavedRef.current) return;
    // Before waiting, so that a keystroke during the saving counts as a new edit.
    markUnsaved(false);
    try {
      await window.reda.saveFile(file, editor.current.text);
    } catch (error) {
      markUnsaved(true);
      throw error;
    }
  }, [markUnsaved]);

  /** Marks the problems of the open file in the editor. */
  const showMarks = useCallback(() => {
    editor.current?.showDiagnostics(
      diagnosticsRef.current.filter(({ file }) => file === openFileRef.current),
    );
  }, []);

  /** Compiles the open document and shows the result. */
  const compile = useCallback(async () => {
    const file = openFileRef.current;
    if (!file) return;
    setActivity({ phase: 'compiling' });
    try {
      const result = await window.reda.compile(file);
      // Another project or document may have been opened in the meantime. Its own compile
      // follows, so this result is of no use anymore.
      if (openFileRef.current !== file) return;
      setNotice(null);
      setReport(result);
      diagnosticsRef.current = result.diagnostics;
      showMarks();
      setPdf((shown) => {
        // After a failed compile the PDF on screen already is the last good one.
        if (!result.success && shown?.rootFile === result.rootFile) return shown;
        return result.pdf && { rootFile: result.rootFile, data: result.pdf };
      });
    } catch (error) {
      // The result on screen would belong to another document.
      if (openFileRef.current === file) {
        setReport(null);
        setPdf(null);
        diagnosticsRef.current = [];
        showMarks();
      }
      throw error;
    } finally {
      setActivity({ phase: 'idle' });
    }
  }, [showMarks]);

  const scheduler = useRef<AutoCompiler | null>(null);
  scheduler.current ??= new AutoCompiler({
    save,
    compile,
    onError: (error) => setNotice(messageOf(error)),
  });

  /** Opens a file in the editor and compiles its document. */
  const open = useCallback(
    async (file: string): Promise<boolean> => {
      if (file === openFileRef.current) return true;
      try {
        await save();
        const text = await window.reda.readFile(file);
        openFileRef.current = file;
        setOpenFile(file);
        editor.current?.load(text);
        markUnsaved(false);
        setNotice(null);
        showMarks();
        scheduler.current?.compileNow();
        return true;
      } catch (error) {
        setNotice(messageOf(error));
        return false;
      }
    },
    [markUnsaved, save, showMarks],
  );

  /** Shows a newly opened project. */
  const enterProject = useCallback(
    async (next: Project | null) => {
      if (!next) return;
      scheduler.current?.cancel();
      openFileRef.current = null;
      diagnosticsRef.current = [];
      setOpenFile(null);
      setReport(null);
      setPdf(null);
      setNotice(null);
      editor.current?.load('');
      markUnsaved(false);
      setProject(next);
      if (next.startFile) await open(next.startFile);
    },
    [markUnsaved, open],
  );

  /** Lets the user choose a folder. */
  const chooseFolder = useCallback(async () => {
    try {
      // Saved first: once the other folder is open, this file cannot be saved anymore.
      await save();
      await enterProject(await window.reda.chooseFolder());
    } catch (error) {
      setNotice(messageOf(error));
    }
  }, [enterProject, save]);

  /** Creates the editor in an element of the page. Returns a function that removes it. */
  const attachEditor = useCallback(
    (parent: HTMLElement) => {
      const created = new LatexEditor(parent, {
        onEdit: () => {
          if (!openFileRef.current) return;
          markUnsaved(true);
          scheduler.current?.onEdit();
        },
        onSave: () => scheduler.current?.compileNow(),
      });
      editor.current = created;
      return () => {
        created.destroy();
        editor.current = null;
      };
    },
    [markUnsaved],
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

  /** Copies a question about a problem, ready to paste into Claude. */
  const copyForClaude = useCallback(async (diagnostic: Diagnostic) => {
    const isOpen = diagnostic.file === openFileRef.current;
    const source = isOpen
      ? (editor.current?.text ?? null)
      : await window.reda.readFile(diagnostic.file).catch(() => null);
    await navigator.clipboard.writeText(formatForClaude(diagnostic, diagnostic.file, source));
  }, []);

  /** Changes and remembers the countdown before a compile. */
  const changeCompileDelay = useCallback((delayMs: number) => {
    setCompileDelayMs(delayMs);
    scheduler.current?.setDelay(delayMs);
    window.reda
      .saveSettings({ compileDelayMs: delayMs })
      .catch((error: unknown) => setNotice(messageOf(error)));
  }, []);

  // Connect to the main process while the window is open.
  useEffect(() => {
    const stopProgress = window.reda.onCompileProgress((progress) => setActivity(progress));
    const stopClose = window.reda.onBeforeClose(save);
    return () => {
      stopProgress();
      stopClose();
    };
  }, [save]);

  // At the start: load the settings and continue where the user stopped.
  useEffect(() => {
    let active = true;
    void (async () => {
      const settings = await window.reda.getSettings();
      if (!active) return;
      setCompileDelayMs(settings.compileDelayMs);
      scheduler.current?.setDelay(settings.compileDelayMs);
      const last = await window.reda.reopenLastFolder();
      if (active) await enterProject(last);
    })().catch((error: unknown) => setNotice(messageOf(error)));
    return () => {
      active = false;
    };
  }, [enterProject]);

  return {
    project,
    openFile,
    unsaved,
    activity,
    report,
    pdf,
    notice,
    compileDelayMs,
    open,
    chooseFolder,
    attachEditor,
    goTo,
    applyFix,
    copyForClaude,
    changeCompileDelay,
    compileNow: useCallback(() => scheduler.current?.compileNow(), []),
    dismissNotice: useCallback(() => setNotice(null), []),
  };
}

/** The workspace as the components see it. */
export type Workspace = ReturnType<typeof useWorkspace>;
