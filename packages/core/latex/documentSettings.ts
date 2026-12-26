/**
 * Reads and changes the settings of a document: what the "Document settings" panel shows.
 *
 * Every change touches only the code of that one setting. Code that is not understood stays
 * as it is and is listed as custom, so that the panel never hides that it is there.
 */

import { isVersionCode } from './versions.ts';
import { findCommands, groupEnd, preambleOf, type Command } from './commands.ts';
import { documentTitle } from './documentTitle.ts';
import { loadPackage } from './insertFloat.ts';
import type { Range } from './scanLatex.ts';
import { escapeText, type TextChange, type TextEdit } from './visualEdits.ts';

/** The settings that the panel can change. */
export type SettingName =
  | 'title'
  | 'author'
  | 'date'
  | 'fontSize'
  | 'paper'
  | 'margin'
  | 'lineSpacing'
  | 'columns'
  | 'pageNumbers'
  | 'citationStyle';

/**
 * The value of a setting. An empty text means that the document does not say it, so that
 * LaTeX chooses.
 */
export interface Setting {
  value: string;
  /** True if the panel would destroy something by changing it, such as a table of authors. */
  isCustom: boolean;
}

export interface DocumentSettings extends Record<SettingName, Setting> {
  /** False if the document has no list of references, so that a style has no effect. */
  hasReferences: boolean;
  /** Code before the text that the panel does not know. */
  custom: string[];
}

/** \date{\today}, written so that nobody types it by accident. */
export const TODAY = '\\today';
/** \date{}, which prints no date. An empty value already means "not set". */
export const NO_DATE = '\\nodate';

/** Classes with \maketitle, so that a title can be shown. */
const HAS_TITLE =
  /^(?:ext)?(?:article|report|book)$|^scr(?:artcl|reprt|book)$|^(?:IEEEtran|amsart|amsbook|memoir|proc)$/;
const FONT_SIZE = /^\d+(?:\.\d+)?pt$/;
const PAPER = /^(?:a4|a5|b5|letter|legal|executive)paper$/;
/** The options of geometry that decide about the margins. */
const MARGINS =
  /^(?:h?v?margin|h?margin|vmargin|left|right|top|bottom|inner|outer|lmargin|rmargin|tmargin|bmargin|text(?:width|height)|total|body|hscale|vscale|scale)$/;
const SPACING = /^(?:singlespacing|onehalfspacing|doublespacing|setstretch|linespread)$/;

const slice = (text: string, { from, to }: Range) => text.slice(from, to);

/** One entry of a list such as [11pt, a4paper]. */
export interface Option extends Range {
  key: string;
  value: string | null;
}

/** Splits options at the commas that are not in braces. */
export function optionsIn(text: string, list: Range | null | undefined): Option[] {
  if (!list) return [];
  const options: Option[] = [];
  let from = list.from;
  while (from <= list.to) {
    let to = from;
    while (to < list.to && text[to] !== ',') {
      // The comma of a small space, "\\,", is part of that command.
      if (text[to] === '\\') to += 2;
      else to = text[to] === '{' ? (groupEnd(text, to + 1) ?? list.to) + 1 : to + 1;
    }
    to = Math.min(to, list.to);
    const code = text.slice(from, to);
    const [key = '', ...value] = code.split('=');
    if (code.trim()) {
      options.push({
        from,
        to,
        key: key.trim(),
        value: value.length > 0 ? value.join('=').trim() : null,
      });
    }
    from = to + 1;
  }
  return options;
}

/** The commands before the text that this file knows. */
class Preamble {
  readonly text: string;
  readonly range: Range;
  readonly documentClass: Command;
  readonly commands: Command[];

  constructor(text: string, range: Range, documentClass: Command) {
    this.text = text;
    this.range = range;
    this.documentClass = documentClass;
    this.commands = findCommands(text, /^/, range);
  }

  static read(text: string): Preamble | null {
    const range = preambleOf(text);
    const documentClass = range && findCommands(text, /^documentclass$/, range)[0];
    return range && documentClass?.args[0] ? new Preamble(text, range, documentClass) : null;
  }

  get className(): string {
    return slice(this.text, this.documentClass.args[0]!).trim();
  }

  get classOptions(): Option[] {
    return optionsIn(this.text, this.documentClass.optional);
  }

  /** The last command with one of these names, because in LaTeX the last one counts. */
  last(names: RegExp): Command | undefined {
    return this.commands.findLast(({ name }) => names.test(name));
  }

  /** The command that loads only this package. */
  package(name: string): Command | undefined {
    return this.commands.find(
      (command) =>
        command.name === 'usepackage' &&
        command.args[0] &&
        slice(this.text, command.args[0])
          .split(',')
          .some((item) => item.trim() === name),
    );
  }

  /** Options of geometry, from both places where they can be. */
  get geometry(): { list: Range | null; options: Option[] }[] {
    const loaded = this.package('geometry');
    const later = this.commands.filter(({ name }) => name === 'geometry');
    return [loaded?.optional ?? null, ...later.map(({ args }) => args[0] ?? null)].map((list) => ({
      list,
      options: optionsIn(this.text, list),
    }));
  }
}

const setting = (value = '', isCustom = false): Setting => ({ value, isCustom });

/** Reads the argument of a command as text that a person can type. */
function readText(text: string, command: Command | undefined): Setting {
  const place = command?.args[0];
  if (!place) return setting();
  const code = slice(text, place).trim();
  const plain = documentTitle(`\\title{${code}}`) ?? '';
  return escapeText(plain) === code ? setting(plain) : setting(plain || code, true);
}

function readDate(text: string, command: Command | undefined): Setting {
  const place = command?.args[0];
  if (!place) return setting();
  const code = slice(text, place).trim();
  if (code === TODAY) return setting(TODAY);
  return code === '' ? setting(NO_DATE) : readText(text, command);
}

function readMargin(preamble: Preamble): Setting {
  const used = preamble.geometry
    .flatMap(({ options }) => options)
    .filter(({ key }) => MARGINS.test(key));
  const only = used.length === 1 ? used[0]! : null;
  if (only?.key === 'margin' && only.value) return setting(only.value);
  return used.length > 0
    ? setting(used.map(({ key, value }) => (value ? `${key}=${value}` : key)).join(', '), true)
    : setting();
}

function readSpacing(preamble: Preamble): Setting {
  const { text } = preamble;
  const command = preamble.last(SPACING);
  if (command) {
    if (command.name === 'singlespacing') return setting('1');
    if (command.name === 'onehalfspacing') return setting('1.5');
    if (command.name === 'doublespacing') return setting('2');
    const factor = command.args[0] ? slice(text, command.args[0]).trim() : '';
    // \linespread{1.5} is wider than \onehalfspacing, so it must not look the same.
    return setting(factor, command.name === 'linespread');
  }
  const option = optionsIn(text, preamble.package('setspace')?.optional)[0]?.key;
  if (option === 'onehalfspacing') return setting('1.5');
  if (option === 'doublespacing') return setting('2');
  return setting();
}

function readPageNumbers(preamble: Preamble): Setting {
  const { text } = preamble;
  const style = preamble.last(/^(?:pagestyle|pagenumbering)$/);
  const value = style?.args[0] ? slice(text, style.args[0]).trim() : '';
  if (value === 'gobble' || value === 'empty') return setting('none');
  if (preamble.package('fancyhdr')) return setting('fancyhdr', true);
  return !style || value === 'arabic' || value === 'plain' ? setting() : setting(value, true);
}

/** Two columns are the normal look of these classes. */
const hasTwoColumns = (className: string) => className === 'IEEEtran';

function readColumns(preamble: Preamble): Setting {
  const keys = preamble.classOptions.map(({ key }) => key);
  if (keys.includes('twocolumn')) return setting('2');
  if (keys.includes('onecolumn')) return setting('1');
  return setting(hasTwoColumns(preamble.className) ? '2' : '1');
}

/** Reads the settings, or null if the file is not a complete document. */
export function readSettingsOf(text: string): DocumentSettings | null {
  const preamble = Preamble.read(text);
  if (!preamble) return null;
  const style = findCommands(text, /^bibliographystyle$/).at(-1)?.args[0];
  const biblatex = preamble.package('biblatex');
  const biblatexStyle = optionsIn(text, biblatex?.optional).find(({ key }) => key === 'style');
  const paper = [...preamble.geometry.flatMap(({ options }) => options), ...preamble.classOptions]
    .map(({ key }) => key)
    .find((key) => PAPER.test(key));
  return {
    title: readText(text, preamble.last(/^title$/)),
    author: readText(text, preamble.last(/^author$/)),
    date: readDate(text, preamble.last(/^date$/)),
    fontSize: setting(preamble.classOptions.find(({ key }) => FONT_SIZE.test(key))?.key),
    paper: setting(paper),
    margin: readMargin(preamble),
    lineSpacing: readSpacing(preamble),
    columns: readColumns(preamble),
    pageNumbers: readPageNumbers(preamble),
    citationStyle: biblatex
      ? setting(biblatexStyle?.value ?? 'biblatex', true)
      : setting(style && slice(text, style).trim()),
    hasReferences:
      biblatex !== undefined || findCommands(text, /^bibliography$/).some(({ args }) => args[0]),
    custom: customCode(preamble),
  };
}

/** Lists the code that none of the settings above is about, one line for every command. */
function customCode(preamble: Preamble): string[] {
  const { text, range, documentClass, commands } = preamble;
  const isKnown = (command: Command): boolean => {
    if (command.from === documentClass.from) return true;
    if (/^(?:title|author|date|geometry|bibliographystyle)$/.test(command.name)) return true;
    if (SPACING.test(command.name)) return true;
    if (/^(?:pagestyle|pagenumbering)$/.test(command.name)) {
      return /^(?:gobble|empty|arabic|plain)$/.test(slice(text, command.args[0] ?? range).trim());
    }
    if (command.name !== 'usepackage' || !command.args[0]) return false;
    return /^(?:geometry|setspace)$/.test(slice(text, command.args[0]).trim());
  };
  // Known code and comments become spaces, and so do line breaks within one command.
  let rest = '';
  let at = range.from;
  const withoutComments = (code: string) => code.replace(/(?<!\\)%.*$/gm, '');
  for (const command of commands) {
    if (command.from < at) continue; // inside the argument of another one
    rest += withoutComments(text.slice(at, command.from));
    rest += isKnown(command) ? ' ' : withoutComments(slice(text, command)).replace(/\s+/g, ' ');
    at = command.to;
  }
  rest += withoutComments(text.slice(at, range.to));
  return rest
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !isVersionCode(line));
}

/** Collects the changes for one setting. */
class SettingEdit {
  readonly #preamble: Preamble;
  readonly changes: TextChange[] = [];

  constructor(preamble: Preamble) {
    this.#preamble = preamble;
  }

  replace(range: Range, insert: string): void {
    this.changes.push({ from: range.from, to: range.to, insert });
  }

  /** Removes code, with its line if nothing else is on it. */
  remove({ from, to }: Range): void {
    const { text } = this.#preamble;
    const start = text.lastIndexOf('\n', from - 1) + 1;
    const end = text.indexOf('\n', to);
    const isAlone = end !== -1 && !text.slice(start, from).trim() && !text.slice(to, end).trim();
    this.replace(isAlone ? { from: start, to: end + 1 } : { from, to }, '');
  }

  /** Adds a line at the end of the settings. */
  addLine(line: string): void {
    const { text, range } = this.#preamble;
    const start = text.lastIndexOf('\n', range.to - 1) + 1;
    const isOwnLine = !text.slice(start, range.to).trim();
    const at = isOwnLine ? start : range.to;
    // Before the empty line that usually separates the settings from the text.
    const gap = /\n[ \t]*\n[ \t]*$/.exec(text.slice(0, at));
    const place = gap ? gap.index + 1 : at;
    this.replace({ from: place, to: place }, isOwnLine ? `${line}\n` : `\n${line}\n`);
  }

  loadPackage(name: string): void {
    const change = loadPackage(slice(this.#preamble.text, this.#preamble.range), name);
    if (change) this.changes.push(change);
  }

  /** Replaces the class options that match with another one, or only removes them. */
  classOption(isOld: (key: string) => boolean, option: string | null): void {
    const { documentClass, classOptions } = this.#preamble;
    const kept = classOptions.filter(({ key }) => !isOld(key));
    const list = kept.map((item) => slice(this.#preamble.text, item).trim());
    if (option) list.push(option);
    const { optional } = documentClass;
    const code = list.join(',');
    if (optional) {
      // Without options, the brackets go too.
      if (code) this.replace(optional, code);
      else this.replace({ from: optional.from - 1, to: optional.to + 1 }, '');
    } else if (code) {
      const at = documentClass.from + '\\documentclass'.length;
      this.replace({ from: at, to: at }, `[${code}]`);
    }
  }
}

function changeText(preamble: Preamble, edit: SettingEdit, name: string, code: string | null) {
  const command = preamble.last(new RegExp(`^${name}$`));
  if (code === null) {
    if (command) edit.remove(command);
  } else if (command?.args[0]) edit.replace(command.args[0], code);
  else edit.addLine(`\\${name}{${code}}`);
}

function changeMargin(preamble: Preamble, edit: SettingEdit, value: string): void {
  const loaded = preamble.package('geometry');
  if (!loaded) {
    if (value) {
      edit.loadPackage('geometry');
      edit.addLine(`\\geometry{margin=${value}}`);
    }
    return;
  }
  // The first place that has margins gets the new one, and the others lose theirs.
  const places = preamble.geometry;
  const target = Math.max(
    places.findIndex(({ options }) => options.some(({ key }) => MARGINS.test(key))),
    0,
  );
  const lists = places.map(({ options }, index) => {
    const kept = options
      .filter(({ key }) => !MARGINS.test(key))
      .map((option) => slice(preamble.text, option).trim());
    return [...(index === target && value ? [`margin=${value}`] : []), ...kept].join(',');
  });
  const later = preamble.commands.filter(({ name }) => name === 'geometry');
  later.forEach((command, index) => {
    const code = lists[index + 1]!;
    if (!code) edit.remove(command);
    else if (command.args[0]) edit.replace(command.args[0], code);
  });
  const isAlone = slice(preamble.text, loaded.args[0]!).trim() === 'geometry';
  // geometry has margins of its own, so without options it would not mean "as LaTeX does".
  if (isAlone && lists.every((code) => !code)) {
    edit.remove(loaded);
    return;
  }
  const { optional } = loaded;
  const code = lists[0]!;
  if (optional && code) edit.replace(optional, code);
  else if (optional) edit.replace({ from: optional.from - 1, to: optional.to + 1 }, '');
  else if (code) {
    const at = loaded.from + '\\usepackage'.length;
    edit.replace({ from: at, to: at }, `[${code}]`);
  }
}

function changeSpacing(preamble: Preamble, edit: SettingEdit, value: string): void {
  for (const command of preamble.commands) if (SPACING.test(command.name)) edit.remove(command);
  const loaded = preamble.package('setspace');
  if (loaded?.optional) {
    edit.replace({ from: loaded.optional.from - 1, to: loaded.optional.to + 1 }, '');
  }
  if (!value || value === '1') return;
  edit.loadPackage('setspace');
  edit.addLine(
    value === '1.5'
      ? '\\onehalfspacing'
      : value === '2'
        ? '\\doublespacing'
        : `\\setstretch{${value}}`,
  );
}

function changePaper(preamble: Preamble, edit: SettingEdit, value: string): void {
  // geometry wins over the class, so the paper must not stay there.
  for (const { list, options } of preamble.geometry) {
    if (!list || !options.some(({ key }) => PAPER.test(key))) continue;
    const kept = options.filter(({ key }) => !PAPER.test(key));
    edit.replace(list, kept.map((option) => slice(preamble.text, option).trim()).join(','));
  }
  edit.classOption((key) => PAPER.test(key), value || null);
}

/** Checks a value that a person typed, such as "2.5 cm". Returns it for LaTeX, or null. */
export function readLength(typed: string): string | null {
  const match = /^\s*(\d+(?:[.,]\d+)?|[.,]\d+)\s*(cm|mm|in|pt|"|inch(?:es)?)\s*$/i.exec(typed);
  if (!match) return null;
  const unit = match[2]!.toLowerCase();
  return match[1]!.replace(',', '.') + (/^(?:cm|mm|pt)$/.test(unit) ? unit : 'in');
}

/**
 * Changes one setting.
 *
 * @param value As in {@link Setting}: an empty text removes the setting. Text such as the
 *   title is written so that LaTeX prints exactly these characters.
 * @returns Null if there is nothing to change or the file is not a complete document.
 */
export function changeSetting(text: string, name: SettingName, value: string): TextEdit | null {
  const preamble = Preamble.read(text);
  if (!preamble) return null;
  const edit = new SettingEdit(preamble);
  switch (name) {
    case 'title':
    case 'author': {
      const typed = value.replace(/\s+/g, ' ').trim();
      changeText(preamble, edit, name, typed ? escapeText(typed) : null);
      const isShown = findCommands(text, /^(?:maketitle|titlepage)$/).length > 0;
      if (typed && name === 'title' && !isShown && !preamble.last(/^title$/)) {
        // Without it, a title would change nothing in the PDF.
        const begin = findCommands(text, /^begin$/, {
          from: preamble.range.to,
          to: text.length,
        })[0];
        if (begin && HAS_TITLE.test(preamble.className)) {
          edit.replace({ from: begin.to, to: begin.to }, '\n\\maketitle');
        }
      }
      break;
    }
    case 'date':
      changeText(
        preamble,
        edit,
        name,
        value === '' ? null : value === TODAY ? TODAY : value === NO_DATE ? '' : escapeText(value),
      );
      break;
    case 'fontSize':
      edit.classOption((key) => FONT_SIZE.test(key), value || null);
      break;
    case 'paper':
      changePaper(preamble, edit, value);
      break;
    case 'columns': {
      const isDefault = (value === '2') === hasTwoColumns(preamble.className);
      const option = value === '2' ? 'twocolumn' : 'onecolumn';
      edit.classOption((key) => /^(?:one|two)column$/.test(key), isDefault ? null : option);
      break;
    }
    case 'margin':
      changeMargin(preamble, edit, value);
      break;
    case 'lineSpacing':
      changeSpacing(preamble, edit, value);
      break;
    case 'pageNumbers':
      for (const command of preamble.commands) {
        if (!/^(?:pagestyle|pagenumbering)$/.test(command.name) || !command.args[0]) continue;
        if (/^(?:gobble|empty)$/.test(slice(text, command.args[0]).trim())) edit.remove(command);
      }
      // \pagestyle{empty} would still print a number on the page with the title.
      if (value === 'none') edit.addLine('\\pagenumbering{gobble}');
      break;
    case 'citationStyle': {
      const style = findCommands(text, /^bibliographystyle$/).at(-1);
      const list = findCommands(text, /^bibliography$/).at(-1);
      if (style?.args[0]) edit.replace(style.args[0], value);
      else if (list) {
        edit.replace({ from: list.from, to: list.from }, `\\bibliographystyle{${value}}\n`);
      }
      break;
    }
  }
  return finish(text, edit.changes);
}

/** Sorts the changes, joins insertions at the same place and leaves out those without effect. */
function finish(text: string, changes: readonly TextChange[]): TextEdit | null {
  const result: TextChange[] = [];
  for (const change of [...changes].sort((a, b) => a.from - b.from || a.to - b.to)) {
    const last = result.at(-1);
    if (last && change.from <= last.to) {
      last.insert += change.insert;
      last.to = Math.max(last.to, change.to);
    } else result.push({ ...change });
  }
  const real = result.filter(({ from, to, insert }) => text.slice(from, to) !== insert);
  return real.length > 0 ? { changes: real } : null;
}
