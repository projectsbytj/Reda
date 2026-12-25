/**
 * The one standard shape for every problem the compiler reports.
 *
 * The error panel, the marks in the editor, the PDF highlights and the MCP server
 * all read this record, so they can never disagree about what went wrong.
 * Specified in docs/plan/LaTeX App Error Panel and Auto-Compile.md.
 */

/** How serious a problem is. A "badbox" is text that does not fit its line or page. */
export type Severity = 'error' | 'warning' | 'badbox';

/** A one-click replacement offered by an explanation rule. */
export interface QuickFix {
  /** Button text, e.g. "Replace with \begin". */
  label: string;
  /** Line to edit, counted from 1. */
  line: number;
  /** Text to replace on that line. */
  find: string;
  /** Replacement text. */
  replace: string;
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
