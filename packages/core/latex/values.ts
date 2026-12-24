/**
 * Values of a report: numbers with a name, which the text uses by that name.
 *
 * They are ordinary commands in the file values.tex next to the document, for example
 * \newcommand{\maxDeflection}{\qty{4.27}{\milli\metre}}. So a script can write them too, and
 * the document compiles everywhere.
 */

import { COMMANDS } from '../explain/vocabulary.ts';
import { findCommands, preambleOf } from './commands.ts';
import type { Macro } from './formula.ts';
import { scanLatex, type LatexNode, type Range } from './scanLatex.ts';
import { readUnit, unitCommands } from './units.ts';
import { maskCode } from './visibleText.ts';
import { escapeText, type TextEdit } from './visualEdits.ts';

/** Name of the file with the values. */
export const VALUES_FILE = 'values.tex';

/** A number, or any other text, with its unit. */
export interface Quantity {
  /** As people write it, for example "4.27". */
  number: string;
  /** For example "mm" or "m/s²"; empty without one. */
  unit: string;
}

export interface ReportValue extends Quantity {
  /** For example "max deflection". */
  name: string;
  /** The command without its backslash, for example "maxDeflection". */
  command: string;
}

/** A change of the file with the values. */
export type ValueChange = { kind: 'set'; value: ReportValue } | { kind: 'remove'; command: string };

const FILE_START = `% The values of this report. Reda changes them in its Values panel, and a script can write
% them too. The text uses them by name, for example \\maxDeflection{}.
\\usepackage{siunitx}
`;

const NUMBER = /^[+\-−]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][+\-−]?\d+)?/;
const DIGITS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

/** Reads a number with its unit, from text or from LaTeX code. Null if it is something else. */
export function parseQuantity(code: string): Quantity | null {
  const written =
    /^\\(?:qty|SI|num)\s*(?:\[[^\]]*\]\s*)?\{([^{}]*)\}(?:\s*\{((?:[^{}]|\{[^{}]*\})*)\})?$/.exec(
      code.trim(),
    );
  if (written) return { number: written[1]!.trim(), unit: readUnit(written[2] ?? '') };
  const plain = code
    .trim()
    .replace(/^\$([^$]*)\$$/, '$1')
    .replace(/\\(?:mathrm|text|textrm|unit|si)\s*\{([^{}]*)\}/g, '$1')
    .replace(/\s*\\(?:times|cdot)\s*10\s*\^\s*\{?([+-]?\d+)\}?/g, 'e$1')
    .replace(/\s*[×·]\s*10\^([+-]?\d+)/g, 'e$1')
    .replace(/\^\{([^{}]*)\}/g, '^$1')
    .replace(/\\[,;: ]|~|\u00a0|\u2009|\u202f/g, ' ')
    .replaceAll('\\%', '%')
    .trim();
  const number = NUMBER.exec(plain)?.[0];
  if (!number) return null;
  const unit = plain.slice(number.length).trim();
  if (unit !== '' && unitCommands(unit) === null) return null;
  return { number, unit };
}

/** Turns a name into a command. LaTeX only allows letters: "load case 2" is loadCaseTwo. */
export function valueCommand(name: string): string {
  return name
    .replaceAll('ß', 'ss')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\d/g, (digit) => ` ${DIGITS[Number(digit)]!} `)
    .split(/[^a-zA-Z]+/)
    .filter(Boolean)
    .map((word, index) => {
      const lower = word.toLowerCase();
      return index === 0 ? lower : lower[0]!.toUpperCase() + lower.slice(1);
    })
    .join('');
}

/** The name in a command that a script has written: maxDeflection is "max deflection". */
const nameOf = (command: string) => command.replace(/(?<=[a-z])(?=[A-Z])/g, ' ').toLowerCase();

/**
 * Says why a name cannot be used, or returns null if it can.
 *
 * @param texts All files of the document.
 */
export function nameProblem(name: string, texts: readonly string[]): string | null {
  const command = valueCommand(name);
  if (command === '') return 'Give the value a name with letters.';
  const pattern = new RegExp(`\\\\${command}(?![a-zA-Z])`);
  if (texts.some((text) => pattern.test(text))) return 'This name is in use already.';
  // LaTeX has far more one-word commands than any list, such as \angle.
  if (COMMANDS.includes(command) || !/[A-Z]/.test(command)) {
    return 'Use at least two words. LaTeX has its own commands with one word.';
  }
  return null;
}

/** Writes the LaTeX code of a value. */
function writeQuantity({ number, unit }: Quantity): string {
  const isNumber = NUMBER.exec(number)?.[0] === number;
  if (!isNumber)
    return escapeText(unit ? `${number}\u00a0${unit}` : number).replaceAll('\u00a0', '~');
  const digits = number.replaceAll(',', '').replaceAll('−', '-');
  if (unit === '') return `\\num{${digits}}`;
  // Without this, "m/s" becomes "m s⁻¹".
  const mode = unit.includes('/') ? '[per-mode=symbol]' : '';
  const code =
    unitCommands(unit) ??
    unit
      .replace(/[\\{}%#$&~]/g, '')
      .trim()
      .replace(/\s+/g, '.');
  return `\\qty${mode}{${digits}}{${code}}`;
}

/** A definition of a value in the file. */
interface Definition extends Range {
  value: ReportValue;
  /** The code between the last two braces. */
  body: Range;
}

function findDefinitions(text: string): Definition[] {
  return findCommands(text, /^(?:re|provide)?newcommand\*?$/).flatMap((found) => {
    const [name, body] = found.args;
    const command = name && /^\s*\\([a-zA-Z]+)\s*$/.exec(text.slice(name.from, name.to))?.[1];
    // One with an argument is a command of its own and not a value.
    if (!command || !body || found.optional || found.args.length !== 2) return [];
    const code = text.slice(body.from, body.to).trim();
    const quantity = parseQuantity(code) ?? readText(code);
    if (!quantity) return [];
    const comment = /^[ \t]*%[ \t]*(\S.*)/.exec(text.slice(found.to, found.to + 200))?.[1]?.trim();
    const isName = comment !== undefined && valueCommand(comment) === command;
    const value = { ...quantity, command, name: isName ? comment : nameOf(command) };
    return [{ from: found.from, to: found.to, body, value }];
  });
}

/** Reads a value that is text, such as "S235"; null if it contains commands. */
function readText(code: string): Quantity | null {
  const text = code.replaceAll('~', '\u00a0').replace(/\\([%&_#$])/g, '$1');
  return /[\\{}]/.test(text) ? null : { number: text.replaceAll('\u00a0', ' '), unit: '' };
}

/** Lists the values in the text of the file. If a name is there twice, the last one counts. */
export function readValues(text: string): ReportValue[] {
  const values = new Map(findDefinitions(text).map(({ value }) => [value.command, value]));
  return [...values.values()];
}

/** Changes one value and leaves everything else in the file as it is. */
export function changeValues(text: string, change: ValueChange): string {
  const command = change.kind === 'set' ? change.value.command : change.command;
  const old = findDefinitions(text).findLast(({ value }) => value.command === command);
  if (change.kind === 'remove') {
    if (!old) return text;
    const start = text.lastIndexOf('\n', old.from - 1) + 1;
    const end = text.indexOf('\n', old.to);
    return text.slice(0, start) + (end === -1 ? '' : text.slice(end + 1));
  }
  const code = writeQuantity(change.value);
  if (old) return text.slice(0, old.body.from) + code + text.slice(old.body.to);
  const { name } = change.value;
  const comment = name === nameOf(command) ? '' : ` % ${name.replace(/\s+/g, ' ')}`;
  const start = text.trim() === '' ? FILE_START : text.endsWith('\n') ? text : `${text}\n`;
  return `${start}\\newcommand{\\${command}}{${code}}${comment}\n`;
}

/** True if a file has only definitions, so that it can be read before the text starts. */
export function hasOnlyValues(text: string): boolean {
  let rest = '';
  let at = 0;
  const commands = findCommands(
    text,
    /^(?:(?:re|provide)?newcommand|usepackage|sisetup|def|providecommand)\*?$/,
  );
  for (const { from, to } of commands) {
    if (from < at) continue;
    rest += text.slice(at, from);
    at = to;
  }
  return (rest + text.slice(at)).replace(/%.*$/gm, '').trim() === '';
}

/** True if a document reads the file with the values. */
export const usesValues = (texts: readonly string[]) =>
  texts.some((text) =>
    findCommands(text, /^(?:input|include)$/).some(
      ({ args }) =>
        args[0] && /^(?:\.\/)?values(?:\.tex)?$/.test(text.slice(args[0].from, args[0].to).trim()),
    ),
  );

/** Adds the line that reads the values; null if the text has no \begin{document}. */
export function includeValues(text: string): TextEdit | null {
  const at = preambleOf(text)?.to;
  if (at === undefined) return null;
  return { changes: [{ from: at, to: at, insert: '\\input{values}\n' }] };
}

/** How the text uses a value. The braces keep the space after it. */
export const valueCode = ({ command }: Pick<ReportValue, 'command'>) => `\\${command}{}`;

/** Finds the value that a part of the text uses. */
export function readValueUse(
  text: string,
  node: LatexNode,
  values: readonly ReportValue[],
): ReportValue | undefined {
  if (node.kind !== 'chip') return undefined;
  const command = /^\\([a-zA-Z]+)\s*(?:\{\})?$/.exec(text.slice(node.from, node.to))?.[1];
  return values.find((value) => value.command === command);
}

/** Counts how often a text uses each value. */
export function countUses(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { name } of findCommands(text, /^[a-zA-Z]+$/)) {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return counts;
}

/** How the PDF shows a value: "2.1 × 10⁵ m/s²". */
export function showQuantity({ number, unit }: Quantity): string {
  const shown = number
    .replace('-', '−')
    .replace(/[eE]([+\-−]?)(\d+)$/, (_all, sign: string, power: string) => {
      const digits = [...power].map((digit) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(digit)]!).join('');
      return ` × 10${sign && sign !== '+' ? '⁻' : ''}${digits}`;
    });
  return unit === '' ? shown : `${shown}${unit === '°' ? '' : '\u00a0'}${unit}`;
}

/** Makes the values known to the drawing of equations, which has no siunitx. */
export function valueMacros(values: readonly ReportValue[]): Record<string, Macro> {
  return Object.fromEntries(
    values.map(({ command, number, unit }) => {
      const digits = number.replace(/[eE]([+-]?\d+)$/, '\\times 10^{$1}').replaceAll(',', '{,}');
      const isNumber = NUMBER.exec(number)?.[0] === number;
      const powers = unit
        .replaceAll('²', '^2')
        .replaceAll('³', '^3')
        .replaceAll('%', '\\%')
        .replaceAll(' ', '\\,');
      const code = isNumber ? digits : `\\text{${escapeText(number)}}`;
      return [command, { def: `{${code}${unit && `\\,\\mathrm{${powers}}`}}`, args: 0 }];
    }),
  );
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Finds the other places where a text has the same number with the same unit. */
export function findQuantity(
  text: string,
  { number, unit }: Quantity,
  nodes: readonly LatexNode[] = scanLatex(text),
): Range[] {
  if (number.trim() === '') return [];
  const visible = maskCode(text, nodes);
  // A space between them can be code, which is hidden here, and so can a percent sign.
  const gap = unit === '' ? '' : '[\\s\\0\\u00a0]{0,3}';
  const hidden = unit === '%' ? '' : escape(unit);
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}.,])${escape(number)}${gap}${hidden}(?![\\p{L}\\p{N}²³^]|[.,]\\d)`,
    'gu',
  );
  return [...visible.matchAll(pattern)].flatMap(({ 0: found, index }) => {
    const range = { from: index, to: index + found.length };
    const read = parseQuantity(text.slice(range.from, range.to));
    if (read?.number !== number || normal(read.unit) !== normal(unit)) {
      return unit === '' && !NUMBER.test(number) ? [range] : [];
    }
    // "4.27" alone is not the same as "4.27 mm".
    const next = /^(?:~|\\,|\s)?((?:\\%|[\p{L}°%/²³^])+)/u.exec(
      text.slice(range.to, range.to + 20),
    )?.[1];
    if (unit === '' && next && unitCommands(next.replace('\\%', '%')) !== null) return [];
    return [range];
  });
}

const normal = (unit: string) => unitCommands(unit) ?? unit;

/** The selection, or the whole siunitx command around it. */
export function quantityRange(text: string, range: Range): Range {
  const around = findCommands(text, /^(?:qty|SI|num)$/).find(
    ({ from, to }) => from <= range.from && range.to <= to,
  );
  if (around) return { from: around.from, to: around.to };
  let { from, to } = range;
  while (from < to && /\s/.test(text[from]!)) from++;
  while (to > from && /\s/.test(text[to - 1]!)) to--;
  // A formula that is only this number, as in $4.27$.
  if (text[from - 1] === '$' && text[to] === '$' && text[from - 2] !== '$')
    return { from: from - 1, to: to + 1 };
  return { from, to };
}

/** A part of the text that can become a value. */
export interface ValueDraft extends Quantity {
  /** Where it is in the text. */
  range: Range;
}

/**
 * Reads the selected text as a value.
 *
 * @param isWanted True if the user asks for it, so that a selection without a number is fine too.
 * @returns Null if it is not text, for example the width of an image.
 */
export function readDraft(
  text: string,
  nodes: readonly LatexNode[],
  selection: Range,
  isWanted: boolean,
): ValueDraft | null {
  const range = quantityRange(text, selection);
  const code = text.slice(range.from, range.to);
  if (code === '' || code.length > 60 || code.includes('\n')) return null;
  const isInMath = nodes.some(
    ({ kind, from, to }) => kind === 'math' && from <= range.from && range.to <= to,
  );
  const isCommand = /^\\(?:qty|SI|num)(?![a-zA-Z])/.test(code);
  // Its end can be hidden code, such as the backslash of \%.
  if (!isInMath && !isCommand && maskCode(text, nodes)[range.from] === '\0') return null;
  const quantity = parseQuantity(code);
  if (quantity) return { ...quantity, range };
  const plain = isWanted && !isInMath ? readText(code) : null;
  return plain && { ...plain, range };
}
