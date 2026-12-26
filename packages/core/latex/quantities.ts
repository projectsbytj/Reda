/**
 * Numbers with units in the text, such as \qty{5}{\newton\metre}: how the PDF prints them, and
 * how to change them.
 *
 * It follows the package siunitx. A command that is not understood completely gives null, and
 * then the visual view shows it as a box of code, because it may never show something else than
 * the PDF.
 */

import { groupEnd, preambleOf } from './commands.ts';
import { loadPackage } from './insertFloat.ts';
import { scanLatex, type LatexNode, type Range } from './scanLatex.ts';
import {
  parseUnit,
  raised,
  readUnitParts,
  writeUnit,
  type OwnUnits,
  type TypedUnit,
  type UnitPart,
} from './units.ts';
import {
  applyOptions,
  THIN,
  DEFAULT_UNIT_SETTINGS,
  type PrintStyle,
  type UnitSettings,
} from './unitSettings.ts';
import { isCode, type TextChange, type TextEdit } from './visualEdits.ts';

/** What a command prints. */
export type QuantityKind = 'quantity' | 'number' | 'unit' | 'angle' | 'range' | 'list';

/** The commands: what they print, and whether they have a unit. */
const COMMANDS: Record<string, { kind: QuantityKind; numbers: 0 | 1 | 2; hasUnit: boolean }> = {
  qty: { kind: 'quantity', numbers: 1, hasUnit: true },
  SI: { kind: 'quantity', numbers: 1, hasUnit: true },
  num: { kind: 'number', numbers: 1, hasUnit: false },
  unit: { kind: 'unit', numbers: 0, hasUnit: true },
  si: { kind: 'unit', numbers: 0, hasUnit: true },
  ang: { kind: 'angle', numbers: 1, hasUnit: false },
  qtyrange: { kind: 'range', numbers: 2, hasUnit: true },
  SIrange: { kind: 'range', numbers: 2, hasUnit: true },
  numrange: { kind: 'range', numbers: 2, hasUnit: false },
  qtylist: { kind: 'list', numbers: 1, hasUnit: true },
  SIlist: { kind: 'list', numbers: 1, hasUnit: true },
  numlist: { kind: 'list', numbers: 1, hasUnit: false },
};
const START = new RegExp(`^\\\\(${Object.keys(COMMANDS).join('|')})(?=[[{])`);

/** A quantity in the text that Reda understands. */
export interface WrittenQuantity extends Range {
  kind: QuantityKind;
  /** The name of the command, for example "qty". */
  command: string;
  /** The options in [...], without the brackets, or null. */
  options: Range | null;
  /** The places of its numbers, without the braces: two for a range. */
  numbers: Range[];
  /** The place of its unit, without the braces. */
  unit: Range | null;
  /** What the PDF shows, for example "5 N m". */
  shown: string;
  /** Whether it is bold in bold text. */
  followsWeight: boolean;
}

/** A number as siunitx reads it. */
interface ReadNumber {
  sign: '' | '+' | '−';
  integer: string;
  /** The digits after the decimal marker, or null without one. */
  decimals: string | null;
  /** The digits of "(3)", at the end of the number. */
  uncertainty: string;
  /** Null without a power of ten. */
  exponent: number | null;
  /** False for "e3", which is printed as a power of ten alone. */
  hasDigits: boolean;
}

const NUMBER =
  /^([+-]?)(\d*)(?:([.,])(\d*))?(?:\((\d+)\)|\+-(\d*)(?:[.,](\d*))?)?(?:[dDeE]([+-]?\d{1,4}))?$/;

/** Reads a number as LaTeX code. Null if it is more than that, such as a comparison. */
function readNumber(code: string): ReadNumber | null {
  const plain = code
    .replaceAll('\\,', '')
    .replace(/\\pm(?![a-zA-Z])/g, '+-')
    .replace(/\s+/g, '');
  const match = NUMBER.exec(plain);
  if (!match) return null;
  const [, sign, integer = '', marker, decimals = '', brackets, plus, plusDecimals, exponent] =
    match;
  const hasDigits = integer + decimals !== '';
  const isExact = brackets === undefined && plus === undefined;
  if (!hasDigits && (exponent === undefined || marker !== undefined || !isExact)) return null;
  const read: ReadNumber = {
    sign: sign === '-' ? '−' : sign === '+' ? '+' : '',
    integer: integer.replace(/^0+(?=\d)/, '') || '0',
    decimals: decimals === '' ? null : decimals,
    uncertainty: (brackets ?? '').replace(/^0+/, ''),
    exponent: Number(exponent ?? 0) || null,
    hasDigits,
  };
  if (plus !== undefined) {
    if (plus + (plusDecimals ?? '') === '') return null;
    // Both get as many digits as the longer one: "4.2 +- 0.03" is 4.20(3).
    const length = Math.max(decimals.length, plusDecimals?.length ?? 0);
    read.decimals = length === 0 ? null : decimals.padEnd(length, '0');
    read.uncertainty = (plus + (plusDecimals ?? '').padEnd(length, '0')).replace(/^0+/, '');
  }
  // Longer ones get spaces too.
  return read.uncertainty.length > 4 ? null : read;
}

/** Puts a separator between groups of three digits, counted from the decimal marker. */
function group(digits: string, side: 'before' | 'after', style: PrintStyle): string {
  const isGrouped = side === 'before' ? style.groupsInteger : style.groupsDecimals;
  if (!isGrouped || digits.length < style.groupMinimum || digits.length <= 3) return digits;
  const pattern = side === 'before' ? /\d(?=(?:\d{3})+$)/g : /\d{3}(?=\d)/g;
  return digits.replace(pattern, (found) => found + style.groupSeparator);
}

/** @param hasBrackets True if something follows that is about the uncertainty too. */
function showNumber(number: ReadNumber, style: PrintStyle, hasBrackets: boolean): string {
  const { sign, integer, decimals, uncertainty, exponent, hasDigits } = number;
  const shownSign = sign === '+' && !style.keepsPlus ? '' : sign;
  const power = exponent === null ? '' : `10${raised(exponent)}`;
  if (!hasDigits) return shownSign + power;
  const write = (before: string, after: string | null) =>
    group(before, 'before', style) +
    (after === null ? '' : style.decimalMarker + group(after, 'after', style));
  let shown = shownSign + write(integer, decimals);
  if (uncertainty !== '' && !style.separatesUncertainty) shown += `(${uncertainty})`;
  else if (uncertainty !== '') {
    const length = decimals?.length ?? 0;
    const digits = uncertainty.padStart(length + 1, '0');
    const before = digits.slice(0, digits.length - length);
    shown += `${THIN}±${THIN}${write(before, length === 0 ? null : digits.slice(-length))}`;
    if (hasBrackets || power) shown = `(${shown})`;
  }
  return power ? `${shown}${THIN}${style.times}${THIN}${power}` : shown;
}

/** Units that are written as text, such as {N.m} or {m/s^2}. LaTeX ignores the spaces there. */
function showLiteralUnit(code: string, style: PrintStyle): string | null {
  const plain = code.replace(/\s+/g, '').replaceAll('\\,', THIN);
  if (!/^(?:[a-zA-Z/()\u202f]|[.~](?=.)|\\%|\^(?:\d(?!\d)|\{-?\d+\}))+$/.test(plain)) return null;
  return plain
    .replace(/\^\{?(-?\d+)\}?/g, (_all, power: string) => raised(power))
    .replaceAll('\\%', '%')
    .replace(/[.~]/g, style.unitProduct);
}

/** @param isAlone True for a unit without a number, where "1/s" needs its 1. */
function showUnitParts(parts: readonly UnitPart[], style: PrintStyle, isAlone: boolean): string {
  const write = ({ symbol, power }: UnitPart) => symbol + (power === 1 ? '' : raised(power));
  const above = parts.filter(({ power }) => power > 0);
  const below = parts.filter(({ power }) => power < 0);
  if (style.below === 'power') {
    const ordered = style.positiveFirst ? [...above, ...below] : parts;
    return ordered.map(write).join(style.unitProduct);
  }
  if (style.below === 'repeated') {
    const shown = parts.map((part, index) => {
      const symbol = write({ ...part, power: Math.abs(part.power) });
      if (part.power < 0) return `/${symbol}`;
      return index === 0 ? symbol : style.unitProduct + symbol;
    });
    return (isAlone && parts[0]!.power < 0 ? '1' : '') + shown.join('');
  }
  const top = above.map(write).join(style.unitProduct);
  if (below.length === 0) return top;
  const bottom = below
    .map((part) => write({ ...part, power: -part.power }))
    .join(style.unitProduct);
  const start = top || (isAlone ? '1' : '');
  return `${start}/${below.length > 1 && style.hasBrackets ? `(${bottom})` : bottom}`;
}

function showUnit(code: string, style: PrintStyle, own: OwnUnits, isAlone = false): string | null {
  const parts = readUnitParts(code, own);
  return parts ? showUnitParts(parts, style, isAlone) : showLiteralUnit(code, style);
}

/** Adds the unit to a number, with the space that siunitx puts there. */
const joinUnit = (number: string, unit: string, style: PrintStyle) =>
  `${number}${unit === '°' || unit.startsWith('/') ? '' : style.numberProduct}${unit}`;

/** "45;30;15" as 45° 30′ 15″. */
function showAngle(code: string, style: PrintStyle): string | null {
  const parts = code.split(';');
  if (parts.length > 3) return null;
  const shown: string[] = [];
  for (const [index, part] of parts.entries()) {
    if (part.trim() === '') continue;
    const number = readNumber(part);
    if (!number?.hasDigits || number.uncertainty || number.exponent !== null) return null;
    shown.push(showNumber(number, style, false) + '°′″'[index]!);
  }
  return shown.length > 0 ? shown.join('') : null;
}

/** "1", "1 and 2", "1, 2 and 3". */
function joinList(items: readonly string[], { and }: PrintStyle): string | null {
  if (items.length === 1) return items[0]!;
  return and === null ? null : `${items.slice(0, -1).join(', ')}${and}${items.at(-1)!}`;
}

/** Says what the PDF shows for the contents of a command, or null if that is not known. */
function show(
  command: string,
  numbers: readonly string[],
  unitCode: string | null,
  style: PrintStyle,
  own: OwnUnits,
): string | null {
  const { kind } = COMMANDS[command]!;
  const unit = unitCode === null ? null : showUnit(unitCode, style, own, kind === 'unit');
  if (unitCode !== null && unit === null) return null;
  if (kind === 'unit') return unit;
  if (kind === 'angle') return showAngle(numbers[0]!, style);
  const isList = kind === 'list';
  const codes = isList ? numbers[0]!.split(';') : numbers;
  const read = codes.map(readNumber);
  const repeats = isList ? style.repeatsListUnit : style.repeatsRangeUnit;
  const hasOneUnit = codes.length > 1 && unit !== null && !repeats;
  const shown: string[] = [];
  for (const number of read) {
    // siunitx puts brackets around several numbers with an uncertainty in its own way.
    if (!number || (hasOneUnit && number.uncertainty)) return null;
    const text = showNumber(number, style, unit !== null);
    shown.push(unit === null || hasOneUnit ? text : joinUnit(text, unit, style));
  }
  if (hasOneUnit) shown.push(joinUnit(shown.pop()!, unit, style));
  if (isList) return joinList(shown, style);
  if (kind === 'range') return style.rangePhrase && shown.join(style.rangePhrase);
  return shown[0]!;
}

/** The style for one command, with its own options. */
function styleOf(
  { options }: Pick<WrittenQuantity, 'options'>,
  text: string,
  settings: UnitSettings,
) {
  return applyOptions(settings.style, text, options);
}

/**
 * Reads a part of the text as a quantity.
 *
 * @returns Null if it is something else, or if Reda does not know exactly what the PDF shows.
 */
export function readQuantity(
  text: string,
  node: LatexNode,
  settings: UnitSettings,
): WrittenQuantity | null {
  if (node.kind !== 'chip' || !settings.isLoaded || !settings.style) return null;
  const command = START.exec(text.slice(node.from, node.from + 12))?.[1];
  if (!command || settings.replaced.includes(command)) return null;
  let at = node.from + 1 + command.length;
  let options: Range | null = null;
  if (text[at] === '[') {
    const end = groupEnd(text, at + 1, ']', node.to);
    if (end === null) return null;
    options = { from: at + 1, to: end };
    at = end + 1;
  }
  const { kind, numbers: count, hasUnit } = COMMANDS[command]!;
  const groups: Range[] = [];
  for (let index = 0; index < count + (hasUnit ? 1 : 0); index++) {
    const end = text[at] === '{' ? groupEnd(text, at + 1, '}', node.to) : null;
    if (end === null) return null;
    groups.push({ from: at + 1, to: end });
    at = end + 1;
  }
  if (at !== node.to) return null;
  const unit = hasUnit ? groups.pop()! : null;
  const style = styleOf({ options }, text, settings);
  const codeOf = ({ from, to }: Range) => text.slice(from, to);
  const shown =
    style && show(command, groups.map(codeOf), unit && codeOf(unit), style, settings.ownUnits);
  if (!style || shown === null || shown === '') return null;
  return {
    from: node.from,
    to: node.to,
    kind,
    command,
    options,
    numbers: groups,
    unit,
    shown,
    followsWeight: style.followsWeight,
  };
}

/** What the user sees in the fields for a quantity. */
export interface QuantityFields {
  /** One text for each number: two for a range. A list is one text, such as "1; 2; 3". */
  numbers: string[];
  /** As people type it, for example "N m" or "m/s^2"; null without a field for it. */
  unit: string | null;
}

/** The fields for a quantity of the text. */
export function quantityFields(
  text: string,
  quantity: WrittenQuantity,
  settings: UnitSettings,
): QuantityFields {
  const { kind, numbers, unit } = quantity;
  const codes = numbers.map(({ from, to }) =>
    text
      .slice(from, to)
      .trim()
      .replace(/\s+/g, ' ')
      .replaceAll('\\,', '')
      .replace(/\\pm\s*/g, '+-'),
  );
  if (kind === 'angle') codes[0] = typedAngle(codes[0]!);
  const style = styleOf(quantity, text, settings);
  const shown =
    unit && style && typedUnitText(text.slice(unit.from, unit.to), style, settings.ownUnits);
  // A number without a unit can get one.
  return { numbers: codes, unit: unit ? (shown ?? '') : kind === 'number' ? '' : null };
}

/** "45;30;15" as people type it: 45° 30' 15". A simple angle stays a number. */
function typedAngle(code: string): string {
  const parts = code.split(';').map((part) => part.trim());
  if (parts.length === 1) return code;
  return parts.flatMap((part, index) => (part ? [part + `°'"`[index]!] : [])).join(' ');
}

/** The unit of a command in a way that can be typed, for example "m s^-1". */
function typedUnitText(code: string, style: PrintStyle, own: OwnUnits): string | null {
  const typed: PrintStyle = { ...style, unitProduct: ' ', hasBrackets: true };
  if (typed.below === 'repeated') typed.below = 'symbol';
  return (
    showUnit(code, typed, own, true)?.replace(
      /[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g,
      (power) =>
        `^${[...power].map((char) => (char === '⁻' ? '-' : '⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(char))).join('')}`,
    ) ?? null
  );
}

/** Says why something that was typed cannot be written. */
export class QuantityProblem {
  readonly message: string;
  readonly field: 'number' | 'unit';

  constructor(field: 'number' | 'unit', message: string) {
    this.field = field;
    this.message = message;
  }
}

const NUMBER_HINT = 'Write a number such as 4.27, 1.5e3 or 4.27(3).';

/** Writes a typed number for siunitx. Null if it is not a number. */
function writeNumber(typed: string, { decimalMarker }: PrintStyle): string | null {
  let code = typed
    .replace(/[\s\u00a0\u2009\u202f]+/g, '')
    .replaceAll('−', '-')
    .replace(/±|\+\/-/g, '+-')
    .replace(
      /[×x*·]10(?:\^\{?([+-]?\d+)\}?|([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+))$/,
      (_all, power?: string, small = '') =>
        power === undefined
          ? `e${[...String(small)].map((char) => (char === '⁻' ? '-' : '⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(char))).join('')}`
          : `e${power}`,
    );
  // In "12,000", the comma only makes the number readable. For siunitx it is a decimal marker.
  if (decimalMarker === '.' && /^[+-]?\d{1,3}(?:,\d{3})+(?![\d,])/.test(code)) {
    code = code.replaceAll(',', '');
  }
  return readNumber(code) ? code : null;
}

/** Writes a typed angle, such as 45° 30' 15" or 45;30;15. */
function writeAngle(typed: string, style: PrintStyle): string | null {
  const parts = /^\s*(?:([^°'"′″;]+)°)?\s*(?:([^°'"′″;]+)['′])?\s*(?:([^°'"′″;]+)["″])?\s*$/.exec(
    typed,
  );
  const codes = parts?.[0]?.trim() ? parts.slice(1).map((part) => part ?? '') : typed.split(';');
  if (codes.length > 3) return null;
  while (codes.length > 1 && codes.at(-1)!.trim() === '') codes.pop();
  const written = codes.map((part) => (part.trim() === '' ? '' : writeNumber(part, style)));
  if (written.includes(null)) return null;
  const code = written.join(';');
  return showAngle(code, style) === null ? null : code;
}

/** Writes the items of a list, which people separate with ";" or ", ". */
function writeList(typed: string, style: PrintStyle): string | null {
  const items = typed.split(/;|,\s+/).filter((item) => item.trim() !== '');
  const written = items.map((item) => writeNumber(item, style));
  return written.length === 0 || written.includes(null) ? null : written.join(';');
}

/** Reads a typed unit, or says what is wrong with it. */
function readTypedUnit(typed: string, own: OwnUnits): TypedUnit | QuantityProblem {
  const unit = parseUnit(typed, own, true);
  if (!unit) {
    return new QuantityProblem(
      'unit',
      `Reda does not know the unit "${typed.trim()}". Write it like N m, kg/m^3, °C or µm.`,
    );
  }
  if (!unit.isClear) {
    return new QuantityProblem(
      'unit',
      'Put brackets around everything below the line, as in J/(kg K).',
    );
  }
  return unit;
}

/** Which option prints a unit the way it was typed. Null if the document does that already. */
function optionFor({ below }: TypedUnit, style: PrintStyle): string | null {
  if (below === null) return null;
  const isPower = style.below === 'power';
  if (below === 'slash') return isPower ? 'per-mode=symbol' : null;
  return isPower ? null : 'per-mode=power';
}

/** Replaces only the characters that are different. */
function change({ from, to }: Range, text: string, insert: string): TextChange[] {
  const old = text.slice(from, to);
  if (old === insert) return [];
  let start = 0;
  while (start < old.length && start < insert.length && old[start] === insert[start]) start++;
  let end = 0;
  const rest = Math.min(old.length, insert.length) - start;
  while (end < rest && old.at(-1 - end) === insert.at(-1 - end)) end++;
  return [{ from: from + start, to: to - end, insert: insert.slice(start, insert.length - end) }];
}

/** A change of a quantity, and what the PDF shows then; null if Reda cannot say it. */
export interface QuantityEdit extends TextEdit {
  shown: string | null;
  /** Main documents get the package by the edit; this is for a file without settings. */
  needsPackage: boolean;
}

/**
 * Changes a quantity of the text.
 *
 * @param before The fields as they were shown. What the user did not touch is not written again.
 * @returns What to change, or why that is not possible.
 */
export function changeQuantity(
  text: string,
  quantity: WrittenQuantity,
  before: QuantityFields,
  after: QuantityFields,
  settings: UnitSettings,
): QuantityEdit | QuantityProblem {
  const { kind, command, numbers, unit, options } = quantity;
  const style = styleOf(quantity, text, settings) ?? DEFAULT_UNIT_SETTINGS.style!;
  const codes = numbers.map(({ from, to }) => text.slice(from, to));
  let changes: TextChange[] = [];
  for (const [index, range] of numbers.entries()) {
    const typed = after.numbers[index]!;
    if (typed === before.numbers[index]) continue;
    const write = kind === 'angle' ? writeAngle : kind === 'list' ? writeList : writeNumber;
    const code = write(typed, style);
    if (code === null) return new QuantityProblem('number', hintFor(kind));
    codes[index] = code;
    changes.push(...change(range, text, code));
  }

  let name = command;
  let unitCode = unit && text.slice(unit.from, unit.to);
  let option: string | null = null;
  const typedUnit = after.unit?.trim() ?? '';
  if (after.unit !== before.unit && after.unit !== null) {
    if (typedUnit === '') {
      if (kind !== 'quantity' || !unit) {
        return new QuantityProblem('unit', 'Write a unit, such as N m.');
      }
      // Without its unit, it is a number.
      name = 'num';
      unitCode = null;
      changes.push({ from: unit.from - 1, to: unit.to + 1, insert: '' });
    } else {
      const read = readTypedUnit(typedUnit, settings.ownUnits);
      if (read instanceof QuantityProblem) return read;
      unitCode = writeUnit(read.parts);
      option = optionFor(read, style);
      if (unit) changes.push(...change(unit, text, unitCode));
      else {
        name = commandFor(settings);
        changes.push({ from: quantity.to, to: quantity.to, insert: `{${unitCode}}` });
      }
    }
  }
  const nameRange = { from: quantity.from + 1, to: quantity.from + 1 + command.length };
  if (name !== command) changes = [...change(nameRange, text, name), ...changes];
  const written = option === null ? null : writeOption(text, options, nameRange.to, option);
  if (written)
    changes = [
      ...changes.filter(({ from }) => from < written.from),
      written,
      ...changes.filter(({ from }) => from >= written.from),
    ];
  const shownStyle = option ? applyOptions(style, option, { from: 0, to: option.length }) : style;
  const shown = show(name, codes, unitCode, shownStyle!, settings.ownUnits);
  return { changes, shown, needsPackage: false };
}

const hintFor = (kind: QuantityKind) =>
  kind === 'angle'
    ? `Write an angle such as 45.5 or 45° 30' 15".`
    : kind === 'list'
      ? 'Write numbers such as 1; 2; 3.'
      : NUMBER_HINT;

/** Adds an option to a command, or changes the one that is there. */
function writeOption(text: string, options: Range | null, at: number, option: string): TextChange {
  if (!options) return { from: at, to: at, insert: `[${option}]` };
  const code = text.slice(options.from, options.to);
  const old = /per-mode\s*=\s*[\w-]+/.exec(code);
  if (old) {
    const from = options.from + old.index;
    return { from, to: from + old[0].length, insert: option };
  }
  return { from: options.to, to: options.to, insert: code.trim() ? `, ${option}` : option };
}

/** The command for a new quantity: \SI in a document that uses it, or where \qty is taken. */
function commandFor({ usesOldNames, replaced }: UnitSettings): string {
  return usesOldNames || replaced.includes('qty') ? 'SI' : 'qty';
}

/**
 * Writes a new quantity into the text.
 *
 * @param place The text that it replaces.
 */
export function insertQuantity(
  text: string,
  place: Range,
  { numbers, unit }: QuantityFields,
  settings: UnitSettings,
): QuantityEdit | QuantityProblem {
  // Without the settings, the numbers are written as in a document without any.
  const style = settings.style ?? DEFAULT_UNIT_SETTINGS.style!;
  const typed = numbers[0] ?? '';
  const typedUnit = unit?.trim() ?? '';
  const number = typed.trim() === '' ? '' : writeNumber(typed, style);
  if (number === null) return new QuantityProblem('number', NUMBER_HINT);
  if (number === '' && typedUnit === '') return new QuantityProblem('number', NUMBER_HINT);
  const read = typedUnit === '' ? null : readTypedUnit(typedUnit, settings.ownUnits);
  if (read instanceof QuantityProblem) return read;
  const name = number === '' ? 'unit' : read ? commandFor(settings) : 'num';
  // \si is the older name of \unit.
  const command = name === 'unit' && commandFor(settings) === 'SI' ? 'si' : name;
  if (settings.replaced.includes(command)) {
    return new QuantityProblem('number', `This document has its own command \\${command}.`);
  }
  const option = read && optionFor(read, style);
  const unitCode = read && writeUnit(read.parts);
  const code =
    `\\${command}${option ? `[${option}]` : ''}` +
    `${number === '' ? '' : `{${number}}`}${unitCode === null ? '' : `{${unitCode}}`}`;
  const shownStyle = option ? applyOptions(style, option, { from: 0, to: option.length }) : style;
  const shown =
    settings.style &&
    show(command, number === '' ? [] : [number], unitCode, shownStyle!, settings.ownUnits);

  return { ...withPackage(text, place, code, settings), shown };
}

/** Writes the command without its contents, for the code view. The cursor is in the number. */
export function insertEmptyQuantity(
  text: string,
  place: Range,
  settings: UnitSettings,
): QuantityEdit {
  const { cursor, ...edit } = withPackage(text, place, `\\${commandFor(settings)}{}{}`, settings);
  return { ...edit, cursor: cursor - '}{}'.length, shown: null };
}

/** Replaces a part of the text with a command, and loads siunitx if that is necessary. */
function withPackage(text: string, place: Range, code: string, settings: UnitSettings) {
  const changes: TextChange[] = [{ from: place.from, to: place.to, insert: code }];
  let cursor = place.from + code.length;
  const settingsRange = settings.isLoaded ? null : preambleOf(text);
  const load = settingsRange && loadPackage(text.slice(0, settingsRange.to), 'siunitx');
  if (load) {
    changes.unshift(load);
    cursor += load.insert.length;
  }
  return { changes, cursor, needsPackage: !settings.isLoaded && !load };
}

/** A quantity that the user has just typed as normal text. */
export interface TypedQuantity {
  range: Range;
  fields: QuantityFields;
}

/** One character that the visual view shows, and its code. */
interface ShownChar extends Range {
  char: string;
}

/** Stands for the hidden start of bold text, where a number can start. */
const STYLE_START = '\ue000';
/** How far a number can be before the cursor. */
const MAX_TYPED = 60;

/** The visible characters of a line before the cursor. Everything drawn otherwise is "\0". */
function shownBefore(
  text: string,
  nodes: readonly LatexNode[],
  cursor: number,
  read: (code: string) => string,
): ShownChar[] {
  const start = Math.max(text.lastIndexOf('\n', cursor - 1) + 1, cursor - MAX_TYPED * 2);
  const shown: ShownChar[] = [];
  let at = start;
  const add = (to: number) => {
    for (; at < to; at++) shown.push({ char: text[at]!, from: at, to: at + 1 });
  };
  for (const node of nodes) {
    if (node.from >= cursor) break;
    if (node.kind === 'style' || node.kind === 'heading') {
      // Its marks are hidden, and the text in it is part of the line.
      for (const mark of [
        { from: node.from, to: node.inner.from },
        { from: node.inner.to, to: node.to },
      ]) {
        if (mark.to <= at || mark.from >= cursor) continue;
        add(Math.max(at, mark.from));
        // The end of bold text comes after what is in it, so only its start can be used here.
        if (mark.from === node.from) {
          shown.push({ char: STYLE_START, from: mark.from, to: mark.to });
          at = mark.to;
        }
      }
      continue;
    }
    const isShown = node.kind === 'symbol' || node.kind === 'math' || node.kind === 'chip';
    if (!isShown || node.to <= at) continue;
    add(Math.max(at, node.from));
    const code = text.slice(node.from, node.to);
    const char = node.kind === 'symbol' ? node.text : node.kind === 'math' ? read(code) : '\0';
    shown.push({ char: [...char].length === 1 ? char : '\0', from: node.from, to: node.to });
    at = node.to;
  }
  add(cursor);
  return shown;
}

/** Words before a number that name something, as in "Figure 3 m...". */
const NAMES =
  /(?:^|[^\p{L}])(?:figures?|figs?|tables?|tab|sections?|sect?|chapters?|chap|equations?|eqs?|pages?|pp?|steps?|parts?|versions?|nos?|numbers?|items?|cases?|examples?|lines?|rows?|columns?|appendix|questions?|exercises?|problems?|days?|weeks?|groups?|types?|class(?:es)?|levels?|abbildung(?:en)?|abb|tabellen?|kapitel|abschnitt|gleichung|gl|seiten?|s|nr|bild|teil|schritt|beispiel|aufgabe)\.?[\s\u00a0]*$/iu;
/** Money, before or after which "m" and "K" are not units. */
const MONEY =
  /(?:[$€£¥]|(?:^|[^\p{L}])(?:EUR|USD|GBP|CHF|Euros?|dollars?|pounds?))[\s\u00a0]*[-−]?$/iu;
/** Words before a year. */
const YEAR =
  /(?:^|[^\p{L}])(?:in|since|by|until|till|from|of|year|before|after|during|im|seit|bis|ab|jahr)[\s\u00a0]*$/iu;
/** Units that are words or abbreviations too, as in "5 A students" and "3 pm". */
const WORDS = /^(?:[ACFHTSBLdtbu]|am|pm|as|at|au|ha|cd|MA|GA|TA|TV|TB|PS|MS|GT|dB|bar|bit)$/;
const NEVER = /^(?:am|pm|as|at|au|ha|MA|GA|TA|TV|PS|MS)$/;

/**
 * Finds a quantity such as "5 Nm" directly before the cursor, to offer it as \qty.
 *
 * It prefers to miss one: a button that appears next to normal words would only disturb.
 *
 * @param read Turns the code of a formula into its character, if it is only that.
 */
export function findTypedQuantity(
  text: string,
  cursor: number,
  settings: UnitSettings,
  nodes: readonly LatexNode[] = scanLatex(text),
  read: (code: string) => string = (code) => code,
): TypedQuantity | null {
  if (isCode(nodes, cursor)) return null;
  // In the middle of a word, the unit is not complete.
  if (/^[\p{L}\p{N}²³^°%{]/u.test(text.slice(cursor, cursor + 1))) return null;
  const chars = shownBefore(text, nodes, cursor, read);
  const line = chars.map(({ char }) => char).join('');
  if (chars.some(({ char }) => char.length !== 1) || !/\d/.test(line)) return null;
  const quantity =
    /(?<=^|[\s\u00a0\ue000([=<>~≈"“:;])([-−]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:[.,]\d+)?(?:[eE][-−]?\d+)?)([\s\u00a0\u2009\u202f]?)([\p{L}°%][\p{L}\p{N}°%²³⁻¹^/·*()\-− \u00a0]*?)([\s.,;:)!?]?)$/u;
  // From left to right, so that the longest one wins: "5 N m" and not only its end.
  for (let start = Math.max(0, line.length - MAX_TYPED); start < line.length; start++) {
    if (!/[-−\d]/.test(line[start]!) || /[-−\d.,]/.test(line[start - 1] ?? '')) continue;
    // The end of the text before it decides, so the pattern needs that too.
    const match = quantity.exec(line.slice(Math.max(0, start - 1)));
    if (!match || match.index !== Math.min(start, 1)) continue;
    const [, number, gap, unit, end] = match as unknown as [string, string, string, string, string];
    const typed = { numbers: [number], unit: unit.replaceAll('\u00a0', ' ') };
    if (!isLikely(line.slice(0, start), number, gap, typed.unit, end)) continue;
    const edit = insertQuantity(text, { from: cursor, to: cursor }, typed, settings);
    if (edit instanceof QuantityProblem || edit.shown === null) continue;
    const last = chars[start + number.length + gap.length + unit.length - 1]!;
    const range = { from: chars[start]!.from, to: last.to };
    if (chars.slice(start, line.length - end.length).some(({ char }) => char === '\0')) continue;
    return { range, fields: typed };
  }
  return null;
}

/** True if a number with these letters is a quantity and not a part of a sentence. */
function isLikely(before: string, number: string, gap: string, unit: string, end: string) {
  const parts = unit.split(/[ /·*()]+/).map((part) => part.replace(/[\d²³⁻¹^\-−]+$/, ''));
  if (parseUnit(unit)?.isClear !== true || parts.some((part) => NEVER.test(part))) return false;
  if (NAMES.test(before) || MONEY.test(before)) return false;
  // "5 ± 0.1 mm", "3 x 4 m" and "10 - 20 mm" are more than one number.
  if (/[±+×x*·–—-][\s\u00a0]*$/.test(before)) return false;
  const isWhole = /^\d+$/.test(number);
  const last = parts.at(-1)!;
  if (isWhole && parts.some((part) => WORDS.test(part))) {
    // "5 A" can go on as "5 A students". A full stop or a bracket ends the thought.
    if (parts.length === 1 && !/[.,;:)!?]/.test(end)) return false;
    if (parts.length > 1 && WORDS.test(last) && end === ' ') return false;
  }
  if (/^(?:1[89]|20)\d\d$/.test(number) && unit.length === 1 && YEAR.test(before)) return false;
  if (gap !== '') return true;
  // "1990s", "3D" and "50%" are written like that on purpose; "5mm" is only a missing space.
  return !/^(?:.|\d.*)$/u.test(unit) && !/^(?:st|nd|rd|th)$/.test(unit);
}
