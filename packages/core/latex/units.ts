/**
 * Translates units between the way people write them, such as "N/mm²", and the commands of
 * the LaTeX package siunitx. This is the only list of units: the values of a report, the
 * quantities in the text (quantities.ts) and the fields where a unit is typed all use it.
 */

const PREFIXES: Record<string, string> = {
  T: '\\tera',
  G: '\\giga',
  M: '\\mega',
  k: '\\kilo',
  h: '\\hecto',
  da: '\\deca',
  d: '\\deci',
  c: '\\centi',
  m: '\\milli',
  µ: '\\micro',
  n: '\\nano',
  p: '\\pico',
  f: '\\femto',
  Ki: '\\kibi',
  Mi: '\\mebi',
  Gi: '\\gibi',
  Ti: '\\tebi',
};

/**
 * Prefixes that Reda reads, but does not write for a typed unit: "as" and "PC" are nearly always
 * words and not attoseconds and petacoulombs.
 */
const RARE_PREFIXES: Record<string, string> = {
  a: '\\atto',
  z: '\\zepto',
  y: '\\yocto',
  P: '\\peta',
  E: '\\exa',
  Z: '\\zetta',
  Y: '\\yotta',
};

/** Units that can have a prefix. */
const UNITS: Record<string, string> = {
  m: '\\metre',
  g: '\\gram',
  s: '\\second',
  A: '\\ampere',
  K: '\\kelvin',
  mol: '\\mole',
  cd: '\\candela',
  N: '\\newton',
  Pa: '\\pascal',
  J: '\\joule',
  W: '\\watt',
  V: '\\volt',
  Hz: '\\hertz',
  C: '\\coulomb',
  F: '\\farad',
  H: '\\henry',
  T: '\\tesla',
  Wb: '\\weber',
  Ω: '\\ohm',
  S: '\\siemens',
  L: '\\litre',
  eV: '\\electronvolt',
  rad: '\\radian',
  lm: '\\lumen',
  lx: '\\lux',
  Bq: '\\becquerel',
  Gy: '\\gray',
  Sv: '\\sievert',
  kat: '\\katal',
  Da: '\\dalton',
  bar: '\\bar',
  bit: '\\bit',
  B: '\\byte',
};

/** Units without one. Those of UNITS come first, so "h" is an hour and "min" a minute. */
const WHOLE_UNITS: Record<string, string> = {
  min: '\\minute',
  h: '\\hour',
  d: '\\day',
  t: '\\tonne',
  '°': '\\degree',
  '°C': '\\degreeCelsius',
  '′': '\\arcminute',
  '″': '\\arcsecond',
  '%': '\\percent',
  dB: '\\decibel',
  sr: '\\steradian',
  ha: '\\hectare',
  au: '\\astronomicalunit',
  mmHg: '\\mmHg',
  // The PDF has a space in "kW h", but not in the unit that everybody writes as one word.
  kWh: '\\kWh',
};

/**
 * Short names that siunitx has for units with a prefix, such as \kg. In front of each group is
 * the unit that they belong to.
 */
const SHORT_NAMES = [
  ['A', 'A pA nA uA mA kA'],
  ['Hz', 'Hz mHz kHz MHz GHz THz'],
  ['mol', 'mol fmol pmol nmol umol mmol kmol'],
  ['V', 'V pV nV uV mV kV'],
  ['g', 'g fg pg ng ug mg kg'],
  ['W', 'W uW mW kW MW GW'],
  ['J', 'J uJ mJ kJ'],
  ['eV', 'eV meV keV MeV GeV TeV'],
  ['m', 'm pm nm um mm cm dm km'],
  ['K', 'K'],
  ['F', 'F fF pF nF uF'],
  ['H', 'H mH uH'],
  ['N', 'N mN kN MN'],
  ['Pa', 'Pa kPa MPa GPa'],
  ['s', 's as fs ps ns us ms'],
  ['L', 'L hL mL uL l hl ml ul'],
  ['Ω', 'mohm kohm Mohm'],
].flatMap(([unit, names]) =>
  names!.split(' ').map((name): [string, { prefix: string; unit: string }] => {
    const prefix = name.slice(0, name.length - (unit === 'Ω' ? 3 : unit!.length));
    return [`\\${name}`, { prefix: prefix.replace('u', 'µ'), unit: UNITS[unit!]! }];
  }),
);

/** Other names of units. A document that defines the unit again changes these too. */
const OTHER_NAMES = new Map<string, { prefix: string; unit: string }>([
  ...SHORT_NAMES,
  ['\\meter', { prefix: '', unit: '\\metre' }],
  ['\\liter', { prefix: '', unit: '\\litre' }],
  ['\\kilogram', { prefix: 'k', unit: '\\gram' }],
  ['\\celsius', { prefix: '', unit: '\\degreeCelsius' }],
  ['\\decibel', { prefix: 'd', unit: '\\bel' }],
  ['\\dB', { prefix: 'd', unit: '\\bel' }],
]);

/** What the PDF shows for each command that is a unit. */
const SYMBOLS = new Map<string, string>([
  ...Object.entries({ ...UNITS, ...WHOLE_UNITS }).map(([symbol, name]) => [name, symbol] as const),
  ['\\angstrom', 'Å'],
  ['\\atomicmassunit', 'u'],
  ['\\bel', 'B'],
  ['\\neper', 'Np'],
  ['\\knot', 'kn'],
]);

/** What the PDF shows for a command, or undefined if it is not a unit that Reda knows. */
function symbolOf(command: string, own: OwnUnits = {}): string | null | undefined {
  const name = command.slice(1);
  if (Object.hasOwn(own, name)) return own[name];
  const other = OTHER_NAMES.get(command);
  if (!other) {
    // This one is made of two units.
    const isChanged = command === '\\kWh' && ['watt', 'hour'].some((unit) => unit in own);
    return isChanged ? null : SYMBOLS.get(command);
  }
  const unit = symbolOf(other.unit, own);
  return unit && other.prefix + unit;
}

/** The same for each prefix. */
const PREFIX_SYMBOLS = new Map<string, string>([
  ...Object.entries({ ...PREFIXES, ...RARE_PREFIXES }).map(
    ([symbol, name]) => [name, symbol] as const,
  ),
  ['\\deka', 'da'],
]);

/** Two units that people write as one word, such as the "Nm" of a torque. */
const JOINED =
  /^(?:(\p{L}?N)(m|mm|cm|s)|(\p{L}?[WA])(h)|(\p{L}?V)(A)|(\p{L}?Pa)(s)|(\p{L}?W)(s))$/u;

/** One unit with its power, as in "mm²". */
const PART = /^([\p{L}°%′″]+?)(?:\^?([-−]?\d+)|([²³]))?$/u;

const SUPERSCRIPTS = '⁰¹²³⁴⁵⁶⁷⁸⁹';

/** Writes a whole number as small raised digits: "-2" is "⁻²". */
export const raised = (power: number | string): string =>
  String(power)
    .replace(/[-−]/, '⁻')
    .replace(/\d/g, (digit) => SUPERSCRIPTS[Number(digit)]!);

/** Units that a document defines itself: what the PDF shows for each name, null if unknown. */
export type OwnUnits = Readonly<Record<string, string | null>>;

/**
 * Returns the commands of a single unit, or null if it is not known.
 *
 * @param allowsRare True for a unit that someone typed as a unit, and not found in a sentence.
 */
function commandsOf(symbol: string, own: OwnUnits = {}, allowsRare = false): string | null {
  const defined = Object.entries(own).find(([, shown]) => shown === symbol)?.[0];
  if (defined) return `\\${defined}`;
  const whole = UNITS[symbol] ?? WHOLE_UNITS[symbol];
  if (whole) return own[whole.slice(1)] === null ? null : whole;
  for (const length of [1, 2]) {
    const prefix =
      PREFIXES[symbol.slice(0, length)] ??
      (allowsRare ? RARE_PREFIXES[symbol.slice(0, length)] : undefined);
    const unit = UNITS[symbol.slice(length)];
    if (prefix && unit && own[unit.slice(1)] !== null) return prefix + unit;
  }
  return null;
}

/** Writes characters that look the same in one way: the micro sign, ohm and the times dot. */
const normalize = (unit: string) =>
  unit
    .trim()
    .replaceAll('μ', 'µ')
    .replaceAll('\u2126', 'Ω')
    .replace(/℃|°\s+C(?!\p{L})/gu, '°C')
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g, (small) =>
      // The powers 2 and 3 can stay, and everything else becomes "^-1".
      /^[²³]$/.test(small)
        ? small
        : `^${[...small].map((char) => (char === '⁻' ? '-' : SUPERSCRIPTS.indexOf(char))).join('')}`,
    )
    .replace(/\^\s*[{(]\s*([-−+]?\d+)\s*[)}]/g, '^$1')
    .replaceAll('^+', '^')
    // People write the litre in both ways.
    .replace(/(?<![\p{L}])([mµch]?)l(?![\p{L}])/gu, '$1L')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s*\)/g, ')')
    .replace(/\(\s*/g, '(')
    .replace(/\s*[·⋅*.]\s*|\s+/g, ' ');

/** One unit of a product. The power is negative below the line. */
export interface UnitPart {
  /** The command, or for a unit that was read, what the PDF shows. */
  symbol: string;
  power: number;
}

/** A unit that somebody typed. */
export interface TypedUnit {
  parts: UnitPart[];
  /** How the units below the line are written: "m/s", "m s^-1", or null without any. */
  below: 'slash' | 'power' | null;
  /** False for something like "J/mol K", which can mean two things. */
  isClear: boolean;
}

/** Reads a typed unit such as "J/(kg K)", or returns null if a part of it is not known. */
export function parseUnit(unit: string, own: OwnUnits = {}, allowsRare = false): TypedUnit | null {
  const parts: UnitPart[] = [];
  let below: TypedUnit['below'] = null;
  let isClear = true;
  let isInBrackets = false;
  let hasSlash = false;
  let sign = 1;
  const text = normalize(unit).replace(/^1\/(?=.)/, '/');
  const token = /\/\(|[/ )]|[^/ ()]+/y;
  while (token.lastIndex < text.length) {
    const found = token.exec(text)?.[0];
    if (found === undefined) return null;
    if (found[0] === '/') {
      if (isInBrackets || sign < 0 || token.lastIndex === text.length) return null;
      hasSlash = true;
      sign = -1;
      isInBrackets = found === '/(';
    } else if (found === ')') {
      if (!isInBrackets) return null;
      isInBrackets = false;
      sign = 1;
    } else if (found === ' ') {
      if (!isInBrackets) sign = 1;
    } else {
      const match = PART.exec(found);
      if (!match) return null;
      const name = match[1]!;
      const joined = JOINED.exec(name)?.slice(1).filter(Boolean);
      const single = commandsOf(name, own, allowsRare);
      const commands = single ? [single] : (joined ?? []).map((part) => commandsOf(part, own));
      if (commands.length === 0 || commands.includes(null)) return null;
      const typed = match[3]
        ? SUPERSCRIPTS.indexOf(match[3])
        : Number((match[2] ?? '1').replace('−', '-'));
      if (typed === 0) return null;
      // Behind a slash without brackets, nobody knows whether this is still below the line.
      if (hasSlash && !isInBrackets && sign === 1) isClear = false;
      if (sign < 0 && !isInBrackets && commands.length > 1) isClear = false;
      if (sign < 0) below = 'slash';
      else if (typed < 0) below ??= 'power';
      for (const [index, command] of commands.entries()) {
        const power = index === commands.length - 1 ? typed : 1;
        parts.push({ symbol: command!, power: sign * power });
      }
      if (!isInBrackets) sign = 1;
    }
  }
  return parts.length === 0 || isInBrackets ? null : { parts, below, isClear };
}

/** Writes units as the commands of siunitx. */
export function writeUnit(parts: readonly UnitPart[]): string {
  return parts
    .map(({ symbol, power }) => {
      const size = Math.abs(power);
      const raise =
        size === 1 ? '' : size === 2 ? '\\squared' : size === 3 ? '\\cubed' : `\\tothe{${size}}`;
      return (power < 0 ? '\\per' : '') + symbol + raise;
    })
    .join('');
}

/**
 * Writes a unit for siunitx.
 *
 * @returns Null if a part of it is not known.
 */
export function unitCommands(unit: string): string | null {
  if (unit.trim() === '') return '';
  const typed = parseUnit(unit);
  return typed && writeUnit(typed.parts);
}

/** Reads the unit of a siunitx command the way people write it: "\milli\metre" is "mm". */
export function readUnit(code: string): string {
  let unit = '';
  /** True after a prefix, which belongs to the next unit. */
  let isOpen = false;
  let divider = '';
  for (const [token, power] of code.matchAll(/\\tothe\s*\{([^{}]*)\}|\\[a-zA-Z]+|[^\\\s]+/g)) {
    if (token === '\\per') divider = '/';
    else if (token === '\\squared') unit += '²';
    else if (token === '\\cubed') unit += '³';
    else if (power !== undefined) unit += `^${power}`;
    else {
      const prefix = PREFIX_SYMBOLS.get(token);
      const symbol = prefix ?? symbolOf(token) ?? token.replace(/^\\/, '').replaceAll('.', ' ');
      if (!isOpen) unit += divider || (unit === '' ? '' : ' ');
      unit += symbol;
      divider = '';
      isOpen = prefix !== undefined;
    }
  }
  return unit;
}

/**
 * Reads units that are written as commands only.
 *
 * @returns Null if anything is not known, so that nothing wrong is ever shown.
 */
export function readUnitParts(code: string, own: OwnUnits = {}): UnitPart[] | null {
  const parts: UnitPart[] = [];
  let sign = 1;
  let prefix = '';
  /** The power of the next unit, from a command such as \square before it. */
  let before: number | null = null;
  let hasPower = true;
  const token = /\s*\\([a-zA-Z]+)\s*(?:\{([^{}]*)\})?\s*/y;
  while (token.lastIndex < code.length) {
    const match = token.exec(code);
    if (!match) return null;
    const [, name, argument] = match;
    const command = `\\${name!}`;
    const isPowerCommand = name === 'tothe' || name === 'raiseto';
    if ((argument !== undefined) !== isPowerCommand) return null;
    const isOwn = Object.hasOwn(own, name!);
    const power = { square: 2, cubic: 3, squared: 2, cubed: 3 }[name!];
    const value = isPowerCommand
      ? /^\s*-?[1-9]\d?\s*$/.test(argument!)
        ? Number(argument)
        : null
      : (power ?? null);
    if (isOwn ? own[name!] === null : value === null && (isPowerCommand || power !== undefined))
      return null;
    if (!isOwn && value !== null) {
      // The PDF shows a power of 1 that is written down.
      if (value === 1) return null;
      if (name === 'square' || name === 'cubic' || name === 'raiseto') {
        if (prefix || before !== null) return null;
        before = value;
      } else {
        const last = parts.at(-1);
        if (!last || hasPower || prefix || before !== null) return null;
        last.power *= value;
        hasPower = true;
      }
      continue;
    }
    if (!isOwn && name === 'per') {
      if (prefix || before !== null || sign < 0) return null;
      sign = -1;
      continue;
    }
    const prefixSymbol = isOwn ? undefined : PREFIX_SYMBOLS.get(command);
    if (prefixSymbol) {
      if (prefix) return null;
      prefix = prefixSymbol;
      continue;
    }
    const symbol = symbolOf(command, own);
    if (!symbol) return null;
    parts.push({ symbol: prefix + symbol, power: sign * (before ?? 1) });
    hasPower = before !== null;
    sign = 1;
    prefix = '';
    before = null;
  }
  return parts.length === 0 || sign < 0 || prefix || before !== null ? null : parts;
}

/** Units that are offered while someone types one. */
export const COMMON_UNITS: readonly string[] = (
  'mm,cm,m,km,mm²,m²,mm³,m³,L,mL,g,kg,t,N,kN,N m,kN m,N/mm²,MPa,GPa,Pa,kPa,bar,kg/m³,kN/m²,' +
  's,ms,min,h,m/s,m/s²,km/h,Hz,kHz,MHz,rad/s,°C,K,°,%,J,kJ,kWh,W,kW,W/(m K),J/(kg K),V,mV,A,mA,' +
  'Ω,kΩ,µm,µF,mol,mol/L,dB'
).split(',');
