/**
 * Reads a LaTeX log and lists the problems in it.
 *
 * Adapted from the LaTeX log parser of LaTeX Workshop:
 *   https://github.com/James-Yu/LaTeX-Workshop/blob/cbfa880c50e80b5b97d946bdb2670f2706a66a2a/src/parse/parser/latexlog.ts
 *   Copyright (c) 2016 James Yu, MIT License (full text in THIRD_PARTY_NOTICES.md).
 *
 * The message patterns and the idea of following the parentheses to know which file LaTeX
 * is in come from there. Changed for Reda: no VS Code code, support for Tectonic's
 * logs, joined wrapped lines, and the text around an error is kept for the explanation
 * rules. docs/FINDINGS.md explains why each change was needed.
 */

import type { Severity } from './diagnostic.ts';

/** One problem found in the log, before it gets a plain-English explanation. */
export interface LogEntry {
  severity: Severity;
  /** The file as the log names it, e.g. "chapters/beams"; null for the main document. */
  file: string | null;
  /** True when `file` was already closed when LaTeX noticed the problem. */
  fileWasClosed: boolean;
  line: number | null;
  /** The message without decoration, e.g. "Undefined control sequence". */
  message: string;
  /** The original log text. */
  raw: string;
  /** The line LaTeX was reading, up to the point where it stopped. */
  before: string;
  /** The rest of that line. */
  after: string;
  /** For an error inside a macro: the macro's text up to the problem. */
  macroBefore: string;
}

/** Length at which TeX breaks a log line in two, even in the middle of a word. */
const WRAP_LENGTH = 79;

/** Beginnings of lines that are always a new message, never the rest of a wrapped line. */
const NEW_MESSAGE =
  /^(?:!|l\.\d+ |Overfull |Underfull |LaTeX .*Warning|(?:Package|Class|Module) |Runaway )/;

const ERROR = /^! (.+)$/;
const WARNING = /^((?:(?:Class|Package|Module) \S+)|LaTeX(?: \S+)?|LaTeX3) Warning:\s+(.*)$/;
const BAD_BOX =
  /^((?:Overfull|Underfull) \\[vh]box \([^)]*\))(?: in (?:paragraph|alignment) at lines (\d+)--\d+| detected at line (\d+)| has occurred while \\output is active)/;
const MISSING_CHARACTER = /^Missing character: (There is no .+ in font .+?)!?$/;
const ERROR_LINE = /^l\.(\d+) ?(.*)$/;
/** Text after the error that belongs to the end of the log, not to the error. */
const END_OF_ERROR = /^(?:! |No pages of output|Output written on|Here is how much)/;
/** LaTeX's final summaries, which only repeat warnings that were already listed. */
const SUMMARY =
  /^(?:There were (?:undefined|multiply-defined)|Label\(s\) may have changed|Citation\(s\) may have changed)/;

/**
 * Lists the errors, warnings and bad boxes in a LaTeX log, in the order they appear.
 *
 * @param log The complete text of the log file.
 * @param isFile Tells whether a name from the log is a real file. Logs also contain
 *   ordinary text in parentheses, and Tectonic writes file names without ".tex", so the
 *   name alone does not show whether it is a file.
 */
export function parseLatexLog(log: string, isFile: (name: string) => boolean): LogEntry[] {
  const lines = joinWrappedLines(log.split(/\r?\n/));
  const entries: LogEntry[] = [];
  const files = new FileTracker(isFile);

  let index = 0;
  while (index < lines.length) {
    const line = lines[index]!;
    const found =
      readError(lines, index, files) ??
      readWarning(lines, index, files) ??
      readBadBox(lines, index, files) ??
      readMissingCharacter(lines, index, files);
    if (found) {
      if (found.entry) entries.push(found.entry);
      index = found.next;
    } else {
      files.follow(line);
      index += 1;
    }
  }
  return removeRepeats(entries);
}

/** A recognised message, and the index of the first line after it. */
interface Found {
  entry: LogEntry | null;
  next: number;
}

/** Fills in the fields that most messages leave empty. */
function createEntry(
  fields: Pick<LogEntry, 'severity' | 'file' | 'message' | 'raw' | 'line'> & Partial<LogEntry>,
): LogEntry {
  return { fileWasClosed: false, before: '', after: '', macroBefore: '', ...fields };
}

/** Reads an error: the "!" line and the lines that show where it happened. */
function readError(lines: string[], start: number, files: FileTracker): Found | null {
  const match = ERROR.exec(lines[start]!);
  if (!match) return null;

  // A package breaks a long message itself and starts the next lines with its own name.
  let message = match[1]!;
  let continued = start + 1;
  for (; /^\([\w-]+\) {2,}\S/.test(lines[continued] ?? ''); continued++) {
    message += ` ${lines[continued]!.replace(/^\(\S+\)\s+/, '')}`;
  }
  // Tectonic sometimes doubles the "!" and the final full stop.
  message = message
    .replace(/^! /, '')
    .replace(/^LaTeX Error: /, '')
    .replace(/\s*\.+$/, '');

  // The position is on a later line that starts with "l." and the line number. LaTeX
  // prints the source line in two halves: the second half starts where it stopped.
  let end = start + 1;
  let line: number | null = null;
  let before = '';
  let after = '';
  while (end < lines.length && !END_OF_ERROR.test(lines[end]!)) {
    const position = ERROR_LINE.exec(lines[end]!);
    end += 1;
    if (position) {
      line = Number(position[1]);
      before = position[2]!;
      if (end < lines.length && !END_OF_ERROR.test(lines[end]!)) {
        after = lines[end]!.trim();
        end += 1;
      }
      break;
    }
  }

  // Inside a macro the first line shows the macro, e.g. "\force ->\textbff ".
  const firstDetail = lines[start + 1] ?? '';
  const macroBefore =
    end > start + 2 && /^(?:\\\S+ .*->|<argument>)/.test(firstDetail) ? firstDetail : '';

  // "Runaway argument?" and the text after it are printed above the error they belong to.
  const hasRunaway = lines[start - 2]?.startsWith('Runaway ') ?? false;
  const rawStart = hasRunaway ? start - 2 : start;

  // This error appears after LaTeX has already closed the file with the mistake.
  const fileWasClosed = message.startsWith('File ended while scanning');
  return {
    entry: createEntry({
      severity: 'error',
      file: fileWasClosed ? files.lastClosed : files.current,
      fileWasClosed,
      line,
      message,
      raw: lines.slice(rawStart, end).join('\n').trimEnd(),
      before,
      after,
      macroBefore,
    }),
    next: end,
  };
}

/** Reads a warning, which can continue on the following lines up to an empty line. */
function readWarning(lines: string[], start: number, files: FileTracker): Found | null {
  const match = WARNING.exec(lines[start]!);
  if (!match) return null;

  let end = start + 1;
  while (end < lines.length && lines[end]!.trim() !== '' && !NEW_MESSAGE.test(lines[end]!)) {
    end += 1;
  }
  // Packages start continuation lines with their own name, e.g. "(hyperref)".
  const continuation = lines.slice(start + 1, end).map((text) => text.replace(/^\(\S+\)\s*/, ''));
  const text = [match[2]!, ...continuation].join(' ').replace(/\s+/g, ' ').trim();
  if (SUMMARY.test(text)) return { entry: null, next: end };

  const line = / on (?:input )?line (\d+)\.?/.exec(text);
  return {
    entry: createEntry({
      severity: 'warning',
      file: files.current,
      line: line ? Number(line[1]) : null,
      message: text.replace(line?.[0] ?? '', '').replace(/\.$/, ''),
      raw: lines.slice(start, end).join('\n').trimEnd(),
    }),
    next: end,
  };
}

/** Reads an overfull or underfull box and skips the text that LaTeX quotes after it. */
function readBadBox(lines: string[], start: number, files: FileTracker): Found | null {
  const match = BAD_BOX.exec(lines[start]!);
  if (!match) return null;

  let end = start + 1;
  const line = match[2] ?? match[3];
  if (line) {
    // The quoted text can contain parentheses that have nothing to do with files.
    while (end < lines.length && lines[end]!.trim() !== '' && !NEW_MESSAGE.test(lines[end]!)) {
      end += 1;
    }
  }
  return {
    entry: createEntry({
      severity: 'badbox',
      file: files.current,
      line: line ? Number(line) : null,
      message: match[1]!,
      raw: lines.slice(start, end).join('\n').trimEnd(),
    }),
    next: end,
  };
}

/** Reads the note about a character that the font lacks, so it is missing in the PDF. */
function readMissingCharacter(lines: string[], start: number, files: FileTracker): Found | null {
  const match = MISSING_CHARACTER.exec(lines[start]!);
  if (!match) return null;
  return {
    entry: createEntry({
      severity: 'warning',
      file: files.current,
      line: null,
      message: `Missing character: ${match[1]!}`,
      raw: lines[start]!,
    }),
    next: start + 1,
  };
}

/**
 * Follows which file LaTeX is reading.
 *
 * The log prints "(name" when a file is opened and ")" when it is closed.
 */
class FileTracker {
  readonly #isFile: (name: string) => boolean;
  /** Names that are open now; null for parentheses that are only text. */
  readonly #open: (string | null)[] = [];
  /** The user's file that was closed last. */
  lastClosed: string | null = null;

  constructor(isFile: (name: string) => boolean) {
    this.#isFile = isFile;
  }

  /** The innermost open file, or null when only the main document can be meant. */
  get current(): string | null {
    return this.#open.findLast((name) => name !== null) ?? null;
  }

  /** Updates the list of open files from one line of the log. */
  follow(line: string): void {
    for (const match of line.matchAll(/\)|\("?([^()[\]{}"]*)/g)) {
      if (match[0] !== ')') {
        const name = match[1]!.trim();
        // Files from LaTeX packages are not in the user's folder, but an ending such as
        // ".sty" identifies them.
        // The list of references has the name of the document, which can contain spaces.
        const known = name !== '' && (this.#isFile(name) || /^\S+\.[a-z]{3}$|.\.bbl$/.test(name));
        this.#open.push(known ? name : null);
        continue;
      }
      const closed = this.#open.pop();
      if (closed && this.#isFile(closed)) this.lastClosed = closed;
    }
  }
}

/**
 * Puts lines back together that TeX cut after 79 characters.
 *
 * Without this, long file names and labels would be broken in two.
 */
export function joinWrappedLines(lines: string[]): string[] {
  const joined: string[] = [];
  let previousWasFull = false;
  for (const line of lines) {
    if (previousWasFull && !NEW_MESSAGE.test(line)) {
      joined[joined.length - 1] += line;
    } else {
      joined.push(line);
    }
    previousWasFull = [...line].length === WRAP_LENGTH;
  }
  return joined;
}

/** Removes exact repeats, for example the same unknown reference twice on one line. */
function removeRepeats(entries: LogEntry[]): LogEntry[] {
  const seen = new Set<string>();
  return entries.filter((entry) => {
    const key = [entry.severity, entry.file, entry.line, entry.message].join('\n');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
