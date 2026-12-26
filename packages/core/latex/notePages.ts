/**
 * Writes a document so that its PDF has the notes beside the text, for a reader.
 *
 * The normal text keeps its lines and pages. Only two invisible marks go to the words of each
 * note: LaTeX writes down where they land on the page. In the next run, which LaTeX needs for its
 * table of contents anyway, each page is made wider, and the notes are drawn over it: a number at
 * the words, and the note with the same number in the new margin. \marginpar cannot do this: it is
 * not allowed in captions, tables and footnotes, and a normal margin is too narrow to read.
 *
 * What does not fit in the margin is on a page "Notes" at the end.
 */

import { keepInCode, readFonts, type DocumentFonts } from './characters.ts';
import { groupEnd, preambleOf } from './commands.ts';
import { applyTextChanges, findFileLinks } from './fileLinks.ts';
import { findNotes, type PlacedNote } from './notes.ts';
import { scanLatex, type LatexNode, type Range } from './scanLatex.ts';
import type { TextChange } from './visualEdits.ts';

/** How much wider a page becomes. */
const MARGIN = '6.4cm';
/** A longer note is only started in the margin. */
const MAX_IN_MARGIN = 700;
/** Longer words get places where a line can end; most of them are addresses. */
const LONG_WORD = 18;
/** Fonts for these letters are chosen by a package, which has to see the letters themselves. */
const ASIAN =
  /\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{(?:xeCJK|ctex|luatexja)[^}]*\}|\\documentclass[^{]*\{ctex/;

/** A note of any file of the document. */
interface PrintedNote {
  note: PlacedNote;
  number: number;
  file: string;
}

/** Characters that packages such as babel or listings can give another meaning. */
const PLAIN = /[A-Za-z0-9 .,()/]/;

/** Writes a text so that LaTeX prints exactly its characters, whatever packages are loaded. */
export function printText(text: string, fonts: DocumentFonts, isAsian = false): string {
  const lines = text.split('\n').map((line) =>
    line
      .split(/(\s+)/)
      .map((word) => {
        const chars = [...word];
        const isLong = chars.length > LONG_WORD;
        return chars
          .map((char, index) => {
            const code = printCharacter(char, fonts, isAsian);
            const canBreak = isLong && index > 0 && (index % 8 === 0 || /[/._?&=-]/.test(char));
            return canBreak ? `${code}\\hskip0pt{}` : code;
          })
          .join('');
      })
      .join('')
      .trim(),
  );
  // An empty line is a small distance, like in the interface.
  return lines.map((line) => (line === '' ? '\\smallskip ' : `${line}\\par `)).join('');
}

function printCharacter(char: string, fonts: DocumentFonts, isAsian: boolean): string {
  if (/\s/.test(char)) return ' ';
  if (PLAIN.test(char)) return char;
  const code = char.codePointAt(0)!;
  if (code < 0x80) return code < 0x20 ? '' : `\\symbol{${code}}`;
  const written = keepInCode(char, { ...fonts, hasSymbols: false });
  if (written !== char) return `{${written}}`;
  if (isAsian || fonts.text === 'old' || fonts.defined.includes(char)) return char;
  // LaTeX leaves a character out silently if the font does not have it. A reader has to see that.
  return `\\redachar{${code}}`;
}

/** Cuts a long text at the end of a word. */
const shorten = (text: string, limit: number) =>
  text.length <= limit ? text : `${text.slice(0, limit).replace(/\s+\S*$/, '')} ...`;

/** The start of what is printed of a part, behind its commands, where a mark can stand. */
function startOfBlock(text: string, nodes: readonly LatexNode[], block: Range): Place {
  const first = nodes.find(
    (node) =>
      node.kind !== 'comment' &&
      node.from <= block.from &&
      block.from < node.to &&
      // A list and its items have their own marks at their start.
      (!('begin' in node) || node.begin.from === block.from),
  );
  if (!first) {
    const item = nodes
      .flatMap((node) => (node.kind === 'list' ? node.items : []))
      .find(({ marker }) => marker.from <= block.from && block.from < marker.to);
    return { at: item ? item.marker.to : block.from, isText: true };
  }
  return edgeOf(text, first, 'from');
}

/** A place in the code for a mark. */
interface Place {
  at: number;
  /** False between paragraphs, where a mark must not start a new one. */
  isText: boolean;
}

/** Finds the place for a mark at the start or end of a part that is one thing. */
function edgeOf(text: string, node: LatexNode, side: 'from' | 'to'): Place {
  if (node.kind === 'heading') return { at: node.inner[side], isText: true };
  if (node.kind === 'figure') return { at: node.placement.to, isText: false };
  if (node.kind === 'listing') return { at: node.from, isText: false };
  if (node.kind === 'table') {
    const begin = /^\\begin\s*\{(?:table|wraptable)\*?\}(?:\s*\[[^\]]*\])?/.exec(
      text.slice(node.from, node.from + 100),
    );
    return { at: node.from + (begin?.[0].length ?? 0), isText: false };
  }
  if (node.kind === 'math' && node.display) return { at: node.body[side], isText: false };
  if (node.kind === 'chip' && node.tone === 'code') {
    // Unknown floats, too, move to another place than the text around them.
    const begin = /^\\begin\s*\{(?:figure|table)\*?\}(?:\s*\[[^\]]*\])?/.exec(
      text.slice(node.from, node.from + 100),
    );
    if (begin) return { at: node.from + begin[0].length, isText: false };
    if (text.startsWith('\\begin', node.from)) return { at: node.from, isText: false };
  }
  if (node.kind === 'list' || node.kind === 'block') return { at: node.from, isText: false };
  return { at: node[side], isText: node.kind !== 'chip' || node.tone === 'reference' };
}

/** Finds the cell or caption of a drawn part that contains some words. */
function textInside(node: LatexNode, words: Range): Range | null {
  if (node.kind !== 'figure' && node.kind !== 'table' && node.kind !== 'listing') return null;
  const isIn = (part: Range | null) =>
    part !== null && part.from <= words.from && words.to <= part.to;
  if (isIn(node.caption)) return node.caption;
  // Columns for numbers (siunitx) read a mark as a part of the number.
  if (node.kind !== 'table' || node.grid.columns.some((column) => /^[SD]/.test(column)))
    return null;
  return node.grid.rows.flatMap(({ cells }) => cells).find(isIn) ?? null;
}

/** Finds the places for the marks of a note: at the start and, for words, at the end. */
export function markPlaces(
  text: string,
  nodes: readonly LatexNode[],
  { words, block, from }: Pick<PlacedNote, 'words' | 'block' | 'from'>,
): { start: Place; end: Place | null } | null {
  if (!words) return block && { start: startOfBlock(text, nodes, block), end: null };
  const whole = nodes.filter((node) => !['list', 'block', 'comment'].includes(node.kind));
  /** Moves a mark out of code that belongs together. */
  const snap = (position: number, side: 'from' | 'to'): Place => {
    // The outer part decides, and a style only if the mark is in its command.
    const node = whole.find((part) => part.from < position && position < part.to);
    if (!node) return { at: position, isText: true };
    const inside = textInside(node, words);
    if (inside || node.kind === 'style' || node.kind === 'heading') {
      const inner = node.kind === 'style' || node.kind === 'heading' ? node.inner : inside!;
      const at = Math.min(Math.max(position, inner.from), inner.to);
      const deep = nodes.find(
        (part) =>
          part !== node &&
          inner.from <= part.from &&
          part.to <= inner.to &&
          part.from < at &&
          at < part.to &&
          part.kind !== 'style',
      );
      return { at: deep ? deep[side] : at, isText: true };
    }
    return edgeOf(text, node, side);
  };
  const start = snap(words.from, 'from');
  const end = snap(words.to, 'to');
  // A note in the wrong order would be about nothing, for example when both are in a formula.
  const isPair = start.isText && end.isText && start.at < end.at && from < start.at;
  return { start, end: isPair ? end : null };
}

/** Puts the marks of the notes into the text of one file. */
function markNotes(text: string, printed: readonly PrintedNote[]): TextChange[] {
  const nodes = scanLatex(text);
  const changes: TextChange[] = [];
  const marked = new Set<number>();
  for (const { note, number } of printed) {
    const places = markPlaces(text, nodes, note);
    if (!places) continue;
    const add = ({ at, isText }: Place, side: 's' | 'e') => {
      changes.push({
        from: at,
        to: at,
        insert: `\\reda${isText ? 'text' : 'part'}mark{${number}}{${side}}`,
      });
      keepLists(at);
    };
    add(places.start, 's');
    if (places.end) add(places.end, 'e');
  }
  return changes;

  /**
   * LaTeX copies headings and captions to the table of contents and to the top of the pages. So
   * it gets the text without marks for these, which is the optional argument.
   */
  function keepLists(at: number): void {
    const title = nodes
      .flatMap((node) =>
        node.kind === 'heading'
          ? node.inner
          : 'caption' in node && node.caption
            ? node.caption
            : [],
      )
      .find((part) => part.from <= at && at <= part.to);
    if (!title || marked.has(title.from)) return;
    marked.add(title.from);
    const open = text.lastIndexOf('{', title.from);
    if (
      !/\\(?:part|chapter|(?:sub)*section|(?:sub)?paragraph|caption)\s*$/.test(text.slice(0, open))
    )
      return;
    const end = groupEnd(text, open);
    const inner = text.slice(open + 1, end === null ? title.to : end);
    changes.push({ from: open, to: open, insert: `[{${inner}}]` });
  }
}

/** One file of the document, by its place. */
export interface NoteSource {
  file: string;
  text: string;
}

/**
 * Makes the document with its notes, as one text for the compiler.
 *
 * A file with notes is written into the text in place of its \input or \include. So nothing is
 * changed on the disk, and all names in the files still start at the same folder.
 *
 * @param sources The main document first. All names are relative to its folder.
 * @param findSource Finds the file that a name leads to.
 * @param isSimple Only list the notes at the end, for a document in which the marks do not work.
 */
export function withPrintedNotes(
  sources: readonly NoteSource[],
  findSource: (candidates: readonly string[]) => string | null,
  isSimple = false,
): { text: string; count: number } | null {
  const main = sources[0];
  const settings = main && preambleOf(main.text);
  if (!main || !settings) return null;
  const texts = new Map(sources.map(({ file, text }) => [file, text]));
  const notes = new Map<string, PrintedNote[]>();
  const printed: PrintedNote[] = [];
  /** Counts the notes in the order in which a reader sees them. */
  const count = (file: string): void => {
    const text = texts.get(file);
    if (text === undefined || notes.has(file)) return;
    const own = findNotes(text).map((note) => ({ note, file, number: 0 }));
    notes.set(file, own);
    const links = findFileLinks(text).filter(({ command }) => /^(?:input|include)$/.test(command));
    let next = 0;
    const countUntil = (position: number) => {
      for (; next < own.length && own[next]!.note.from < position; next++) {
        printed.push(own[next]!);
        own[next]!.number = printed.length;
      }
    };
    for (const link of links) {
      countUntil(link.from);
      const included = findSource(link.candidates);
      if (included !== null) count(included);
    }
    countUntil(Infinity);
  };
  for (const { file } of sources) count(file);

  const written = new Set<string>();
  /** Whether a file or one that it includes has notes. */
  const hasNotes = (file: string, seen: readonly string[] = []): boolean => {
    if (seen.includes(file)) return false;
    if ((notes.get(file)?.length ?? 0) > 0) return true;
    return findFileLinks(texts.get(file) ?? '').some(({ command, candidates }) => {
      const next = /^(?:input|include)$/.test(command) ? findSource(candidates) : null;
      return next !== null && hasNotes(next, [...seen, file]);
    });
  };
  const write = (file: string, parents: readonly string[]): string => {
    const text = texts.get(file)!;
    const links = findFileLinks(text);
    const only = links.filter(({ command }) => command === 'includeonly').map(({ name }) => name);
    const changes = isSimple || written.has(file) ? [] : markNotes(text, notes.get(file) ?? []);
    // The marks have one place, so a file that is printed twice has them the first time.
    written.add(file);
    for (const { command, candidates, name, whole } of links) {
      if (isSimple || !/^(?:input|include)$/.test(command)) continue;
      if (command === 'include' && only.length > 0 && !only.includes(name)) continue;
      const next = findSource(candidates);
      if (next === null || [...parents, file].includes(next) || !hasNotes(next)) continue;
      if (!texts.has(next)) continue;
      const inner = write(next, [...parents, file]).replace(/\\endinput(?![a-zA-Z])[^]*$/, '');
      const code = inner.endsWith('\n') ? inner : `${inner}\n`;
      changes.push({
        from: whole.from,
        to: whole.to,
        insert: command === 'include' ? `\\clearpage\n${code}\\clearpage ` : code,
      });
    }
    return applyTextChanges(
      text,
      // Changes at one place stay in the order in which they were made.
      changes.toSorted((a, b) => a.from - b.from),
    );
  };

  const code = printCode(printed, main);
  const body = write(main.file, []);
  // Nothing before it has moved, unless the settings include files; then they have no notes.
  const begin = preambleOf(body)!.to;
  return { text: body.slice(0, begin) + code + body.slice(begin), count: printed.length };
}

/** Writes what every note says, and how the notes are drawn. */
function printCode(printed: readonly PrintedNote[], main: NoteSource): string {
  const fonts = readFonts(main.text);
  const isAsian = ASIAN.test(main.text);
  const print = (text: string) => printText(text, fonts, isAsian);
  const line = (text: string) => print(text).replace(/\\par $/, '');
  const notes = printed.map(({ note, number, file }) => {
    const changed =
      note.quote !== null && !note.words
        ? print(`About “${note.quote}”, which has changed since.`)
        : '';
    const write = (limit: number) =>
      [
        `{\\bfseries ${line(note.author)}}\\par `,
        changed,
        print(shorten(note.text, limit)),
        ...note.answers.map(
          ({ author, text }) => `{\\bfseries ${line(author)}}\\par ${print(shorten(text, limit))}`,
        ),
      ].join('');
    const length = [note, ...note.answers].reduce((sum, { text }) => sum + text.length, 0);
    const isLong = length > MAX_IN_MARGIN;
    const limit = isLong ? Math.floor(MAX_IN_MARGIN / (note.answers.length + 1)) : Infinity;
    const where = [
      ...(note.quote === null ? [] : [`“${note.quote}”`]),
      ...(file === main.file ? [] : [file]),
    ].join(', ');
    const more = isLong ? `{\\itshape All of it is on the last page.}\\par ` : '';
    return `\\redanote{${number}}{${isLong ? 1 : 0}}{${write(limit)}${more}}{${where ? `{\\itshape ${line(where)}}\\par ` : ''}${write(Infinity)}}\n`;
  });
  return `${DRAWING.replace('MARGIN', MARGIN).replace('COUNT', String(printed.length))}${notes.join('')}`;
}

/**
 * The commands that write down the places and draw the notes.
 *
 * - All places are lengths from the bottom left corner of the page, in TeX's smallest unit.
 * - The pages are counted here, because their printed numbers can start again.
 * - The colour is a direct instruction for the PDF. A package for it could clash with others.
 */
const DRAWING = String.raw`\makeatletter\ExplSyntaxOn
\int_new:N \g_reda_page_int
\seq_new:N \l_reda_page_seq
\seq_new:N \l_reda_drawn_seq
\dim_new:N \l_reda_top_dim
\dim_new:N \l_reda_free_dim
\dim_new:N \l_reda_width_dim
\dim_new:N \l_reda_x_dim
\dim_new:N \l_reda_y_dim
\box_new:N \l_reda_note_box
\cs_new_protected:Npn \redanote #1#2#3#4
  {
    \tl_gset:cn { g_reda_short_#1_tl } {#3}
    \tl_gset:cn { g_reda_full_#1_tl } {#4}
    \tl_gset:cn { g_reda_state_#1_tl } { missing }
    \int_compare:nNnT {#2} = { 1 } { \tl_gset:cn { g_reda_long_#1_tl } { } }
  }
\cs_new_protected:Npn \redachar #1
  { \tex_iffontchar:D \tex_font:D #1 ~ \tex_char:D #1 ~ \else: [?] \fi: }
\cs_new_protected:Npn \__reda_mark:nn #1#2
  {
    \if@filesw
      \tex_savepos:D
      \use:x { \exp_not:N \write \exp_not:N \@auxout
        { \token_to_str:N \redaplace {#1}{#2}
          { \exp_not:N \int_use:N \exp_not:N \g_reda_page_int }
          { \exp_not:N \int_use:N \exp_not:N \tex_lastxpos:D }
          { \exp_not:N \int_use:N \exp_not:N \tex_lastypos:D } } }
    \fi
  }
\cs_new_protected:Npn \redapartmark #1#2 { \__reda_mark:nn {#1}{#2} }
\cs_new_protected:Npn \redatextmark #1#2
  { \mode_if_vertical:T { \leavevmode } \__reda_mark:nn {#1}{#2} }
\cs_new_protected:Npn \redaplace #1#2#3#4#5
  {
    \tl_gset:cn { g_reda_#1_#2_page_tl } {#3}
    \tl_gset:cn { g_reda_#1_#2_x_tl } {#4 sp}
    \tl_gset:cn { g_reda_#1_#2_y_tl } {#5 sp}
    \str_if_eq:nnT {#2} { s }
      {
        \seq_if_exist:cF { g_reda_page_#3_seq } { \seq_new:c { g_reda_page_#3_seq } }
        \seq_gput_right:cn { g_reda_page_#3_seq } {#1}
      }
  }
\cs_new_protected:Npn \__reda_style:
  {
    \normalfont \sffamily \tl_set:Nn \baselinestretch { 1 } \fontsize { 7.5 } { 9.2 } \selectfont
    \raggedright \dim_zero:N \parindent \skip_zero:N \parskip \tex_everypar:D { }
    \int_set:Nn \tex_pretolerance:D { 9999 }
  }
\cs_new_protected:Npn \__reda_colour:n #1
  { \special { color~push~rgb~0.72~0.2~0.08 } #1 \special { color~pop } }
\cs_new_protected:Npn \__reda_put:nnn #1#2#3 { \put ( #1 , -\dim_eval:n {#2} ) {#3} }
\cs_new_protected:Npn \__reda_box:n #1
  {
    \vbox_set_top:Nn \l_reda_note_box
      {
        \dim_set_eq:NN \tex_hsize:D \l_reda_width_dim
        \dim_set_eq:NN \linewidth \tex_hsize:D
        \__reda_style: \mode_leave_vertical:
        \__reda_colour:n { \textbf {#1} } \enspace \tl_use:c { g_reda_short_#1_tl }
      }
  }
\cs_new_protected:Npn \__reda_height:n #1
  { \__reda_box:n {#1} \tl_set:cx { l_reda_height_#1_tl } { \dim_eval:n { \box_ht:N \l_reda_note_box + \box_dp:N \l_reda_note_box + 7pt } } }
\cs_new:Npn \__reda_y:n #1 { \tl_use:c { g_reda_#1_s_y_tl } }
\cs_new_protected:Npn \__reda_draw:
  {
    \seq_clear:N \l_reda_page_seq
    \seq_if_exist:cT { g_reda_page_ \int_use:N \g_reda_page_int _seq }
      {
        \seq_map_inline:cn { g_reda_page_ \int_use:N \g_reda_page_int _seq }
          {
            \str_if_eq:eeT { \tl_use:c { g_reda_##1_s_page_tl } } { \int_use:N \g_reda_page_int }
              { \seq_put_right:Nn \l_reda_page_seq {##1} }
          }
      }
    \seq_remove_duplicates:N \l_reda_page_seq
    \seq_sort:Nn \l_reda_page_seq
      {
        \dim_compare:nNnTF { \__reda_y:n {##1} } < { \__reda_y:n {##2} }
          { \sort_return_swapped: } { \sort_return_same: }
      }
    \dim_set:Nn \l_reda_width_dim { \g_reda_margin_dim - 1.1cm }
    \dim_set:Nn \l_reda_x_dim { \g_reda_page_dim + 0.4cm }
    % As many as fit, from the top.
    \dim_set:Nn \l_reda_free_dim { \pdfpageheight - 2.4cm }
    \seq_clear:N \l_reda_drawn_seq
    \seq_map_inline:Nn \l_reda_page_seq
      {
        \__reda_number:n {##1}
        \__reda_height:n {##1}
        \dim_compare:nNnF { \tl_use:c { l_reda_height_##1_tl } } > { \l_reda_free_dim }
          {
            \dim_sub:Nn \l_reda_free_dim { \tl_use:c { l_reda_height_##1_tl } }
            \seq_put_right:Nn \l_reda_drawn_seq {##1}
          }
      }
    % Each one beside its words, or below the one before it.
    \dim_set:Nn \l_reda_top_dim { 1cm }
    \seq_map_inline:Nn \l_reda_drawn_seq
      {
        \dim_set:Nn \l_reda_y_dim
          { \dim_max:nn { \l_reda_top_dim } { \pdfpageheight - \__reda_y:n {##1} - 7pt } }
        \tl_set:cx { l_reda_top_##1_tl } { \dim_use:N \l_reda_y_dim }
        \dim_set:Nn \l_reda_top_dim { \l_reda_y_dim + \tl_use:c { l_reda_height_##1_tl } }
      }
    % Those that are too low now push the others up.
    \dim_set:Nn \l_reda_top_dim { \pdfpageheight - 1cm }
    \seq_reverse:N \l_reda_drawn_seq
    \seq_map_inline:Nn \l_reda_drawn_seq
      {
        \dim_set:Nn \l_reda_y_dim
          {
            \dim_min:nn { \tl_use:c { l_reda_top_##1_tl } }
              { \l_reda_top_dim - \tl_use:c { l_reda_height_##1_tl } }
          }
        \dim_set_eq:NN \l_reda_top_dim \l_reda_y_dim
        \__reda_box:n {##1}
        \__reda_put:nnn { \l_reda_x_dim } { \l_reda_y_dim + \box_ht:N \l_reda_note_box }
          { \box_use_drop:N \l_reda_note_box }
        \tl_gset:cn { g_reda_state_##1_tl } { shown }
      }
    \int_compare:nNnF { \seq_count:N \l_reda_page_seq } = { \seq_count:N \l_reda_drawn_seq }
      {
        \__reda_put:nnn { \l_reda_x_dim } { \pdfpageheight - 0.6cm }
          { \hbox:n { \__reda_style: \itshape More~notes~are~on~the~last~page. } }
      }
  }
% A line below the words if they are on one line, or two small marks around them, and the number.
\cs_new_protected:Npn \__reda_number:n #1
  {
    \tl_set:Nn \l_tmpa_tl { s }
    \str_if_eq:eeT { \tl_if_exist:cT { g_reda_#1_e_page_tl } { \tl_use:c { g_reda_#1_e_page_tl } } }
      { \int_use:N \g_reda_page_int }
      {
        \tl_set:Nn \l_tmpa_tl { e }
        \dim_compare:nNnTF { \__reda_y:n {#1} } = { \tl_use:c { g_reda_#1_e_y_tl } }
          {
            \__reda_put:nnn { \tl_use:c { g_reda_#1_s_x_tl } }
              { \pdfpageheight - \__reda_y:n {#1} + 2pt }
              {
                \__reda_colour:n
                  {
                    \tex_vrule:D width \dim_max:nn { 0pt }
                      { \tl_use:c { g_reda_#1_e_x_tl } - \tl_use:c { g_reda_#1_s_x_tl } }
                      height~0.5pt \scan_stop:
                  }
              }
          }
          { \__reda_tick:nn {#1} { s } \__reda_tick:nn {#1} { e } }
      }
    \__reda_put:nnn { \tl_use:c { g_reda_#1_ \l_tmpa_tl _x_tl } + 0.6pt }
      { \pdfpageheight - \tl_use:c { g_reda_#1_ \l_tmpa_tl _y_tl } - 6.4pt }
      {
        \hbox:n
          {
            \__reda_style: \fontsize { 5 } { 5 } \selectfont
            \__reda_colour:n { \textbf {#1} }
          }
      }
  }
\cs_new_protected:Npn \__reda_tick:nn #1#2
  {
    \__reda_put:nnn { \tl_use:c { g_reda_#1_#2_x_tl } - 0.25pt }
      { \pdfpageheight - \tl_use:c { g_reda_#1_#2_y_tl } + 2pt }
      { \__reda_colour:n { \tex_vrule:D width~0.5pt~height~9pt \scan_stop: } }
  }
\cs_new_protected:Npn \__reda_list:
  {
    \bool_set_true:N \l_tmpa_bool
    \int_step_inline:nn { COUNT }
      {
        \bool_lazy_and:nnF
          { \str_if_eq_p:ee { \tl_use:c { g_reda_state_##1_tl } } { shown } }
          { ! \tl_if_exist_p:c { g_reda_long_##1_tl } }
          {
            \bool_if:NT \l_tmpa_bool
              {
                \bool_set_false:N \l_tmpa_bool
                \par \noindent { \normalfont \sffamily \Large \bfseries Notes \par } \medskip
              }
            \group_begin:
              \__reda_style: \fontsize { 9 } { 11.5 } \selectfont
              \noindent \__reda_colour:n { \textbf {##1} } \enspace
              \tl_use:c { g_reda_full_##1_tl } \medskip
            \group_end:
          }
      }
  }
\dim_new:N \g_reda_margin_dim
\dim_new:N \g_reda_page_dim
\dim_new:N \g_reda_wide_dim
\dim_gset:Nn \g_reda_margin_dim { MARGIN }
\AddToHook { shipout/before }
  {
    \int_gincr:N \g_reda_page_int
    % Without a size, the compiler makes a page in the size "letter".
    \dim_compare:nNnT { \pdfpageheight } = { 0pt } { \dim_gset:Nn \pdfpageheight { 11in } }
    \dim_compare:nNnT { \pdfpagewidth } = { 0pt } { \dim_gset:Nn \pdfpagewidth { 8.5in } }
    % A document can change the size later, so it is only added to a new one.
    \dim_compare:nNnF { \pdfpagewidth } = { \g_reda_wide_dim }
      {
        \dim_gset_eq:NN \g_reda_page_dim \pdfpagewidth
        \dim_gset:Nn \g_reda_wide_dim { \pdfpagewidth + \g_reda_margin_dim }
        \dim_gset_eq:NN \pdfpagewidth \g_reda_wide_dim
      }
  }
\AddToHook { shipout/foreground }
  {
    % Some classes write the size into the PDF themselves. The last one counts.
    \special { papersize = \dim_use:N \pdfpagewidth , \dim_use:N \pdfpageheight }
    \__reda_draw:
  }
\AtEndDocument { \clearpage \__reda_list: \clearpage }
\ExplSyntaxOff\makeatother
`;
