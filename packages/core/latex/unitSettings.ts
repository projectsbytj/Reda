/**
 * Reads how a document prints numbers and units: the settings of the package siunitx.
 *
 * The visual view may never show something else than the PDF. So everything that is not known
 * here, such as rounding, makes the settings unknown, and then the quantities stay boxes of code.
 */

import { findCommands, groupEnd, type Command } from './commands.ts';
import { optionsIn } from './documentSettings.ts';
import type { Range } from './scanLatex.ts';
import type { OwnUnits } from './units.ts';

/** A space that is narrower than a normal one, and at which no line ends. */
export const THIN = '\u202f';

/** How siunitx prints numbers and units. */
export interface PrintStyle {
  /** "m s⁻¹", "m/s" or "J/mol/K". */
  below: 'power' | 'symbol' | 'repeated';
  /** Whether units above the line come first: "m s⁻¹" for \per\second\metre. */
  positiveFirst: boolean;
  /** Whether "J/(mol K)" has brackets. */
  hasBrackets: boolean;
  decimalMarker: string;
  /** Whether long numbers get a space after three digits, before and after the decimal marker. */
  groupsInteger: boolean;
  groupsDecimals: boolean;
  groupMinimum: number;
  groupSeparator: string;
  /** The sign before a power of ten. */
  times: string;
  /** What is between two units, and between the number and its unit. */
  unitProduct: string;
  numberProduct: string;
  /** Whether "4.27(3)" is printed as "4.27 ± 0.03". */
  separatesUncertainty: boolean;
  keepsPlus: boolean;
  rangePhrase: string | null;
  /** Whether "1 m to 5 m" and "1 m, 2 m" repeat the unit. */
  repeatsRangeUnit: boolean;
  repeatsListUnit: boolean;
  /** The word before the last item of a list; null if the language is not known. */
  and: string | null;
  /** Whether numbers in bold text are bold too. */
  followsWeight: boolean;
}

const DEFAULT_STYLE: PrintStyle = {
  below: 'power',
  positiveFirst: false,
  hasBrackets: true,
  decimalMarker: '.',
  groupsInteger: true,
  groupsDecimals: true,
  groupMinimum: 5,
  groupSeparator: THIN,
  times: '×',
  unitProduct: THIN,
  numberProduct: THIN,
  separatesUncertainty: false,
  keepsPlus: false,
  rangePhrase: ' to ',
  repeatsRangeUnit: true,
  repeatsListUnit: true,
  and: ' and ',
  followsWeight: false,
};

/** What a document says about quantities. */
export interface UnitSettings {
  /** False if the package siunitx is not loaded, as far as Reda can see. */
  isLoaded: boolean;
  /** Null if the document has settings that Reda does not know. */
  style: PrintStyle | null;
  /** Units that the document defines itself. */
  ownUnits: OwnUnits;
  /** Commands of siunitx that mean something else in this document. */
  replaced: readonly string[];
  /** True if the document writes \SI, the older name of \qty. */
  usesOldNames: boolean;
}

/** A document without any settings. */
export const DEFAULT_UNIT_SETTINGS: UnitSettings = {
  isLoaded: false,
  style: DEFAULT_STYLE,
  ownUnits: {},
  replaced: [],
  usesOldNames: false,
};

/** Options that change nothing that the visual view shows. */
const NEUTRAL =
  /^(?:mode|text-[a-z-]+|(?:number|unit)-mode|table-[a-z-]+|(?:propagate|reset)-[a-z-]+|detect-(?:family|mode|shape|display-math|inline-family|inline-weight|none)|allow-[a-z-]+|free-standing-units|space-before-unit|use-xspace|unit-optional-argument|overwrite-functions|binary-units|version|load-configurations|abbreviations|quantity-product-mode)$/;

/** Reads a separator, such as "\," or "{,}". Null if it is not known. */
function readSeparator(value: string): string | null {
  let code = value.replace(/^\s*\\(?:text|ensuremath|mathrm)\s*(?=\{)/, '').trim();
  while (/^\{.*\}$/s.test(code) && groupEnd(code, 1) === code.length - 1) {
    code = code.slice(1, -1);
  }
  code = code.replaceAll('{}', '').replace(/\s+$/, '');
  const known: Record<string, string> = {
    '': '',
    '\\,': THIN,
    '~': '\u00a0',
    '\\': '\u00a0', // "\ ", whose space was removed above
    ',': ',',
    '.': '.',
    '\\cdot': `${THIN}·${THIN}`,
  };
  return known[code.trim()] ?? null;
}

/** Reads the words between two numbers. Null if they are not known. */
function readPhrase(value: string): string | null {
  const code = /^\s*\{(.*)\}\s*$/s.exec(value)?.[1] ?? value.trim();
  const words = /^\\text\s*\{([^{}]*)\}$/.exec(code)?.[1] ?? code;
  const shown = words
    .replaceAll('\\,', THIN)
    .replace(/\\ |~/g, '\u00a0')
    .replaceAll('---', '—')
    .replaceAll('--', '–');
  return /^[\p{L}\s–—-]+$/u.test(shown) ? shown : null;
}

/** The values of the option per-mode. A fraction cannot be shown as text. */
const MODES: Record<string, Partial<PrintStyle>> = {
  power: { below: 'power', positiveFirst: false },
  reciprocal: { below: 'power', positiveFirst: false },
  'power-positive-first': { below: 'power', positiveFirst: true },
  'reciprocal-positive-first': { below: 'power', positiveFirst: true },
  symbol: { below: 'symbol' },
  // In a sentence this is the same as "symbol". Centered formulas are not drawn by this.
  'symbol-or-fraction': { below: 'symbol' },
  'repeated-symbol': { below: 'repeated' },
};

/** Changes a style by one option. Returns null if Reda does not know what it does. */
function applyOption(style: PrintStyle, key: string, value: string | null): PrintStyle | null {
  const flag = value === null || value === 'true' ? true : value === 'false' ? false : null;
  const given = value ?? '';
  const separator = readSeparator(given);
  const set = (change: Partial<PrintStyle>): PrintStyle => ({ ...style, ...change });
  const setFlag = (name: keyof PrintStyle) => (flag === null ? null : set({ [name]: flag }));
  const setSeparator = (name: keyof PrintStyle, allowed: RegExp) =>
    separator !== null && allowed.test(separator) ? set({ [name]: separator }) : null;
  const ANY_SPACE = /^[\u202f\u00a0]$/;
  switch (key) {
    case 'per-mode': {
      const mode = MODES[given];
      return mode ? set(mode) : null;
    }
    case 'per-symbol':
      return given === '/' ? style : null;
    case 'bracket-unit-denominator':
      return setFlag('hasBrackets');
    case 'output-decimal-marker':
      return setSeparator('decimalMarker', /^[.,]$/);
    case 'group-digits': {
      const isAll = flag === true || given === 'all';
      if (!isAll && flag !== false && !/^(?:integer|decimal|none)$/.test(given)) return null;
      return set({
        groupsInteger: isAll || given === 'integer',
        groupsDecimals: isAll || given === 'decimal',
      });
    }
    case 'group-minimum-digits':
      return /^\d+$/.test(given) ? set({ groupMinimum: Number(given) }) : null;
    case 'group-four-digits':
      return flag === null ? null : set({ groupMinimum: flag ? 4 : 5 });
    case 'group-separator':
      return setSeparator('groupSeparator', /^[\u202f\u00a0,.]?$/);
    case 'exponent-product':
      if (/^\s*\{?\s*\\(?:times|cdot)\s*\}?\s*$/.test(given))
        return set({ times: given.includes('times') ? '×' : '·' });
      return null;
    case 'inter-unit-product':
      return setSeparator('unitProduct', /^(?:[\u202f\u00a0]|\u202f·\u202f)$/);
    case 'quantity-product':
    case 'number-unit-product':
      return setSeparator('numberProduct', ANY_SPACE);
    case 'separate-uncertainty':
      return setFlag('separatesUncertainty');
    case 'uncertainty-mode':
      return /^(?:compact|separate)$/.test(given)
        ? set({ separatesUncertainty: given === 'separate' })
        : null;
    case 'retain-explicit-plus':
      return setFlag('keepsPlus');
    case 'range-phrase':
      return set({ rangePhrase: readPhrase(given) });
    case 'range-units':
      return /^(?:repeat|single)$/.test(given)
        ? set({ repeatsRangeUnit: given === 'repeat' })
        : null;
    case 'list-units':
      return /^(?:repeat|single)$/.test(given)
        ? set({ repeatsListUnit: given === 'repeat' })
        : null;
    case 'detect-all':
    case 'detect-weight':
    case 'text-series-to-math':
      return setFlag('followsWeight');
    case 'locale': {
      if (!/^(?:DE|FR|PL|SI|UK|US|ZA)$/.test(given)) return null;
      const isEnglish = given === 'UK' || given === 'US';
      return set({
        times: given === 'DE' || given === 'PL' ? '·' : '×',
        unitProduct: given === 'PL' || given === 'ZA' ? `${THIN}·${THIN}` : THIN,
        decimalMarker: isEnglish ? '.' : ',',
      });
    }
    default:
      return NEUTRAL.test(key) ? style : null;
  }
}

/** Applies options such as "per-mode = symbol, detect-all" to a style. */
export function applyOptions(
  style: PrintStyle | null,
  text: string,
  list: Range | null,
): PrintStyle | null {
  let result = style;
  for (const { key, value } of optionsIn(text, list)) {
    if (!result || key.startsWith('%')) return null;
    result = applyOption(result, key, value);
  }
  return result;
}

/** What siunitx prints between numbers in some languages of babel. */
const WORDS: [languages: RegExp, to: string, and: string][] = [
  [
    /^(?:english|american|british|USenglish|UKenglish|australian|canadian|newzealand)$/,
    'to',
    'and',
  ],
  [/^n?(?:german|austrian|swissgerman)$/, 'bis', 'und'],
  [/^(?:french|francais|acadian|canadien)$/, 'à', 'et'],
];
const LANGUAGE =
  /^(?:english|american|british|(?:US|UK)english|australian|canadian|newzealand|n?(?:german|austrian|swissgerman)|french|francais|acadian|canadien|spanish|italian|portuguese|brazil(?:ian)?|dutch|polish|czech|slovak|slovene|croatian|danish|norsk|nynorsk|swedish|finnish|greek|turkish|russian|ukrainian|hungarian|romanian|catalan)$/;

/** The commands of siunitx that Reda shows as text. */
const QUANTITY_COMMANDS = 'qty|SI|num|unit|si|ang|qtyrange|SIrange|numrange|qtylist|SIlist|numlist';
const REPLACED = new RegExp(
  `\\\\(?:(?:re|provide)?newcommand|(?:Declare|New|Renew|Provide)\\w*Command|[gex]?def|let)\\*?\\s*\\{?\\s*\\\\(${QUANTITY_COMMANDS})(?![a-zA-Z@])`,
  'g',
);
/** Packages with their own command of the same name. */
const TAKEN: Record<string, string[]> = {
  physics: ['qty'],
  units: ['unit'],
  SIunits: ['unit'],
  siunits: ['unit'],
  unitsdef: ['unit'],
};
/** A quick look, because most texts have none of this. */
const RELEVANT = /siunitx|\\sisetup|\\DeclareSI|\\DeclareBinaryPrefix|language/;

/** One file of a document. */
interface SourceText {
  file: string;
  text: string;
}

/**
 * Reads the settings of a document.
 *
 * @param sources All files that are known, also local packages (.sty) and classes.
 * @param rootFile The main document.
 */
export function readUnitSettings(sources: readonly SourceText[], rootFile: string): UnitSettings {
  const reader = new SettingsReader(sources);
  const root = sources.find(({ file }) => file === rootFile);
  if (root) reader.readRoot(root);
  return reader.finish();
}

class SettingsReader {
  readonly #sources: readonly SourceText[];
  readonly #done = new Set<SourceText>();
  readonly #units: Record<string, string | null> = {};
  readonly #packages = new Set<string>();
  #isLoaded = false;
  #style: PrintStyle | null = DEFAULT_STYLE;
  #language: string | null = null;
  #hasLanguages = false;

  constructor(sources: readonly SourceText[]) {
    this.#sources = sources;
  }

  /** Reads the main document: the settings first, and then whether the text changes them. */
  readRoot(root: SourceText): void {
    this.#done.add(root);
    const begin = findCommands(root.text, /^begin$/).find(
      ({ args }) => args[0] && root.text.slice(args[0].from, args[0].to) === 'document',
    );
    const end = begin?.from ?? root.text.length;
    this.#read(root, { from: 0, to: end }, true);
    this.#read(root, { from: end, to: root.text.length }, false);
    for (const source of this.#sources) {
      if (!this.#done.has(source)) this.#read(source, null, false);
    }
  }

  finish(): UnitSettings {
    const replaced = new Set<string>();
    for (const { text } of this.#sources) {
      for (const match of text.matchAll(REPLACED)) replaced.add(match[1]!);
    }
    for (const name of this.#packages) for (const taken of TAKEN[name] ?? []) replaced.add(taken);
    const all = (pattern: RegExp) => this.#sources.some(({ text }) => pattern.test(text));
    let style = this.#style;
    if (style && this.#hasLanguages) {
      const words = WORDS.find(([languages]) => languages.test(this.#language ?? ''));
      const isDefault = style.rangePhrase === DEFAULT_STYLE.rangePhrase;
      style = {
        ...style,
        and: words ? ` ${words[2]} ` : null,
        rangePhrase: isDefault ? (words ? ` ${words[1]} ` : null) : style.rangePhrase,
      };
    }
    return {
      isLoaded: this.#isLoaded,
      style,
      ownUnits: this.#units,
      replaced: [...replaced].sort(),
      usesOldNames: all(/\\SI(?:range|list)?\s*[[{]/) && !all(/\\qty(?:range|list)?\s*[[{]/),
    };
  }

  /** @param isSettings True above \begin{document}, where settings count for all of the text. */
  #read({ text }: SourceText, range: Range | null, isSettings: boolean): void {
    const code = range ? text.slice(range.from, range.to) : text;
    if (!isSettings && !RELEVANT.test(code)) return;
    const names =
      /^(?:documentclass|usepackage|RequirePackage|RequirePackageWithOptions|PassOptionsToPackage|sisetup|DeclareSI\w+|DeclareBinaryPrefix|input|include|setmainlanguage|setdefaultlanguage|selectlanguage|foreignlanguage|begin)$/;
    for (const command of findCommands(text, names, range ?? undefined)) {
      this.#apply(text, command, isSettings);
    }
  }

  #apply(text: string, command: Command, isSettings: boolean): void {
    const { name, args, optional } = command;
    const argument = (index: number) => {
      const place = args[index];
      return place ? text.slice(place.from, place.to).trim() : '';
    };
    if (name === 'sisetup') {
      const next = applyOptions(this.#style, text, args[0] ?? null);
      // In the middle of the text, only what follows changes. That is not worth following.
      this.#style = isSettings || same(next, this.#style) ? next : null;
    } else if (name.startsWith('DeclareSI') || name === 'DeclareBinaryPrefix') {
      this.#declare(text, command, isSettings);
    } else if (name === 'begin') {
      if (/^otherlanguage\*?$/.test(argument(0))) this.#mixLanguages();
    } else if (name === 'selectlanguage' || name === 'foreignlanguage') {
      this.#mixLanguages();
    } else if (/^set(?:main|default)language$/.test(name)) {
      this.#hasLanguages = true;
      this.#language = argument(0);
    } else if (!isSettings) {
      return;
    } else if (name === 'input' || name === 'include') {
      this.#include(argument(0), ['', '.tex']);
    } else if (name === 'documentclass') {
      this.#readLanguage(text, optional);
      this.#include(argument(0), ['.cls']);
    } else if (name === 'PassOptionsToPackage') {
      if (argument(1) === 'siunitx') this.#style = applyOptions(this.#style, text, args[0] ?? null);
    } else {
      for (const loaded of argument(0)
        .split(',')
        .map((item) => item.trim())) {
        this.#packages.add(loaded);
        if (loaded === 'siunitx') {
          this.#isLoaded = true;
          this.#style = applyOptions(this.#style, text, optional);
        } else if (loaded === 'babel') {
          this.#hasLanguages = true;
          this.#readLanguage(text, optional);
        } else if (loaded === 'circuitikz') {
          this.#isLoaded ||= optionsIn(text, optional).some(({ key }) => key === 'siunitx');
        } else this.#include(loaded, ['.sty']);
      }
    }
  }

  /** With several languages, the words between two numbers depend on the place. */
  #mixLanguages(): void {
    this.#hasLanguages = true;
    this.#language = '';
  }

  /** Reads a file that the settings name, if it is part of the project. */
  #include(name: string, endings: readonly string[]): void {
    const clean = name.replace(/^\.\//, '');
    const source = this.#sources.find(({ file }) =>
      endings.some((ending) => file === clean + ending || file.endsWith(`/${clean}${ending}`)),
    );
    if (!source || this.#done.has(source)) return;
    this.#done.add(source);
    this.#read(source, null, true);
  }

  /** The last language in a list is the one of the document. */
  #readLanguage(text: string, list: Range | null): void {
    const options = optionsIn(text, list);
    const main = options.find(({ key }) => key === 'main')?.value;
    const last = options.findLast(({ key, value }) => value === null && LANGUAGE.test(key));
    this.#language = main ?? last?.key ?? this.#language;
  }

  /** Reads a unit such as \DeclareSIUnit\rpm{rpm}. Everything else makes its name unknown. */
  #declare(text: string, { name, from, optional, args }: Command, isSettings: boolean): void {
    // The name can be without braces, and then findCommands does not see the argument behind it.
    const bare = /^\\\w+\s*(\[[^\]]*\])?\s*\\([a-zA-Z]+)\s*/.exec(text.slice(from, from + 200));
    let unit = bare?.[2];
    let body = '';
    const hasOptions = optional !== null || bare?.[1] !== undefined;
    if (bare) {
      const start = from + bare[0].length;
      const end = text[start] === '{' ? groupEnd(text, start + 1) : null;
      if (end !== null) body = text.slice(start + 1, end);
    } else {
      unit = args[0] && /^\s*\\([a-zA-Z]+)\s*$/.exec(text.slice(args[0].from, args[0].to))?.[1];
      if (args[1]) body = text.slice(args[1].from, args[1].to);
    }
    if (!unit) return;
    const shown = /^\s*\\text\s*\{([^{}\\]*)\}\s*$/.exec(body)?.[1] ?? body;
    const isSimple =
      isSettings && name === 'DeclareSIUnit' && !hasOptions && /^\s*[\p{L}]+\s*$/u.test(shown);
    // In a formula, which a unit without \text is, LaTeX prints only the letters of English.
    const isPrinted = /\\text/.test(body) || /^[\sa-zA-Z]*$/.test(shown);
    this.#units[unit] = isSimple && isPrinted ? shown.trim() : null;
  }
}

const same = (a: PrintStyle | null, b: PrintStyle | null) =>
  JSON.stringify(a) === JSON.stringify(b);
