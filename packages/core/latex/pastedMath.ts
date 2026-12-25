/**
 * Decides which formulas of a web page can go into the document as they are.
 *
 * KaTeX, MathJax and Wikipedia keep the LaTeX source of a formula in the page. It comes from a
 * stranger, so only commands on a list are accepted: they draw signs, and cannot read files,
 * change other commands or load anything. Every other formula is only marked as missing.
 */

import { KNOWN_CHARACTERS, characterCode } from './characterTable.ts';

/** A formula that is safe, and what it needs. */
export interface PastedFormula {
  code: string;
  /** Packages without which it would not compile. */
  packages: ('amsmath' | 'amssymb')[];
}

const list = (names: string) => new Set(names.trim().split(/\s+/));

/** Commands of LaTeX itself. The signs of the character table are added below. */
const PLAIN = list(`
  frac sqrt over choose stackrel left right big Big bigg Bigg bigl bigr Bigl Bigr biggl biggr
  Biggl Biggr bigm Bigm displaystyle textstyle scriptstyle scriptscriptstyle limits nolimits
  mathrm mathbf mathit mathsf mathtt mathcal mathnormal hat widehat bar overline underline vec
  dot ddot tilde widetilde check breve acute grave mathring overbrace underbrace
  overrightarrow overleftarrow quad qquad sin cos tan cot sec csc sinh cosh tanh coth arcsin
  arccos arctan exp log ln lg lim limsup liminf max min sup inf det dim ker gcd deg arg hom Pr
  bmod pmod prime cdots ldots dots vdots ddots colon le ge ne to gets land lor lnot iff owns
  langle rangle lbrace rbrace lbrack rbrack lfloor rfloor lceil rceil vert Vert backslash
  imath jmath ell hbar partial nabla infty emptyset forall exists neg angle top bot surd
  bigtriangleup bigtriangledown triangleleft triangleright star ast circ bullet diamond dagger
  ddagger amalg wr sqcup sqcap uplus sqsubseteq sqsupseteq subseteq supseteq in ni notin cup cap
  simeq approx cong doteq propto models perp mid parallel bowtie smile frown vdash dashv
  Longrightarrow longrightarrow Longleftarrow longleftarrow longleftrightarrow mapsto longmapsto
  hookrightarrow hookleftarrow rightharpoonup rightharpoondown leftharpoonup leftharpoondown
  Uparrow Downarrow Updownarrow updownarrow nearrow searrow swarrow nwarrow coprod bigsqcup
  biguplus bigodot aleph wp Re Im hline phantom hphantom vphantom mathstrut strut not
`);
const AMSMATH = list(`
  text dfrac tfrac binom dbinom tbinom operatorname boldsymbol iint iiint implies impliedby
  lvert rvert lVert rVert overset underset dotsc dotsb dotsm dotsi xrightarrow xleftarrow
  substack cfrac dddot genfrac thickspace medspace thinspace negthinspace pod mod
`);
const AMSSYMB = list(`
  mathbb mathfrak varnothing complement leqq geqq lessgtr approxeq succsim precsim ltimes
  rtimes upharpoonright restriction rightsquigarrow twoheadrightarrow rightarrowtail
  curvearrowright circlearrowleft circlearrowright nleq ngeq nless ngtr nmid nparallel nsubseteq
  nsupseteq vDash Vdash nvdash nvDash trianglelefteq trianglerighteq hslash bigstar lozenge
  eth daleth gimel beth digamma varkappa
`);
for (const char of KNOWN_CHARACTERS) {
  const code = characterCode(char);
  for (const [, name] of code?.math?.matchAll(/\\([a-zA-Z]+)/g) ?? []) {
    (code!.needsSymbols && !PLAIN.has(name!) ? AMSSYMB : PLAIN).add(name!);
  }
}

/** Environments inside a formula. All but "array" belong to amsmath. */
const ENVIRONMENT = /^(?:array|[pbvBV]?matrix|smallmatrix|cases|aligned|alignedat|gathered|split)$/;
const MAX_LENGTH = 2000;

/**
 * Checks the LaTeX source of a formula.
 *
 * @returns Null if it has anything that is not known to be harmless, or that would not compile.
 */
export function readFormula(source: string): PastedFormula | null {
  let code = source.replace(/\s+/g, ' ').trim();
  // Wikipedia puts a group around every formula.
  const wrapped = /^\{\\(?:displaystyle|textstyle)(?![a-zA-Z])\s*(.*)\}$/.exec(code);
  if (wrapped) code = wrapped[1]!.trim();
  // Reda writes the marks around the formula itself, and these would be a formula in a formula.
  code = code
    .replace(/^\\begin\{equation(\*?)\}(.*)\\end\{equation\1\}$/, '$2')
    .replace(/^\\begin\{align(\*?)\}(.*)\\end\{align\1\}$/, '\\begin{aligned}$2\\end{aligned}')
    .trim();
  if (!code || code.length > MAX_LENGTH) return null;

  const packages = new Set<'amsmath' | 'amssymb'>();
  /** What is open: a brace, or the name of an environment. */
  const open: string[] = [];
  let sides = 0;
  const token = /\\(begin|end)\{([a-zA-Z]*)\}|\\([a-zA-Z]+)|\\([^a-zA-Z])|([{}&$%#~\\])/g;
  for (const [, edge, environment = '', name, escaped, special] of code.matchAll(token)) {
    if (edge === 'begin') {
      if (!ENVIRONMENT.test(environment)) return null;
      if (environment !== 'array') packages.add('amsmath');
      open.push(environment);
    } else if (edge === 'end') {
      if (open.pop() !== environment) return null;
    } else if (name) {
      if (name === 'left') sides++;
      if (name === 'right' && --sides < 0) return null;
      if (AMSMATH.has(name)) packages.add('amsmath');
      else if (AMSSYMB.has(name)) packages.add('amssymb');
      else if (!PLAIN.has(name)) return null;
    } else if (escaped) {
      const isNewLine = escaped === '\\';
      if (isNewLine ? (open.at(-1) ?? '{') === '{' : !' ,;:!>{}|_%$#&'.includes(escaped)) {
        return null;
      }
    } else if (special === '{') open.push('{');
    else if (special === '}') {
      if (open.pop() !== '{') return null;
    } else if (special === '&') {
      if ((open.at(-1) ?? '{') === '{') return null;
    } else if (special !== '~') return null;
  }
  // A formula cannot end with the sign for an exponent, or with a backslash.
  if (open.length > 0 || sides !== 0 || /(?:[\^_]|(?<!\\)\\)$/.test(code)) return null;
  return { code, packages: [...packages] };
}
