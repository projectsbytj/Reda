/**
 * Translates units between the way people write them, such as "N/mm²", and the commands of
 * the LaTeX package siunitx.
 */

const PREFIXES: Record<string, string> = {
  G: '\\giga',
  M: '\\mega',
  k: '\\kilo',
  h: '\\hecto',
  d: '\\deci',
  c: '\\centi',
  m: '\\milli',
  µ: '\\micro',
  n: '\\nano',
  p: '\\pico',
};

/** Units that can have a prefix. */
const UNITS: Record<string, string> = {
  m: '\\metre',
  g: '\\gram',
  s: '\\second',
  A: '\\ampere',
  K: '\\kelvin',
  mol: '\\mole',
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
  Ω: '\\ohm',
  L: '\\litre',
  eV: '\\electronvolt',
  rad: '\\radian',
};

/** Units without one. Those of UNITS come first, so "h" is an hour and "min" a minute. */
const WHOLE_UNITS: Record<string, string> = {
  min: '\\minute',
  h: '\\hour',
  d: '\\day',
  t: '\\tonne',
  '°': '\\degree',
  '°C': '\\degreeCelsius',
  '%': '\\percent',
  dB: '\\decibel',
};

const SYMBOLS = new Map<string, string>([
  ...Object.entries(PREFIXES).map(([symbol, name]) => [name, symbol] as const),
  ...Object.entries({ ...UNITS, ...WHOLE_UNITS }).map(([symbol, name]) => [name, symbol] as const),
  ['\\meter', 'm'],
  ['\\liter', 'L'],
  ['\\celsius', '°C'],
]);

/** One unit with its power, as in "mm²". */
const PART = /^([\p{L}°%]+?)(?:\^?([-−]?\d+)|([²³]))?$/u;

/** Returns the commands of a single unit, or null if it is not known. */
function commandsOf(symbol: string): string | null {
  const whole = UNITS[symbol] ?? WHOLE_UNITS[symbol];
  if (whole) return whole;
  const prefix = PREFIXES[symbol[0] ?? ''];
  const unit = UNITS[symbol.slice(1)];
  return prefix && unit ? prefix + unit : null;
}

/** Writes characters that look the same in one way: the micro sign, ohm and the times dot. */
const normalize = (unit: string) =>
  unit
    .trim()
    .replaceAll('μ', 'µ')
    .replaceAll('\u2126', 'Ω')
    // People write the litre in both ways.
    .replace(/(?<![\p{L}])([mµ]?)l(?![\p{L}])/gu, '$1L')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s*[·⋅*.]\s*|\s+/g, ' ');

/**
 * Writes a unit for siunitx.
 *
 * @returns Null if a part of it is not known.
 */
export function unitCommands(unit: string): string | null {
  let code = '';
  for (const [, divider, part] of normalize(unit).matchAll(/(^|[ /])([^ /]*)/g)) {
    const match = PART.exec(part!);
    const command = match && commandsOf(match[1]!);
    if (!command) return null;
    const power =
      match[3] === '²' ? 2 : match[3] === '³' ? 3 : Number((match[2] ?? '1').replace('−', '-'));
    code += (divider === '/' ? '\\per' : '') + command;
    if (power === 2) code += '\\squared';
    else if (power === 3) code += '\\cubed';
    else if (power !== 1) code += `\\tothe{${power}}`;
  }
  return code;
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
      const symbol = SYMBOLS.get(token) ?? token.replace(/^\\/, '').replaceAll('.', ' ');
      if (!isOpen) unit += divider || (unit === '' ? '' : ' ');
      unit += symbol;
      divider = '';
      isOpen = Object.values(PREFIXES).includes(token);
    }
  }
  return unit;
}
