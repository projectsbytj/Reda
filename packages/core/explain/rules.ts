/**
 * The plain-English error rules: a data table, so a rule can be added without changing
 * any other code.
 *
 * Rules are tried from top to bottom and the first match wins, so specific rules come
 * before general ones. In the texts, <<name>> is replaced by the named group (?<name>...)
 * of a pattern, or by one of these: <<line>>, <<suggestion>>, <<package>>.
 * Text between `backticks` is shown as code.
 */

import type { LocatorName } from './locators.ts';
import type { PlaceName } from './places.ts';

/** One explanation rule. */
export interface ExplanationRule {
  /** Short unique name, used by the tests. */
  id: string;
  /** Must match the LaTeX message. */
  message: RegExp;
  /** If given, must also match the text LaTeX had read when it stopped. */
  before?: RegExp;
  /** If given, must also match the text right after that point. */
  after?: RegExp;
  /** If given, must match the name of the file that LaTeX was reading. */
  file?: RegExp;
  /** Looks up <<command>> or <<environment>> in the vocabulary. */
  lookup?: 'command' | 'environment';
  /**
   * The rule only applies when the lookup found a package or a suggestion, or when the
   * file named <<file>> could not be downloaded.
   */
  requires?: 'package' | 'suggestion' | 'not-downloaded';
  /** How to find the line with the mistake when LaTeX reports another one. */
  locate?: LocatorName;
  /**
   * Searches all files of the document, for problems that LaTeX reports in another file. It
   * can also offer a fix that changes several places. The rule is skipped if it finds that
   * the problem is another one.
   */
  place?: PlaceName;
  title: string;
  explanation: string;
  /** One-click fix; only offered when `find` really is on that line. */
  fix?: { label: string; find: string; replace: string };
}

const UNDEFINED_COMMAND = /^Undefined control sequence/;
const AT_COMMAND = /\\(?<command>[A-Za-z@]+)\s*$/;
/** Settings of pdfTeX that XeTeX does not know. Names that packages define are not here. */
const PDFTEX_COMMAND = new RegExp(
  String.raw`\\(?<command>pdf(?:${[
    'adjustinterwordglue|adjustspacing|annot|appendkern|catalog|colorstack|compresslevel|copyfont',
    'decimaldigits|dest|destmargin|draftmode|endlink|fakespace|fontattr|fontexpand|forcepagebox',
    'gamma|gentounicode|glyphtounicode|horigin|vorigin|imageapplygamma|imagegamma|imagehicolor',
    'imageresolution|inclusioncopyfonts|inclusionerrorlevel|info|infoomitdate|interwordspaceoff',
    'interwordspaceon|linkmargin|literal|majorversion|mapfile|mapline|minorversion|names',
    'nobuiltintounicode|obj|objcompresslevel|optionpdfminorversion|outline|output|pageattr',
    'pageresources|pagesattr|pkmode|pkresolution|prependkern|protrudechars|refobj|refxform',
    'refximage|restore|save|setmatrix|startlink|suppressptexinfo|suppresswarning[a-z]+',
    'threadmargin|tracingfonts|trailer|trailerid|uniqueresname|xform|ximage|tex(?:revision|version)',
  ].join('|')}))\s*$`,
);
const UNKNOWN_ENVIRONMENT = /^Environment (?<environment>\S+) undefined/;

/** All rules, in the order they are tried. */
export const RULES: readonly ExplanationRule[] = [
  // --- biblatex ---
  {
    // Not a message of LaTeX: findMissingBiber in compileDocument.ts makes it.
    id: 'missing-biber',
    message: /^Biber could not be started$/,
    place: 'biblatex',
    title: 'This document needs Biber, which Reda does not include',
    explanation:
      'The package `biblatex` lets the program Biber sort the sources. BibTeX, which Reda includes, can do this for most styles: load the package with the option `backend=bibtex`.',
  },
  {
    id: 'style-needs-biber',
    message: /^Package biblatex Error: Biber backend is required/,
    place: 'biblatex-style',
    title: 'This style of `biblatex` only works with Biber, which Reda does not include',
    explanation:
      'Changing to BibTeX does not help for this style. Choose another one, for example `style=authoryear`, `style=numeric` or `style=ieee`.',
  },
  {
    id: 'feature-needs-biber',
    message:
      /^(?:.* not supported by the BibTeX backend|.*Consider (?:using|switching to) Biber instead)/,
    title: 'A setting of `biblatex` only works with Biber, which Reda does not include',
    explanation:
      'BibTeX makes the list of references without this setting. The raw log names the setting.',
  },

  // --- Documents for pdfLaTeX, a newer LaTeX or another computer ---
  {
    id: 'pdftex-option',
    message: UNDEFINED_COMMAND,
    before: /\\pdf(?:shellescape|colorstack)\s*$/,
    place: 'pdftex-option',
    title: 'The option `pdftex` is only for pdfLaTeX',
    explanation:
      'Reda uses XeLaTeX, which makes the PDF in another way. Without this option, the package finds out by itself what to do.',
  },
  {
    id: 'pdftex-option-hyperref',
    message: /^Package hyperref Error: Wrong driver option `pdftex'/,
    place: 'pdftex-option',
    title: 'The option `pdftex` is only for pdfLaTeX',
    explanation:
      'Reda uses XeLaTeX, which makes the PDF in another way. Without this option, the package finds out by itself what to do.',
  },
  {
    id: 'pdftex-line',
    message: UNDEFINED_COMMAND,
    before: PDFTEX_COMMAND,
    place: 'pdftex-line',
    title: 'This line is only for pdfLaTeX',
    explanation:
      '`\\<<command>>` controls how pdfLaTeX writes the PDF file. Reda uses XeLaTeX, which does not know it. The text of the document does not need it.',
  },
  {
    id: 'document-metadata',
    message: UNDEFINED_COMMAND,
    before: /\\DocumentMetadata\s*$/,
    place: 'document-metadata',
    title: 'This needs a newer LaTeX',
    explanation:
      '`\\DocumentMetadata` adds information for tagged and archived PDF files. The LaTeX in Reda is older and does not know it. Without it, the document looks the same.',
  },
  {
    id: 'minted',
    message: /^Package minted Error: You must invoke LaTeX/,
    place: 'minted',
    title: '`minted` starts other programs, which Reda blocks for safety',
    explanation:
      'Use the package `listings` instead: load it with `\\usepackage{listings}`, and write `\\begin{lstlisting}[language=Python]` in place of `\\begin{minted}{python}`.',
  },
  {
    id: 'missing-font',
    message: /^Package fontspec Error: The font "(?<font>[^"]+)" cannot be found/,
    place: 'font',
    title: 'The font `<<font>>` was not found',
    explanation:
      'It is not installed on this computer. Install it, choose another font, or use the default font of LaTeX. If it is a font file of the project, check its name and folder.',
  },
  {
    id: 'class-refuses-xetex',
    message: /^Class (?<class>\S+) Error: .*\b(?:pdfLaTeX|pdfTeX|LuaLaTeX|LuaTeX|XeLaTeX|XeTeX)\b/i,
    place: 'document-class',
    title: 'This template does not work in Reda',
    explanation:
      'The class `<<class>>` refuses XeLaTeX, which Reda uses, and no setting changes that. Compile this document with another LaTeX program, or use another class such as `article`.',
  },
  {
    id: 'link-in-references',
    message: /^Missing \$ inserted/,
    file: /\.bbl$/,
    // The line stops after the link. LaTeX cuts the start of a long line off.
    before: /(?:\\(?:doi|url)\s*\{[^{}]*|^\.\.\.[^{}\s]*)_[^{}]*\}$/,
    place: 'link-in-references',
    title: 'A link in the list of references contains `_`',
    explanation:
      'The list needs the package `url` to print such a DOI or web address. Add `\\usepackage{url}` on its own line, after `\\documentclass`.',
  },

  // --- Unknown commands ---
  {
    id: 'command-needs-package',
    message: UNDEFINED_COMMAND,
    before: AT_COMMAND,
    lookup: 'command',
    requires: 'package',
    locate: 'command',
    title: '`\\<<command>>` needs the `<<package>>` package',
    explanation:
      'Add `\\usepackage{<<package>>}` on its own line, after `\\documentclass` and before `\\begin{document}`.',
  },
  {
    id: 'undefined-command-suggestion',
    message: UNDEFINED_COMMAND,
    before: AT_COMMAND,
    lookup: 'command',
    requires: 'suggestion',
    locate: 'command',
    title: '`\\<<command>>` is not a command LaTeX knows. Did you mean `\\<<suggestion>>`?',
    explanation:
      'The command is probably misspelled. If it comes from a package, that package must be loaded with `\\usepackage`.',
    fix: {
      label: 'Replace with \\<<suggestion>>',
      find: '\\<<command>>',
      replace: '\\<<suggestion>>',
    },
  },
  {
    id: 'undefined-command',
    message: UNDEFINED_COMMAND,
    before: AT_COMMAND,
    locate: 'command',
    title: '`\\<<command>>` is not a command LaTeX knows',
    explanation:
      'Check the spelling. If the command comes from a package, load that package with `\\usepackage`, on a line after `\\documentclass`.',
  },

  // --- Math symbols outside math ---
  {
    id: 'script-outside-math',
    message: /^Missing \$ inserted/,
    before: /(?:^|[^\\\w])(?<symbol>[A-Za-z]{1,2})(?<operator>[_^])$/,
    after: /^(?<script>\{[^{}]*\}|\w(?!\w))/,
    title: '`_` and `^` only work inside math',
    explanation:
      'Put the expression between dollar signs: `$<<symbol>><<operator>><<script>>$`. For a plain underscore in text, type `\\_`.',
    fix: {
      label: 'Replace with $<<symbol>><<operator>><<script>>$',
      find: '<<symbol>><<operator>><<script>>',
      replace: '$<<symbol>><<operator>><<script>>$',
    },
  },
  {
    id: 'underscore-in-text',
    message: /^Missing \$ inserted/,
    before: /(?<word>[^\s\\_{}$]*)_$/,
    title: '`_` only works inside math',
    explanation:
      'For a plain underscore in text, type `\\_`. For a subscript, put the expression between dollar signs: `$x_1$`.',
    fix: { label: 'Replace _ with \\_', find: '<<word>>_', replace: '<<word>>\\_' },
  },
  {
    id: 'unclosed-math',
    message: /^Missing \$ inserted/,
    before: /^\s*$/,
    locate: 'unclosed-math',
    title: 'Math is never closed',
    explanation:
      'LaTeX reached an empty line while still inside math. Add the missing `$` after the formula on line <<line>>. A displayed equation must not contain an empty line.',
  },
  {
    id: 'math-command-in-text',
    message: /^Missing \$ inserted/,
    before: AT_COMMAND,
    title: '`\\<<command>>` only works inside math',
    explanation: 'Put the expression between dollar signs, for example `$\\<<command>>$`.',
  },
  {
    id: 'missing-dollar',
    message: /^Missing \$ inserted/,
    title: 'Something here only works inside math',
    explanation:
      '`_`, `^` and math commands must be between dollar signs: `$...$`. For a plain underscore in text, type `\\_`. If the line already has math, check that every `$` has a partner.',
  },

  // --- Braces ---
  {
    id: 'unclosed-brace',
    message: /^(?:File ended while scanning|Paragraph ended before|Missing \} inserted)/,
    locate: 'unclosed-brace',
    title: 'A `{` is never closed',
    explanation:
      'The `{` opened on line <<line>> has no matching `}`. Add the `}` where the text in the braces should end.',
  },
  {
    id: 'extra-brace',
    message: /^(?:Too many \}'s|Extra \}, or forgotten)/,
    title: 'There is one `}` too many',
    explanation:
      'This `}` has no matching `{`. Remove it, or add the missing `{` before it. For a visible brace, type `\\}`.',
  },

  // --- \begin and \end ---
  {
    id: 'end-without-begin',
    message: /^\\begin\{document\} ended by \\end\{(?<end>[^}]+)\}/,
    title: '`\\end{<<end>>}` has no matching `\\begin{<<end>>}`',
    explanation:
      'Add `\\begin{<<end>>}` where it should start, or remove this line. The `\\begin` may be there but misspelled.',
  },
  {
    id: 'unclosed-environment',
    message:
      /^\\begin\{(?<environment>[^}]+)\} on input line (?<begin>\d+) ended by \\end\{document\}/,
    locate: 'begin',
    title: '`\\begin{<<environment>>}` is missing its `\\end{<<environment>>}`',
    explanation:
      'The `<<environment>>` that starts on line <<line>> never ends. Add `\\end{<<environment>>}` after its last line.',
  },
  {
    id: 'wrong-end',
    message:
      /^\\begin\{(?<environment>[^}]+)\} on input line (?<begin>\d+) ended by \\end\{(?<end>[^}]+)\}/,
    title: '`<<environment>>` is ended with `<<end>>`',
    explanation:
      'Line <<begin>> starts with `\\begin{<<environment>>}`, so LaTeX expects `\\end{<<environment>>}` here.',
    fix: {
      label: 'Replace with \\end{<<environment>>}',
      find: '\\end{<<end>>}',
      replace: '\\end{<<environment>>}',
    },
  },
  {
    id: 'environment-needs-package',
    message: UNKNOWN_ENVIRONMENT,
    lookup: 'environment',
    requires: 'package',
    title: '`<<environment>>` needs the `<<package>>` package',
    explanation:
      'Add `\\usepackage{<<package>>}` on its own line, after `\\documentclass` and before `\\begin{document}`.',
  },
  {
    id: 'unknown-environment-suggestion',
    message: UNKNOWN_ENVIRONMENT,
    lookup: 'environment',
    requires: 'suggestion',
    title: 'There is no environment called `<<environment>>`. Did you mean `<<suggestion>>`?',
    explanation: 'The name is probably misspelled. Change it in the matching `\\end` as well.',
    fix: {
      label: 'Replace with \\begin{<<suggestion>>}',
      find: '\\begin{<<environment>>}',
      replace: '\\begin{<<suggestion>>}',
    },
  },
  {
    id: 'unknown-environment',
    message: UNKNOWN_ENVIRONMENT,
    title: 'There is no environment called `<<environment>>`',
    explanation:
      'Check the spelling. If it comes from a package, load that package with `\\usepackage`, on a line after `\\documentclass`.',
  },
  {
    id: 'missing-item',
    message: /^Something's wrong--perhaps a missing \\item/,
    locate: 'list-text',
    title: 'This list has text before its first `\\item`',
    explanation: 'Every entry in a list must start with `\\item`. Add it before this text.',
  },

  // --- Tables ---
  {
    id: 'too-many-cells',
    message: /^Extra alignment tab has been changed to \\cr/,
    title: 'This table row has more cells than the table has columns',
    explanation:
      'Remove a `&`, add a column letter to the table definition such as `{ll}`, or check that the row above ends with `\\\\`.',
  },
  {
    id: 'stray-ampersand',
    message: /^Misplaced alignment tab character &/,
    before: /(?<word>[^\s&\\]*\s?)&$/,
    title: '`&` only works inside tables',
    explanation: 'It separates table columns. For a plain & in text, type `\\&`.',
    fix: { label: 'Replace & with \\&', find: '<<word>>&', replace: '<<word>>\\&' },
  },

  // --- Figures ---
  {
    id: 'here-needs-package',
    message: /^Unknown float option `H'/,
    title: '`[H]` needs the `float` package',
    explanation:
      'It puts a figure or table exactly here. Add `\\usepackage{float}` on its own line in the main document, after `\\documentclass` and before `\\begin{document}`.',
  },

  // --- Missing files ---
  {
    id: 'package-not-downloaded',
    message: /^File `(?<file>(?<name>[^']+)\.(?:sty|cls))' not found/,
    requires: 'not-downloaded',
    locate: 'package',
    title: 'The package `<<name>>` is not downloaded yet, and you are offline',
    explanation:
      'Reda downloads a package the first time a document uses it. Connect to the internet and compile again; after that it also works offline.',
  },
  {
    id: 'missing-package',
    message: /^File `(?<name>[^']+)\.(?:sty|cls)' not found/,
    locate: 'package',
    title: 'The package `<<name>>` was not found',
    explanation:
      'Check the spelling in `\\usepackage` or `\\documentclass`. If it is your own file, it must be in the same folder as the document. A few rare packages are not available in Tectonic.',
  },
  {
    id: 'missing-image',
    message: /^Unable to load picture or PDF file '(?<name>[^']+)'/,
    title: 'The image `<<name>>` could not be loaded',
    explanation:
      'Check the file name, including capital letters, and the folder. The path starts at the folder of the main document. PNG, JPG and PDF images work.',
  },
  {
    // LaTeX writes the ending of the file in brackets: `code/beam(.m)'.
    id: 'missing-code-file',
    message:
      /^(?:! )?Package Listings Error: File `(?<name>[^'()]*)\(?(?<ending>[^'()]*)\)?' not found/,
    title: 'The file `<<name>><<ending>>` with program code was not found',
    explanation:
      'Check the file name, including capital letters, and the folder. The path starts at the folder of the main document. In the visual view, `Find file` on its card chooses another one.',
  },
  {
    id: 'unknown-code-language',
    message: /^(?:! )?Package Listings Error: Couldn't load requested language/,
    title: 'The package `listings` does not know this programming language',
    explanation:
      'Change `language=` or remove it; then the code is printed without bold words. It knows for example Matlab, Python, C, C++, Java, R, SQL, bash and HTML, but not JavaScript, TypeScript, Julia or Rust.',
  },
  {
    id: 'missing-file',
    message: /^File `(?<name>[^']+)' not found/,
    title: 'The file `<<name>>` was not found',
    explanation:
      'Check the file name, including capital letters, and the folder. The path starts at the folder of the main document.',
  },

  // --- Structure ---
  {
    id: 'package-before-class',
    message: /^\\usepackage before \\documentclass/,
    title: '`\\usepackage` must come after `\\documentclass`',
    explanation:
      'Move this line below `\\documentclass{...}`, but keep it above `\\begin{document}`. If the document has no `\\documentclass` yet, add one above this line, for example `\\documentclass{article}`.',
  },
  {
    id: 'double-script',
    message: /^Double (?<kind>superscript|subscript)/,
    title: 'Two <<kind>>s in a row',
    explanation:
      'LaTeX cannot tell what belongs together. Group it with braces: `x^{2^3}` or `{x^2}^3`.',
  },
  {
    id: 'text-before-document',
    message: /^Missing \\begin\{document\}/,
    title: 'There is text before `\\begin{document}`',
    explanation:
      'Only settings belong above `\\begin{document}`. Move this text below it, or add `\\begin{document}` if it is missing.',
  },

  // --- Warnings: the PDF is made, but something is not right ---
  {
    id: 'unknown-reference',
    message: /^Reference `(?<name>[^']*)'.* undefined/,
    title: 'There is no label called `<<name>>`',
    explanation: 'The PDF shows ?? here. Check the spelling, or add `\\label{<<name>>}`.',
  },
  {
    id: 'unknown-citation',
    message: /^Citation [`'](?<name>[^']*)'.* undefined/,
    title: 'There is no source called `<<name>>`',
    explanation: 'The PDF shows ? here. Check the spelling, or add the source to the bibliography.',
  },
  {
    id: 'too-wide',
    message: /^Overfull \\hbox \((?<points>\d+(?:\.\d)?)\d*pt too wide\)/,
    title: 'Something here is <<points>> pt too wide and sticks out into the margin',
    explanation:
      'Usually a long word, formula, table or image. 1 pt is about 0.35 mm, so a small number is hardly visible.',
  },
  {
    id: 'float-too-tall',
    message: /^Float too large for page by (?<points>\d+(?:\.\d)?)\d*pt/,
    title: 'This figure or table is <<points>> pt too tall for the page',
    explanation:
      'With its caption it needs more height than a page has, so it sticks out at the bottom. Make the image smaller: click the picture in the visual view and choose a width, and Reda keeps it within the page. For a table, use fewer rows or split it in two. 1 pt is about 0.35 mm.',
  },
  {
    id: 'empty-glossary',
    message: /^Empty glossary for \\print\w+\[type=\{(?<name>[^}]*)\}\]/,
    title: 'The glossary `<<name>>` has no entries',
    explanation:
      'It only lists words that the text uses with `\\gls`. If this glossary stays empty, remove the command that prints it.',
  },
  {
    id: 'missing-character',
    message: /^Missing character: There is no (?<character>\S+)/,
    title: 'The character `<<character>>` is missing in the PDF',
    explanation:
      'The font does not contain it, so LaTeX left it out. Use a LaTeX command for it, such as `$\\sigma$`, or a font that has it.',
  },
];
