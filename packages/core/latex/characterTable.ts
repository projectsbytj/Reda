/**
 * The characters that LaTeX leaves out of the PDF, with the command that prints each of them.
 *
 * It was measured which characters are lost; see docs/FINDINGS.md. The names of the commands
 * are those of LaTeX itself, and a few of the package amssymb.
 */

/** How to write one character. */
export interface CharacterCode {
  /** The command inside a formula. */
  math?: string;
  /** The code in normal text, where it is better than a formula. */
  text?: string;
  /** True if the command is part of the package amssymb. */
  needsSymbols?: boolean;
}

/** Each line has pairs of a character and its command in a formula. */
const MATH = String.raw`
≤ \leq ≥ \geq ≪ \ll ≫ \gg ≠ \neq ≈ \approx ≡ \equiv ≅ \cong ∼ \sim ≃ \simeq ∝ \propto ≍ \asymp
≺ \prec ≻ \succ ⪯ \preceq ⪰ \succeq ≐ \doteq ≢ \not\equiv ≁ \not\sim
± \pm ∓ \mp × \times ÷ \div · \cdot ∙ \cdot ⋅ \cdot ∗ \ast ∘ \circ − - √ \surd ∞ \infty ¬ \neg
∂ \partial ∇ \nabla ∆ \Delta ∫ \int ∬ \int\!\!\int ∭ \int\!\!\int\!\!\int ∮ \oint ∑ \sum ∏ \prod ∐ \coprod
∈ \in ∉ \notin ∋ \ni ⊂ \subset ⊃ \supset ⊆ \subseteq ⊇ \supseteq ⊄ \not\subset ∪ \cup ∩ \cap
∅ \emptyset ∖ \setminus ∀ \forall ∃ \exists ∧ \wedge ∨ \vee ⊕ \oplus ⊖ \ominus ⊗ \otimes ⊘ \oslash
⊙ \odot ⊢ \vdash ⊣ \dashv ⊨ \models ⊤ \top ⊥ \perp ∥ \parallel ‖ \| ∣ \mid ∠ \angle
⋃ \bigcup ⋂ \bigcap ⋁ \bigvee ⋀ \bigwedge ⨁ \bigoplus ⨂ \bigotimes
→ \rightarrow ← \leftarrow ↔ \leftrightarrow ⇒ \Rightarrow ⇐ \Leftarrow ⇔ \Leftrightarrow ↑ \uparrow
↓ \downarrow ↦ \mapsto ⟶ \longrightarrow ⟵ \longleftarrow ⟷ \longleftrightarrow ⟹ \Longrightarrow
⟸ \Longleftarrow ⟺ \Longleftrightarrow ↗ \nearrow ↘ \searrow ↙ \swarrow ↖ \nwarrow ↪ \hookrightarrow
↩ \hookleftarrow ⇌ \rightleftharpoons ⇀ \rightharpoonup ⇁ \rightharpoondown
⟨ \langle ⟩ \rangle ⌊ \lfloor ⌋ \rfloor ⌈ \lceil ⌉ \rceil … \ldots ⋯ \cdots ⋮ \vdots ⋱ \ddots
° ^\circ ℃ ^\circ\mathrm{C} ℉ ^\circ\mathrm{F} ′ ' ″ '' ‴ ''' ℏ \hbar ℓ \ell ℜ \Re ℑ \Im ℘ \wp ℵ \aleph ½ \frac{1}{2} ¼ \frac{1}{4} ¾ \frac{3}{4}
△ \triangle ▽ \bigtriangledown ◯ \bigcirc ◇ \diamond ♠ \spadesuit ♣ \clubsuit ♥ \heartsuit
♦ \diamondsuit ★ \star ☆ \star • \bullet
α \alpha β \beta γ \gamma δ \delta ϵ \epsilon ε \varepsilon ζ \zeta η \eta θ \theta ϑ \vartheta
ι \iota κ \kappa λ \lambda μ \mu µ \mu ν \nu ξ \xi ο o π \pi ϖ \varpi ρ \rho ϱ \varrho σ \sigma
ς \varsigma τ \tau υ \upsilon ϕ \phi φ \varphi χ \chi ψ \psi ω \omega
Α \mathrm{A} Β \mathrm{B} Γ \Gamma Δ \Delta Ε \mathrm{E} Ζ \mathrm{Z} Η \mathrm{H} Θ \Theta Ι \mathrm{I}
Κ \mathrm{K} Λ \Lambda Μ \mathrm{M} Ν \mathrm{N} Ξ \Xi Ο \mathrm{O} Π \Pi Ρ \mathrm{P} Σ \Sigma
Τ \mathrm{T} Υ \Upsilon Φ \Phi Χ \mathrm{X} Ψ \Psi Ω \Omega
`;

/** The same for commands of amssymb. */
const SYMBOLS = String.raw`
ℝ \mathbb{R} ℕ \mathbb{N} ℤ \mathbb{Z} ℚ \mathbb{Q} ℂ \mathbb{C} ℙ \mathbb{P} ℍ \mathbb{H} 𝔼 \mathbb{E}
𝔽 \mathbb{F} ≲ \lesssim ≳ \gtrsim ⩽ \leqslant ⩾ \geqslant ∄ \nexists ⊊ \subsetneq ⊋ \supsetneq ≜ \triangleq
∴ \therefore ∵ \because □ \square ■ \blacksquare ▲ \blacktriangle ▼ \blacktriangledown ◆ \blacklozenge
✓ \checkmark ✔ \checkmark ∡ \measuredangle ∎ \blacksquare
`;

/** Pairs of a character and its code in normal text. The braces keep a space after it. */
const TEXT = String.raw`
° \textdegree{} · \textperiodcentered{} • \textbullet{} … \ldots{} – -- — --- ‑ - ‐ - ‘ ${'`'} ’ ' “ ${'``'} ” ''
„ \quotedblbase{} ‚ \quotesinglbase{} « \guillemotleft{} » \guillemotright{} ‹ \guilsinglleft{}
› \guilsinglright{} € \texteuro{} £ \pounds{} ¥ \textyen{} ¢ \textcent{} ¤ \textcurrency{} § \S{} ¶ \P{}
© \copyright{} ® \textregistered{} ™ \texttrademark{} † \textdagger{} ‡ \textdaggerdbl{}
‰ \textperthousand{} ª \textordfeminine{} º \textordmasculine{} ¡ \textexclamdown{} ¿ \textquestiondown{}
№ \textnumero{} ℃ \textdegree{}C ℉ \textdegree{}F ﬁ fi ﬂ fl
ß \ss{} ł \l{} Ł \L{} œ \oe{} Œ \OE{} ı \i{} đ \dj{} Đ \DJ{}
`;

/** Spaces and invisible characters. Pages and PDF files often contain them. */
const SPACES: [string, CharacterCode][] = [
  ['\u00a0', { text: '~', math: '~' }],
  ['\u202f', { text: '\\,', math: '\\,' }],
  ['\u2009', { text: '\\,', math: '\\,' }],
  ['\u2002', { text: ' ', math: '\\ ' }],
  ['\u2003', { text: '\\quad{}', math: '\\quad' }],
  ['\u200b', { text: '', math: '' }],
  ['\ufeff', { text: '', math: '' }],
];

/** Accents that LaTeX adds with a command, by the character that Unicode uses for them. */
const ACCENTS: Record<string, string> = {
  '\u0300': '`',
  '\u0301': "'",
  '\u0302': '^',
  '\u0303': '~',
  '\u0304': '=',
  '\u0306': 'u',
  '\u0307': '.',
  '\u0308': '"',
  '\u030a': 'r',
  '\u030b': 'H',
  '\u030c': 'v',
  '\u0327': 'c',
  '\u0328': 'k',
};

/** Raised and lowered characters, by what they show. */
const RAISED = new Map([...'⁰0¹1²2³3⁴4⁵5⁶6⁷7⁸8⁹9⁺+⁻-⁼=⁽(⁾)ⁿnⁱi'].flatMap(inPairs));
const LOWERED = new Map([...'₀0₁1₂2₃3₄4₅5₆6₇7₈8₉9₊+₋-₌=₍(₎)'].flatMap(inPairs));

function inPairs(char: string, index: number, all: string[]): [string, string][] {
  return index % 2 === 0 ? [[char, all[index + 1]!]] : [];
}

const pairs = (list: string) =>
  list
    .trim()
    .split(/\s+/)
    .flatMap((item, index, all) => inPairs(item, index, all));

const TABLE = new Map<string, CharacterCode>();
for (const [char, math] of pairs(MATH)) TABLE.set(char, { math });
for (const [char, math] of pairs(SYMBOLS)) TABLE.set(char, { math, needsSymbols: true });
for (const [char, text] of pairs(TEXT)) TABLE.set(char, { ...TABLE.get(char), text });
for (const [char, code] of SPACES) TABLE.set(char, code);
for (const [char, digit] of RAISED) TABLE.set(char, { math: `^{${digit}}` });
for (const [char, digit] of LOWERED) TABLE.set(char, { math: `_{${digit}}` });

/** Returns how to write a character, or null if Reda knows no command for it. */
export function characterCode(char: string): CharacterCode | null {
  const known = TABLE.get(char);
  if (known) return known;
  // A letter with an accent, such as č, is a letter and a command for the accent.
  const [letter = '', accent = '', ...more] = char.normalize('NFD');
  const command = ACCENTS[accent];
  if (!command || more.length > 0 || !/^[a-zA-Z]$/.test(letter)) return null;
  // An accent replaces the dot of an i.
  const base = letter === 'i' && !/[ck]/.test(command) ? '\\i' : letter;
  return { text: `\\${command}{${base}}` };
}

/** Returns what a raised or lowered character shows, and the sign that LaTeX has for it. */
export function scriptOf(char: string): { sign: '^' | '_'; digit: string } | null {
  const raised = RAISED.get(char);
  if (raised) return { sign: '^', digit: raised };
  const lowered = LOWERED.get(char);
  return lowered ? { sign: '_', digit: lowered } : null;
}

/** All characters of the table, for the tests and for reading a formula back. */
export const KNOWN_CHARACTERS: readonly string[] = [...TABLE.keys()];

/**
 * True if the font that LaTeX uses without any choice prints the character in normal text.
 * It is the same for bold, italic, sans-serif and typewriter text.
 */
const PRINTED = new Set(
  '±×÷·∗°µΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ∞√¬→←↑↓−–—…½¼¾²³¹€£§¶©®™‘’“”«»•†‡‰ªº¡¿℃ﬁ№\u00a0‑‐‖¥¢¤‚„‹›ßłŁœŒıđĐ',
);

/** True for the characters of the table that normal text prints with LaTeX's own font. */
export const isPrintedByDefault = (char: string) => PRINTED.has(char) || !TABLE.has(char);

/**
 * True for the characters that the old fonts of \usepackage[T1]{fontenc} print. They have
 * other characters at most places, so × becomes Œ there, without any warning.
 */
export const isPrintedByOldFont = (char: string) => /^[À-ÖØ-Þà-öø-þ]$/.test(char);
