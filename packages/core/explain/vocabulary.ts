/**
 * The words that "Did you mean" can suggest: common LaTeX commands and environments.
 *
 * Plain data. Add a word by adding it to a list; common words come first, because the
 * earlier word wins when two are equally close.
 */

/** Splits a text block into words, which keeps the long lists below readable. */
function words(text: string): string[] {
  return text.trim().split(/\s+/);
}

/** Commands that work without loading a package, written without the backslash. */
export const COMMANDS = words(`
  begin end item section subsection subsubsection paragraph subparagraph chapter part
  textbf textit emph underline texttt textsc textrm textsf textsl textup textnormal text
  label ref pageref cite caption footnote input include usepackage documentclass
  title author date maketitle tableofcontents listoffigures listoftables appendix
  newcommand renewcommand providecommand newenvironment renewenvironment
  centering raggedright raggedleft noindent indent newline linebreak newpage clearpage
  cleardoublepage pagebreak nopagebreak bigskip medskip smallskip vspace hspace vfill hfill
  hline cline multicolumn tabularnewline arraystretch
  tiny scriptsize footnotesize small normalsize large Large LARGE huge Huge
  bfseries itshape ttfamily rmfamily sffamily scshape mdseries upshape
  bibliography bibliographystyle bibitem nocite pagestyle thispagestyle pagenumbering
  textwidth linewidth columnwidth textheight paperwidth paperheight parindent parskip
  setlength addtolength setcounter addtocounter stepcounter today LaTeX TeX ldots dots
  textbackslash textasciitilde textasciicircum textdegree textsuperscript textsubscript
  quad qquad mbox fbox makebox framebox parbox minipage rule raisebox thanks and
  frac sqrt sum prod int iint oint lim sin cos tan cot sec csc arcsin arccos arctan
  sinh cosh tanh log ln exp min max sup inf det gcd deg arg dim ker
  left right big Big bigg Bigg langle rangle lfloor rfloor lceil rceil vert Vert
  alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu
  xi pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega
  Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega
  cdot times div pm mp ast star circ bullet cap cup wedge vee oplus otimes
  leq geq neq approx equiv sim simeq cong propto ll gg subset supset subseteq supseteq in
  notin ni mid parallel perp le ge ne
  to rightarrow leftarrow Rightarrow Leftarrow leftrightarrow Leftrightarrow mapsto
  longrightarrow uparrow downarrow
  infty partial nabla forall exists neg emptyset hbar ell Re Im angle prime
  hat bar vec dot ddot tilde widehat widetilde overline overbrace underbrace overrightarrow
  mathrm mathbf mathit mathsf mathtt mathcal boldmath displaystyle textstyle limits nolimits
  cdots vdots ddots stackrel nonumber
`);

/** Commands that only exist after loading a package, with the package to load. */
export const PACKAGE_COMMANDS: Readonly<Record<string, string>> = {
  includegraphics: 'graphicx',
  graphicspath: 'graphicx',
  rotatebox: 'graphicx',
  resizebox: 'graphicx',
  scalebox: 'graphicx',
  textcolor: 'xcolor',
  definecolor: 'xcolor',
  colorbox: 'xcolor',
  rowcolor: 'colortbl',
  cellcolor: 'colortbl',
  href: 'hyperref',
  url: 'hyperref',
  autoref: 'hyperref',
  cref: 'cleveref',
  Cref: 'cleveref',
  toprule: 'booktabs',
  midrule: 'booktabs',
  bottomrule: 'booktabs',
  cmidrule: 'booktabs',
  multirow: 'multirow',
  SI: 'siunitx',
  si: 'siunitx',
  qty: 'siunitx',
  unit: 'siunitx',
  num: 'siunitx',
  dfrac: 'amsmath',
  tfrac: 'amsmath',
  binom: 'amsmath',
  eqref: 'amsmath',
  intertext: 'amsmath',
  operatorname: 'amsmath',
  DeclareMathOperator: 'amsmath',
  boldsymbol: 'amsmath',
  mathbb: 'amssymb',
  mathfrak: 'amssymb',
  bm: 'bm',
  subcaption: 'subcaption',
  captionof: 'caption',
  lstinputlisting: 'listings',
  geometry: 'geometry',
  citep: 'natbib',
  citet: 'natbib',
  textcite: 'biblatex',
  parencite: 'biblatex',
  printbibliography: 'biblatex',
  addbibresource: 'biblatex',
  tikz: 'tikz',
  lipsum: 'lipsum',
  fancyhead: 'fancyhdr',
  fancyfoot: 'fancyhdr',
  onehalfspacing: 'setspace',
  doublespacing: 'setspace',
  ce: 'mhchem',
};

/** Environments that work without loading a package. */
export const ENVIRONMENTS = words(`
  itemize enumerate description document figure table tabular equation center abstract
  array displaymath eqnarray math quote quotation verse verbatim minipage flushleft flushright
  thebibliography titlepage picture tabbing list theorem figure* table* tabular*
`);

/** Environments that only exist after loading a package, with the package to load. */
export const PACKAGE_ENVIRONMENTS: Readonly<Record<string, string>> = {
  align: 'amsmath',
  'align*': 'amsmath',
  'equation*': 'amsmath',
  gather: 'amsmath',
  'gather*': 'amsmath',
  multline: 'amsmath',
  'multline*': 'amsmath',
  split: 'amsmath',
  cases: 'amsmath',
  matrix: 'amsmath',
  pmatrix: 'amsmath',
  bmatrix: 'amsmath',
  vmatrix: 'amsmath',
  proof: 'amsthm',
  subfigure: 'subcaption',
  subtable: 'subcaption',
  tabularx: 'tabularx',
  longtable: 'longtable',
  tikzpicture: 'tikz',
  axis: 'pgfplots',
  lstlisting: 'listings',
  wrapfigure: 'wrapfig',
  landscape: 'pdflscape',
  multicols: 'multicol',
};
