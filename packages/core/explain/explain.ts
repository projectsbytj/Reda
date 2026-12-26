/**
 * Turns problems from the log into Diagnostic records with plain-English explanations.
 *
 * The explanations themselves are in rules.ts; this file only applies them.
 */

import type { Diagnostic, QuickFix } from '../diagnostics/diagnostic.ts';
import type { LogEntry } from '../diagnostics/latexLog.ts';
import { activeSources } from '../latex/versions.ts';
import { closestWord } from './closestWord.ts';
import type { SourceFile } from './fixes.ts';
import type { ListedCode } from './listedCode.ts';
import { LOCATORS } from './locators.ts';
import { explainMissingCharacters } from './missingCharacters.ts';
import { PLACES } from './places.ts';
import { RULES, type ExplanationRule } from './rules.ts';
import { COMMANDS, ENVIRONMENTS, PACKAGE_COMMANDS, PACKAGE_ENVIRONMENTS } from './vocabulary.ts';

/** What is known about the document apart from the log. */
export interface ExplainContext {
  /** Full path of the main document. */
  rootFile: string;
  /** Turns a file name from the log into a full path; null if it is not the user's file. */
  resolveFile: (name: string) => string | null;
  /** Returns the text of a file, or null if it cannot be read. */
  readSource: (file: string) => string | null;
  /** The files that the user wrote: the main document first, then all it includes. */
  sources: readonly SourceFile[];
  /** The files with program code that these print. */
  listedCode?: readonly ListedCode[];
  /** Package files that could not be downloaded because the computer is offline. */
  notDownloaded?: readonly string[];
}

/**
 * Requests to start a program that Reda starts by itself (BibTeX), or cannot start at all
 * (makeindex). They are printed every time, even when everything is fine.
 */
const REQUESTS =
  /^(?:Using fall-back BibTeX\(8\) backend|Please \(re\)run (?:BibTeX|Biber) on the file|Remember to run \S+ again after calling)/;

/** Explains every problem from the log and leaves out the misleading ones. */
export function explainLog(entries: readonly LogEntry[], context: ExplainContext): Diagnostic[] {
  const wanted = withoutConsequences(entries).filter(
    ({ severity, message }) => severity !== 'warning' || !REQUESTS.test(message),
  );
  // Without the text of other versions of the document, which is not in this PDF.
  const printed = activeSources(context.sources, context.rootFile);
  const missing = explainMissingCharacters(wanted, printed, context.listedCode);
  return [...missing.diagnostics, ...missing.others.map((entry) => explainEntry(entry, context))];
}

/**
 * Removes warnings that only exist because of an error.
 *
 * Tectonic stops at an error, before LaTeX could look up references. Every reference is
 * then "undefined", and listing those would hide the one real problem.
 */
function withoutConsequences(entries: readonly LogEntry[]): readonly LogEntry[] {
  if (!entries.some((entry) => entry.severity === 'error')) return entries;
  return entries.filter(
    (entry) =>
      entry.severity !== 'warning' ||
      !/^(?:Reference|Citation) .* undefined|^File .* not found|^Empty bibliography|^shell escape (?:is )?disabled/i.test(
        entry.message,
      ),
  );
}

/** Explains one problem with the first rule that fits. */
function explainEntry(entry: LogEntry, context: ExplainContext): Diagnostic {
  // A name that is not in the user's folder is a file of a LaTeX package. It stays as it
  // is, so the interface can tell that it cannot be opened.
  const file = entry.file ? (context.resolveFile(entry.file) ?? entry.file) : context.rootFile;
  const lines = context.readSource(file)?.split(/\r?\n/) ?? null;
  // After the file was closed, the reported line belongs to the file that included it.
  const reported = entry.fileWasClosed ? null : entry.line;

  for (const rule of RULES) {
    const values = matchRule(rule, entry, context.notDownloaded ?? []);
    if (!values) continue;

    const { sources } = context;
    const place = rule.place && PLACES[rule.place]({ sources, file, line: reported, values });
    if (place === null) continue;
    const located =
      rule.locate && lines ? LOCATORS[rule.locate]({ lines, reported, values }) : null;
    const line = place?.line ?? located ?? reported;
    values['line'] = line === null ? '?' : String(line);
    const fix =
      place?.fix ?? (rule.fix && line !== null && createFix(rule.fix, values, line, lines));
    return {
      file: place?.file ?? file,
      line,
      severity: entry.severity,
      raw: entry.raw,
      title: fill(rule.title, values),
      explanation: fill(rule.explanation, values),
      ...(fix && { fix }),
    };
  }

  // No rule fits: show LaTeX's own words. The missing explanation tells the interface to
  // offer "Copy for AI".
  return { file, line: reported, severity: entry.severity, raw: entry.raw, title: entry.message };
}

/** Returns the values for the texts if the rule fits, otherwise null. */
function matchRule(
  rule: ExplanationRule,
  entry: LogEntry,
  notDownloaded: readonly string[],
): Record<string, string> | null {
  if (rule.file && !rule.file.test(entry.file ?? '')) return null;
  const matches = [
    rule.message.exec(entry.message),
    // For an error inside a macro, the macro's own text shows the problem.
    rule.before ? rule.before.exec(entry.macroBefore || entry.before) : undefined,
    rule.after ? rule.after.exec(entry.after) : undefined,
  ];
  if (matches.includes(null)) return null;

  const values: Record<string, string> = {};
  for (const match of matches) {
    for (const [name, value] of Object.entries(match?.groups ?? {})) {
      if (value !== undefined) values[name] = value;
    }
  }

  if (rule.lookup) lookUp(rule.lookup, values);
  if (rule.requires === 'not-downloaded') {
    return notDownloaded.includes(values['file'] ?? '') ? values : null;
  }
  return rule.requires && !values[rule.requires] ? null : values;
}

/** Adds the needed package or the closest known word to the values. */
function lookUp(kind: 'command' | 'environment', values: Record<string, string>): void {
  const word = values[kind];
  if (!word) return;
  const inPackages = kind === 'command' ? PACKAGE_COMMANDS : PACKAGE_ENVIRONMENTS;
  const builtIn = kind === 'command' ? COMMANDS : ENVIRONMENTS;

  // Object.hasOwn, because a plain lookup would also "find" words such as "constructor".
  if (Object.hasOwn(inPackages, word)) {
    values['package'] = inPackages[word]!;
    return;
  }
  const suggestion = closestWord(word, [...builtIn, ...Object.keys(inPackages)]);
  if (suggestion) values['suggestion'] = suggestion;
}

/** Creates the one-click fix, but only if the text to replace really is on the line. */
function createFix(
  template: NonNullable<ExplanationRule['fix']>,
  values: Record<string, string>,
  line: number,
  lines: string[] | null,
): QuickFix | undefined {
  const find = fill(template.find, values);
  if (!lines?.[line - 1]?.includes(find)) return undefined;
  return {
    label: fill(template.label, values),
    line,
    find,
    replace: fill(template.replace, values),
  };
}

/** Replaces every <<name>> in a text. */
function fill(text: string, values: Record<string, string>): string {
  return text.replace(/<<(\w+)>>/g, (_, name: string) => values[name] ?? '');
}
