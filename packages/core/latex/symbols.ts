/**
 * Finds the symbols in the equations of a document, such as \sigma_{max} or \dot{m}, for the
 * list of symbols.
 *
 * This is not a complete reader of LaTeX formulas. It goes through a formula from left to right
 * and only decides which letters are a quantity. When it is wrong, the user can leave a symbol
 * out or add one by hand.
 */

import { characterCode } from './characterTable.ts';
import { DEFINITIONS, findCommands, groupEnd, preambleOf } from './commands.ts';
import type { Range } from './scanLatex.ts';
import { unitCommands } from './units.ts';

/** One place where a formula uses a symbol. */
export interface SymbolUse extends Range {
  /** The same for all ways to write the symbol: "F_x" for F_{x}, F_x and F_{\mathrm{x}}. */
  key: string;
  /** The symbol as it is written here, without a power. */
  code: string;
  /**
   * True for something that a list of symbols normally does not have: the index of a sum, and the
   * numbers pi and e.
   */
  isMinor: boolean;
}

/** A symbol of the document with its first use. */
export interface DocumentSymbol extends SymbolUse {
  file: string;
}

/** What a command of the document means for the symbols. */
type MacroKind =
  /** One symbol, named like the command. */
  | 'symbol'
  /** No symbol at all, such as a function or a value. */
  | 'nothing'
  /** The formula in the definition counts, as if it was written here. */
  | 'formula'
  /** A command such as \vect{F}, which only changes how its argument looks. */
  | 'style'
  /** Its arguments count like normal parts of the formula. */
  | 'arguments';

/** The commands that a document defines. */
export type SymbolMacros = ReadonlyMap<string, { kind: MacroKind; definition: string }>;

const NO_MACROS: SymbolMacros = new Map();

const GREEK = (
  'alpha beta gamma Gamma delta Delta epsilon varepsilon zeta eta theta vartheta Theta iota kappa ' +
  'varkappa lambda Lambda mu nu xi Xi omicron pi varpi Pi rho varrho sigma varsigma Sigma tau ' +
  'upsilon Upsilon phi varphi Phi chi psi Psi omega Omega digamma'
).split(' ');
const GREEK_LETTERS = new Set(GREEK);
/** Letters that are commands and not Greek. */
const OTHER_LETTERS = new Set(['ell', 'hbar', 'imath', 'jmath', 'aleph', 'wp']);

/** Accents, with the Unicode character that adds the accent. */
const ACCENTS: Readonly<Record<string, string>> = {
  dot: '\u0307',
  ddot: '\u0308',
  dddot: '\u20db',
  bar: '\u0304',
  overline: '\u0304',
  hat: '\u0302',
  widehat: '\u0302',
  tilde: '\u0303',
  widetilde: '\u0303',
  vec: '\u20d7',
  overrightarrow: '\u20d7',
  acute: '\u0301',
  grave: '\u0300',
  check: '\u030c',
  breve: '\u0306',
  mathring: '\u030a',
  underline: '\u0332',
  underbar: '\u0332',
};
/** Commands that give a letter another look, which often means another quantity. */
const STYLES =
  /^(?:mathbf|mathbfit|boldsymbol|bm|pmb|mathcal|mathscr|mathfrak|mathsf|mathtt|mathit|mathbb|symbf|symbfit|symit|symcal|symsf)$/;
/** Upright letters. Alone they are words, units or the d of an integral. */
const UPRIGHT = /^(?:mathrm|symup|mathup|symrm)$/;
/** Commands with normal text. */
const TEXT =
  /^(?:text(?:rm|bf|it|sf|tt|normal|md|up|sl|sc)?|mbox|hbox|fbox|intertext|shortintertext|tag\*?|footnote|parbox)$/;
/** Commands whose first argument is a name, a size or a color. */
const RAW =
  /^(?:label|[a-zA-Z]*ref|[a-zA-Z]*cite[a-zA-Z]*|url|hspace\*?|vspace\*?|hskip|kern|mkern|mspace|color|textcolor|colorbox|setlength|operatorname\*?|end|phantom|hphantom|vphantom|includegraphics)$/;
/** Numbers and units: nothing in them is a symbol. */
const QUANTITIES =
  /^(?:SI|si|qty|unit|num|ang|SIrange|SIlist|qtyrange|qtylist|numrange|numlist|ce|pu)$/;
/** Operators with an index below them. */
const SUMS =
  /^(?:sum|prod|coprod|bigcup|bigcap|bigoplus|bigotimes|bigodot|bigvee|bigwedge|biguplus)$/;
/** Commands that only change how a subscript looks. */
const PLAIN_IN_SUBSCRIPT =
  /\\(?:mathrm|mathup|symup|mathit|mathnormal|operatorname|text(?:rm|it|normal|up|sf)?|mbox|rm|it)(?![a-zA-Z])\s*/g;

const MATH_ENVIRONMENT =
  /^(?:math|displaymath|equation|align|gather|multline|eqnarray|flalign|alignat|dmath|IEEEeqnarray)\*?$/;
const blank = (code: string) => code.replace(/[^\n]/g, ' ');

/**
 * Replaces comments, code listings, links and the definitions of commands with spaces, so that all
 * positions stay the same.
 */
export function maskHidden(text: string): string {
  let masked = text.replace(
    /\\begin\s*\{((?:verbatim|Verbatim|lstlisting|minted|comment|filecontents)\*?)\}[\s\S]*?(?:\\end\s*\{\1\}|$)|\\(?:verb\*?|lstinline)([^a-zA-Z\s*{[])[^\n]*?\2|\\[\s\S]|%[^\n]*/g,
    (code) => (code.length === 2 && code[0] === '\\' ? code : blank(code)),
  );
  // The entries of nomencl name a symbol, but do not use it.
  for (const { name, from, to, args } of findCommands(
    masked,
    new RegExp(
      `${DEFINITIONS.source}|^(?:DeclareMathOperator\\*?|nomenclature|url|path|nolinkurl|href)$`,
    ),
  )) {
    const end = name === 'href' ? (args[0]?.to ?? to) : to;
    masked = masked.slice(0, from) + blank(masked.slice(from, end)) + masked.slice(end);
  }
  return masked;
}

/** Finds the formulas of a text whose comments and listings are masked. */
function findFormulas(text: string, from: number): Range[] {
  const found: Range[] = [];
  const special = /\\[([]|\\begin\s*\{([a-zA-Z]+\*?)\}|\\ensuremath\s*\{|\\[\s\S]|\$\$?/g;
  special.lastIndex = from;
  for (let match = special.exec(text); match; match = special.exec(text)) {
    const start = special.lastIndex;
    const [code, environment] = match;
    let end: number | null = null;
    if (code[0] === '$') end = closingDollar(text, start, code);
    else if (code === '\\(' || code === '\\[') {
      end = text.indexOf(code === '\\(' ? '\\)' : '\\]', start);
    } else if (code.endsWith('{')) end = groupEnd(text, start);
    else if (environment && MATH_ENVIRONMENT.test(environment)) {
      end = text.indexOf(`\\end{${environment}}`, start);
    }
    if (end === null || end === -1) continue;
    const columns = /^(?:alignat|IEEEeqnarray)/.test(environment ?? '')
      ? (/^\s*\{[^{}]*\}/.exec(text.slice(start, end))?.[0].length ?? 0)
      : 0;
    found.push({ from: start + columns, to: end });
    special.lastIndex = end + (code[0] === '$' ? code.length : 1);
  }
  return found;
}

/** The $ that ends a formula. One in \text{...} belongs to the text. */
function closingDollar(text: string, from: number, mark: string): number | null {
  let braces = 0;
  for (let at = from; at < text.length; at++) {
    const char = text[at];
    if (char === '\\') at++;
    else if (char === '{') braces++;
    else if (char === '}') braces--;
    else if (braces === 0 && text.startsWith(mark, at)) return at;
    // A formula has no empty lines. This $ is a mistake, or it is being typed now.
    else if (char === '\n' && /^\n[ \t\r]*\n/.test(text.slice(at, at + 200))) return null;
  }
  return null;
}

/** Writes a Greek letter as its command. */
function letterKey(char: string): string {
  const command = /[\u0370-\u03ff]/.test(char) ? characterCode(char)?.math : undefined;
  return command && /^\\[a-zA-Z]+$/.test(command) ? command : char;
}

/** Joins parts of a formula. A letter after a command needs a space. */
const joinTokens = (tokens: readonly string[]) =>
  tokens.reduce(
    (code, token) => code + (/\\[a-zA-Z]+$/.test(code) && /^\p{L}/u.test(token) ? ' ' : '') + token,
    '',
  );

/** Writes a subscript in one way, without the braces around it. */
function subscriptKey(code: string): string {
  const plain = code.replace(PLAIN_IN_SUBSCRIPT, '').replace(/\\[,;:! ]|[~$]/g, '');
  const kept: string[] = [];
  const isKept: boolean[] = [];
  for (const token of plain.match(/\\[a-zA-Z]+|\\[\s\S]|[^\s]/gu) ?? []) {
    if (token === '{') {
      // Other braces do not change what the reader sees.
      isKept.push(/^(?:[_^]|\\[a-zA-Z]+)$/.test(kept.at(-1) ?? ''));
      if (!isKept.at(-1)) continue;
    } else if (token === '}' && !isKept.pop()) continue;
    kept.push(letterKey(token));
  }
  // x_{i+1} is the next one of the same x_i.
  const index = /^([a-zA-Z])[+\-−][a-zA-Z\d]+$/.exec(kept.join(''));
  return index ? index[1]! : joinTokens(kept);
}

/** A symbol that was read, with the powers after it, which can have symbols too. */
interface ReadSymbol extends SymbolUse {
  /** Position after the powers. */
  end: number;
  powers: Range[];
}

/** Reads one formula after the other. */
class FormulaReader {
  readonly uses: SymbolUse[] = [];
  /** Letters that count something in the whole document. */
  readonly indices = new Set<string>();
  readonly #text: string;
  readonly #macros: SymbolMacros;
  /** The indices of the sums in this formula. */
  #own = new Set<string>();
  #hasIntegral = false;

  constructor(text: string, macros: SymbolMacros) {
    this.#text = text;
    this.#macros = macros;
  }

  /** Reads one complete formula. */
  readFormula(range: Range): void {
    const first = this.uses.length;
    this.#own = new Set();
    this.#hasIntegral = false;
    this.#read(range);
    for (const use of this.uses.slice(first)) if (this.#own.has(use.key)) use.isMinor = true;
  }

  /** The symbol that is the complete text, or null if there is more, or something else. */
  readWhole(): ReadSymbol | null {
    const { length } = this.#text;
    const symbol = this.#symbol(this.#skipSpaces(0, length), length);
    return symbol && this.#skipSpaces(symbol.end, length) === length ? symbol : null;
  }

  #skipSpaces(from: number, limit: number): number {
    let at = from;
    while (at < limit && /[\s~]/.test(this.#text[at]!)) at++;
    return at;
  }

  /** The name of the command at a position. */
  #command(at: number): string | null {
    return /^\\([a-zA-Z]+\*?)/.exec(this.#text.slice(at, at + 60))?.[1] ?? null;
  }

  /** Reads what belongs to a command, "_" or "^": a group, a command with its group, or a letter. */
  #argument(from: number, limit: number): { inner: Range; to: number } | null {
    const at = this.#skipSpaces(from, limit);
    if (at >= limit) return null;
    if (this.#text[at] === '{') {
      const end = groupEnd(this.#text, at + 1, '}', limit);
      return end === null ? null : { inner: { from: at + 1, to: end }, to: end + 1 };
    }
    if (this.#text[at] !== '\\') return { inner: { from: at, to: at + 1 }, to: at + 1 };
    const name = this.#command(at);
    let to = at + 1 + (name?.length ?? 1);
    // For example _\mathrm{max}.
    if (name && this.#text[this.#skipSpaces(to, limit)] === '{' && !GREEK_LETTERS.has(name)) {
      to = this.#argument(to, limit)?.to ?? to;
    }
    return { inner: { from: at, to }, to };
  }

  /** The symbol that fills a range, with its subscript. */
  #only({ from, to }: Range): ReadSymbol | null {
    const symbol = this.#symbol(this.#skipSpaces(from, to), to);
    return symbol && symbol.powers.length === 0 && this.#skipSpaces(symbol.end, to) === to
      ? symbol
      : null;
  }

  /** Reads a letter with everything that belongs to it, except for subscripts and powers. */
  #letter(at: number, limit: number): { key: string; to: number } | null {
    const char = String.fromCodePoint(this.#text.codePointAt(at) ?? 0);
    if (at >= limit) return null;
    if (/\p{L}/u.test(char)) return { key: letterKey(char), to: at + char.length };
    if (char === '{') {
      // Braces around one letter, as in {F}_x.
      const group = this.#argument(at, limit);
      const inner = group && this.#only(group.inner);
      const isBase = group && this.#text[this.#skipSpaces(group.to, limit)] === '_';
      return inner && isBase && !inner.key.includes('_') ? { key: inner.key, to: group.to } : null;
    }
    const name = char === '\\' ? this.#command(at) : null;
    if (!name) return null;
    const to = at + 1 + name.length;
    const macro = this.#macros.get(name);
    if (macro?.kind === 'symbol') return { key: `\\${name}`, to };
    if (GREEK_LETTERS.has(name) || OTHER_LETTERS.has(name)) {
      // A difference such as \Delta T is one quantity.
      const next = name === 'Delta' ? this.#letter(this.#skipSpaces(to, limit), limit) : null;
      return next
        ? { key: joinTokens([`\\${name}`, next.key]), to: next.to }
        : { key: `\\${name}`, to };
    }
    if (UPRIGHT.test(name)) {
      const argument = this.#argument(to, limit);
      const word = argument && this.#text.slice(argument.inner.from, argument.inner.to).trim();
      // A name such as Re_D. Without a subscript it is a word, a unit or the d of an integral.
      const isNamed =
        argument &&
        /^\p{L}+$/u.test(word!) &&
        this.#text[this.#skipSpaces(argument.to, limit)] === '_';
      return isNamed ? { key: `\\${name}{${word}}`, to: argument.to } : null;
    }
    if (!(name in ACCENTS) && !STYLES.test(name) && macro?.kind !== 'style') return null;
    const argument = this.#argument(to, limit);
    if (!argument) return null;
    const code = this.#text.slice(argument.inner.from, argument.inner.to).trim();
    // The sets of numbers have the same meaning everywhere.
    if (name === 'mathbb' && /^[RNZQC]$/.test(code)) return null;
    const inner = this.#only(argument.inner);
    const key = inner?.key ?? (name === 'mathit' && /^\p{L}+$/u.test(code) ? code : null);
    return key === null ? null : { key: `\\${name}{${key}}`, to: argument.to };
  }

  /** Reads a symbol with its subscript and its powers. */
  #symbol(from: number, limit: number): ReadSymbol | null {
    const letter = this.#letter(from, limit);
    if (!letter) return null;
    let subscript = '';
    let code = this.#text.slice(from, letter.to);
    const powers: Range[] = [];
    let end = letter.to;
    for (;;) {
      const at = this.#skipSpaces(end, limit);
      const mark = at < limit ? this.#text[at] : '';
      if (mark === "'") {
        end = at + 1;
        continue;
      }
      if (mark !== '_' && mark !== '^') break;
      const argument = this.#argument(at + 1, limit);
      if (!argument) break;
      if (mark === '^') powers.push(argument.inner);
      else {
        subscript = subscriptKey(this.#text.slice(argument.inner.from, argument.inner.to));
        if (subscript) code += `_${this.#text.slice(at + 1, argument.to).trim()}`;
      }
      end = argument.to;
    }
    const isSingle = /^(?:\\[a-zA-Z]+|[^\\])$/u.test(subscript);
    const key = letter.key + (subscript && (isSingle ? `_${subscript}` : `_{${subscript}}`));
    if (/^[ij\d,]+$/.test(subscript)) {
      for (const index of subscript.match(/[ij]/g) ?? []) this.indices.add(index);
    }
    return {
      key,
      code: code.replace(/\s+/g, ' ').trim(),
      from,
      to: end,
      end,
      powers,
      isMinor: key === '\\pi',
    };
  }

  /** True if the letter d at a position is the one of dx. */
  #isDifferential(at: number, range: Range, isDerivative: boolean): boolean {
    const text = this.#text;
    if (text[at] !== 'd') return false;
    const follows = this.#skipSpaces(at + 1, range.to);
    const isBeforeLetter = this.#letter(follows, range.to) !== null;
    if (isDerivative && (isBeforeLetter || text.slice(range.from, at).trim() === '')) return true;
    if (!isBeforeLetter) return false;
    // "bdh" is a product, "f dx" is not.
    const isAfterLetter = at > range.from && /[a-zA-Z]/.test(text[at - 1]!);
    return this.#hasIntegral || (follows === at + 1 && !isAfterLetter);
  }

  /**
   * Finds the symbols of a part of a formula.
   *
   * @param isDerivative True in both parts of a fraction such as dy/dx.
   */
  #read(range: Range, isDerivative = false): void {
    const text = this.#text;
    const { to: limit } = range;
    let at = range.from;
    while (at < limit) {
      const char = text[at]!;
      if (/\s/.test(char)) {
        at++;
        continue;
      }
      if (this.#isDifferential(at, range, isDerivative)) {
        at++;
        continue;
      }
      const symbol = this.#symbol(at, limit);
      if (symbol) {
        this.#add(symbol);
        at = symbol.end;
      } else if (char === '\\') at = this.#readCommand(at, limit);
      else if (char === '{') {
        const end = groupEnd(text, at + 1, '}', limit) ?? limit;
        this.#read({ from: at + 1, to: end });
        at = end + 1;
      } else if (char === '^' || char === '_') {
        // Of a sum or a bracket. Each part is read alone, so that "^n_k" is not n_k.
        const argument = this.#argument(at + 1, limit);
        const isTransposed =
          char === '^' &&
          argument &&
          text.slice(argument.inner.from, argument.inner.to).trim() === 'T';
        if (argument && !isTransposed) this.#read(argument.inner);
        at = argument?.to ?? at + 1;
      } else at++;
    }
  }

  #add(symbol: ReadSymbol): void {
    const { key, code, from, to, powers } = symbol;
    const powerOf = (range: Range) => this.#text.slice(range.from, range.to).trim();
    // Euler's number. An e with a square is a quantity.
    const isNumber = key === 'e' && powers.some((range) => !/^-?\d+$/.test(powerOf(range)));
    this.uses.push({ key, code, from, to, isMinor: symbol.isMinor || isNumber });
    for (const range of powers) {
      // The transpose of a matrix.
      if (key === 'e' || powerOf(range) !== 'T') this.#read(range);
    }
  }

  /** Reads a command that is not a symbol. Returns the position after it. */
  #readCommand(at: number, limit: number): number {
    const text = this.#text;
    const name = this.#command(at);
    if (!name) {
      // The space after a line, as in \\[2pt], is not part of the formula.
      const line = /^\\\\\*?(?:\s*\[[^\]]*\])?/.exec(text.slice(at, limit));
      return at + (line?.[0].length ?? 2);
    }
    const to = at + 1 + name.length;
    const skipOptions = (from: number) =>
      from + (/^\s*\[[^\]]*\]/.exec(text.slice(from, limit))?.[0].length ?? 0);
    const macro = this.#macros.get(name);
    if (macro?.kind === 'nothing') return to;
    if (macro?.kind === 'formula') {
      const inner = new FormulaReader(macro.definition, this.#macros);
      inner.readFormula({ from: 0, to: macro.definition.length });
      for (const { key, code, isMinor } of inner.uses) {
        this.uses.push({ key, code, isMinor, from: at, to });
      }
      return to;
    }
    if (name === 'begin') {
      const start = /^\s*\{([^{}]*)\}/.exec(text.slice(to, limit));
      const end = skipOptions(to + (start?.[0].length ?? 0));
      const hasColumns = /^(?:array|tabular|alignedat|subarray)/.test(start?.[1] ?? '');
      return hasColumns ? (this.#argument(end, limit)?.to ?? end) : end;
    }
    if (QUANTITIES.test(name)) {
      let end = skipOptions(to);
      while (text[this.#skipSpaces(end, limit)] === '{') {
        const argument = this.#argument(end, limit);
        if (!argument) break;
        end = argument.to;
      }
      return end;
    }
    if (TEXT.test(name) || UPRIGHT.test(name) || RAW.test(name)) {
      const argument = this.#argument(skipOptions(to), limit);
      if (!argument) return to;
      if (TEXT.test(name)) {
        const inside = text.slice(0, argument.inner.to);
        for (const formula of findFormulas(inside, argument.inner.from)) this.#read(formula);
      }
      return argument.to;
    }
    if (/^mathbb$/.test(name)) return this.#argument(to, limit)?.to ?? to;
    if (/^i+nt|^oint/.test(name)) this.#hasIntegral = true;
    if (/^[dtc]?frac$/.test(name)) {
      const above = this.#argument(to, limit);
      const below = above && this.#argument(above.to, limit);
      if (!below) return to;
      const startsWithD = ({ inner }: { inner: Range }) =>
        /^\s*d(?![a-zA-Z]{2})/.test(text.slice(inner.from, inner.to));
      const lower = this.#skipSpaces(below.inner.from, below.inner.to) + 1;
      // d/2 is half a diameter, d/dx is not.
      const isDerivative =
        startsWithD(above) &&
        startsWithD(below) &&
        this.#letter(this.#skipSpaces(lower, below.inner.to), below.inner.to) !== null;
      this.#read(above.inner, isDerivative);
      this.#read(below.inner, isDerivative);
      return below.to;
    }
    if (SUMS.test(name)) this.#readIndex(to, limit);
    return to;
  }

  /** Remembers what a sum counts with, as in \sum_{i=1}^{n}. */
  #readIndex(from: number, limit: number): void {
    const rest = this.#text.slice(from, limit);
    const start =
      /^\s*(?:\\(?:no)?limits(?![a-zA-Z]))?\s*(?:\^\s*(?:\{[^{}]*\}|[^\\{]|\\[a-zA-Z]+)\s*)?_/;
    const mark = start.exec(rest);
    const argument = mark && this.#argument(from + mark[0].length, limit);
    if (!argument) return;
    const code = this.#text.slice(argument.inner.from, argument.inner.to);
    const [head = ''] = code.split(/=|<|>|≤|∈|\\(?:in|leq?|geq?|neq?)(?![a-zA-Z])/);
    if (!/^\s*[a-zA-Z](?:\s*,\s*[a-zA-Z])*\s*$/.test(head)) return;
    for (const letter of head.match(/[a-zA-Z]/g) ?? []) {
      this.#own.add(letter);
      if (/[i-n]/.test(letter)) this.indices.add(letter);
    }
  }
}

/** The commands that a document defines, without how they are to be read. */
function findDefinitions(text: string): { name: string; args: number; definition: string }[] {
  const names = new RegExp(`${DEFINITIONS.source}|^DeclareMathOperator\\*?$`);
  return findCommands(text, names).flatMap((command) => {
    if (/environment/.test(command.name)) return [];
    const isOperator = command.name.startsWith('DeclareMathOperator');
    const start = command.from + 1 + command.name.length;
    const head = /^\s*\{?\s*\\([a-zA-Z]+)\s*\}?((?:\s*#\d)*)/.exec(text.slice(start, start + 200));
    const body = command.args.at(-1);
    if (!head || !body) return [];
    const { optional } = command;
    const count = optional ? Number(text.slice(optional.from, optional.to)) : 0;
    // \NewDocumentCommand{\x}{m m}{...} lists its arguments, \def\x#1#2{...} counts them.
    const isDocumented = command.name.includes('Document') && command.args.length >= 2;
    const list = isDocumented ? command.args.at(-2)! : null;
    const args = list ? text.slice(list.from, list.to).trim().length : count || head[2]!.length;
    const definition = isOperator ? '' : text.slice(body.from, body.to);
    return [{ name: head[1]!, args, definition }];
  });
}

/** Reads what the own commands of a document mean for its symbols. */
export function readSymbolMacros(texts: readonly string[]): SymbolMacros {
  const macros = new Map<string, { kind: MacroKind; definition: string }>();
  // A definition can use the ones before it.
  for (const { name, args, definition: written } of texts.flatMap(findDefinitions)) {
    const definition = written
      .replace(/%.*\n?|\\(?:xspace|ensuremath)(?![a-zA-Z])/g, '')
      .trim()
      .replace(/^\{([^{}]*)\}$/, '$1');
    macros.set(name, { kind: kindOf(definition, args, macros), definition });
  }
  return macros;
}

function kindOf(definition: string, args: number, macros: SymbolMacros): MacroKind {
  if (args > 0) {
    const rest = definition
      .replace(/\\([a-zA-Z]+)/g, (code, name: string) =>
        name in ACCENTS || STYLES.test(name) || macros.get(name)?.kind === 'style' ? '' : code,
      )
      .replace(/[{}\s]/g, '');
    return args === 1 && rest === '#1' ? 'style' : 'arguments';
  }
  // A name such as Re, but not the d of an integral or a unit.
  const word =
    /^\\(?:mathrm|mathup|symup|text(?:rm|normal|up)?|mathit)\s*\{\s*(\p{L}+)\s*\}$/u.exec(
      definition,
    )?.[1];
  if (word) return /^[dD]$/.test(word) || unitCommands(word) !== null ? 'nothing' : 'symbol';
  if (/\\(?:SI|si|qty|unit|num|ang)(?![a-zA-Z])/.test(definition)) return 'nothing';
  const formula = definition.replace(/^\$([^$]*)\$$/, '$1');
  const reader = new FormulaReader(formula, macros);
  if (reader.readWhole()) return 'symbol';
  reader.readFormula({ from: 0, to: formula.length });
  return reader.uses.length > 0 ? 'formula' : 'nothing';
}

/** Finds all uses of symbols in one text, in its order, without those of the settings. */
function readText(text: string, macros: SymbolMacros): FormulaReader {
  const masked = maskHidden(text);
  const reader = new FormulaReader(masked, macros);
  for (const range of findFormulas(masked, preambleOf(masked)?.to ?? 0)) reader.readFormula(range);
  return reader;
}

/** The keys of the symbols in a cell of a table, which is a formula or only a letter. */
export function symbolsOfCell(code: string, macros: SymbolMacros = NO_MACROS): string[] {
  const { uses } = readText(code, macros);
  if (uses.length > 0) return [...new Set(uses.map(({ key }) => key))];
  const alone = /[$]|\\\(/.test(code) ? null : new FormulaReader(code, macros).readWhole();
  return alone ? [alone.key] : [];
}

/**
 * Lists the symbols of a document in the order of their first use.
 *
 * @param sources All files with the text of the shown version.
 * @param without Parts that do not count, such as the list of symbols itself.
 */
export function findSymbols(
  sources: readonly { file: string; text: string }[],
  macros: SymbolMacros = readSymbolMacros(sources.map(({ text }) => text)),
  without: { file: string; ranges: readonly Range[] } | null = null,
): DocumentSymbol[] {
  const found = new Map<string, DocumentSymbol>();
  const indices = new Set<string>();
  for (const { file, text } of sources) {
    const { uses, indices: own } = readText(text, macros);
    for (const index of own) indices.add(index);
    const hidden = without?.file === file ? without.ranges : [];
    for (const use of uses) {
      if (hidden.some(({ from, to }) => from <= use.from && use.to <= to)) continue;
      const known = found.get(use.key);
      if (!known) found.set(use.key, { ...use, file });
      // One place that is certain is enough.
      else if (known.isMinor && !use.isMinor) found.set(use.key, { ...known, isMinor: false });
    }
  }
  return [...found.values()].map((symbol) =>
    indices.has(symbol.key) ? { ...symbol, isMinor: true } : symbol,
  );
}

/** The signs of the Greek letters. */
const SIGNS = new Map(
  [...'αβγδϵεζηθϑικλμνξοπϖρϱσςτυϕφχψωΓΔΘΛΞΠΣΥΦΨΩℓℏ'].map((sign) => [
    characterCode(sign)?.math ?? '',
    sign,
  ]),
);

/** The symbol as plain text, for example "σ_max" or "ṁ". */
export function symbolName(key: string): string {
  let name = key;
  // From the inside out: an accent can be on a letter with another one.
  for (let isChanging = true; isChanging;) {
    const next = name.replace(/\\([a-zA-Z]+)\{([^{}]*)\}/g, (_code, command: string, inner) => {
      const letter = SIGNS.get(inner as string) ?? (inner as string);
      return letter[0] + (ACCENTS[command] ?? '') + letter.slice(1);
    });
    isChanging = next !== name;
    name = next;
  }
  return name
    .replace(/\\[a-zA-Z]+/g, (command) => SIGNS.get(command) ?? command)
    .replace(/(?<=Δ)\s+/g, '')
    .replace(/[{}]/g, '')
    .normalize('NFC');
}

/** What decides about the place of a symbol in the list. */
function orderOf(
  key: string,
): [group: number, letter: number | string, isSmall: number, rest: string] {
  const cut = key.search(/_/);
  const base = cut === -1 ? key : key.slice(0, cut);
  const isStyle = (name: string) => name in ACCENTS || STYLES.test(name) || UPRIGHT.test(name);
  const letters = base
    .replace(/\\([a-zA-Z]+)(?=\{)/g, (code, name: string) => (isStyle(name) ? '' : code))
    .replace(/[{}\s]/g, '');
  const greek = GREEK.indexOf(/^\\([a-zA-Z]+)/.exec(letters)?.[1] ?? '');
  const rest = cut === -1 ? '' : key.slice(cut + 1).replace(/[{}]/g, '');
  if (greek !== -1) return [1, greek, 0, rest];
  const first = letters.replace(/^\\/, '');
  return [0, first.toLowerCase(), first[0] === first[0]?.toUpperCase() ? 0 : 1, rest];
}

/** Sorts symbols: Latin letters and names first, then Greek ones. */
export function compareSymbols(a: string, b: string): number {
  const [first, second] = [orderOf(a), orderOf(b)];
  return (
    first[0] - second[0] ||
    (typeof first[1] === 'number'
      ? first[1] - (second[1] as number)
      : first[1].localeCompare(second[1] as string, 'en')) ||
    first[2] - second[2] ||
    first[3].localeCompare(second[3], 'en', { numeric: true }) ||
    (a < b ? -1 : a > b ? 1 : 0)
  );
}
