/**
 * The one standard shape for every problem the compiler reports.
 *
 * The error panel, the marks in the editor, the PDF highlights and the MCP server
 * all read this record, so they can never disagree about what went wrong.
 * Specified in docs/plan/LaTeX App Error Panel and Auto-Compile.md.
 */

/** How serious a problem is. A "badbox" is text that does not fit its line or page. */
export type Severity = 'error' | 'warning' | 'badbox';

/** One replacement in the file of a problem. */
export interface FixEdit {
  /** Line where the text to replace starts, counted from 1. */
  line: number;
  /** Text to replace. It may span several lines, separated by "\n". */
  find: string;
  /** Replacement text. */
  replace: string;
}

/**
 * A one-click fix. Most fixes are one replacement; others also change more places of the
 * same file. All of them together are one step for Ctrl+Z.
 */
export interface QuickFix extends FixEdit {
  /** Button text, e.g. "Replace with \begin". */
  label: string;
  /** Other places to change at the same time. If one is gone, nothing is changed. */
  more?: FixEdit[];
}

/** One problem reported by the compiler. */
export interface Diagnostic {
  /** Which .tex file it is in (matters once a document is split with \input). */
  file: string;
  /** Line counted from 1, or null when LaTeX does not give a line. */
  line: number | null;
  severity: Severity;
  /** Set for problems that another part of Reda treats in its own way. */
  kind?: 'missing-character';
  /** The original log text, kept for "Show raw log". */
  raw: string;
  /** Plain-English one-line summary. */
  title: string;
  /** What went wrong and how to fix it. */
  explanation?: string;
  /** Optional one-click fix. */
  fix?: QuickFix;
}
