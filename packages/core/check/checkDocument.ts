/**
 * Looks for things that LaTeX accepts, but that should not be in a document that is handed in.
 *
 * Every finding is a Diagnostic, so the interface shows it like the problems of a compile.
 */

import type { Diagnostic } from '../diagnostics/diagnostic.ts';
import { findCommands } from '../latex/commands.ts';
import { listingOption } from '../latex/listing.ts';
import { findNotes, placeOfNote } from '../latex/notes.ts';
import { scanLatex, type LatexNode } from '../latex/scanLatex.ts';
import { describeSymbols } from '../latex/symbolList.ts';
import { symbolName, type DocumentSymbol } from '../latex/symbols.ts';
import {
  knowDocument,
  numberDocument,
  targetName,
  targetTitle,
  type PlacedTarget,
} from '../latex/targets.ts';
import { maskCode } from '../latex/visibleText.ts';
import type { DocumentInfo } from '../project/documentInfo.ts';

/** Something to look at before the document is handed in. */
export interface Finding extends Diagnostic {
  /** Stays the same when lines are added before it, so that Reda can remember to ignore it. */
  id: string;
  /** False for errors, which cannot be left as they are. */
  canIgnore: boolean;
}

/** An image whose dots are too large on paper. */
export interface BlurryImage {
  /** The file with the \includegraphics command. */
  file: string;
  /** The position of the command in it. */
  from: number;
  /** The image, as the document names it. */
  name: string;
  /** Dots per inch at the size in the PDF. */
  resolution: number;
}

/** What is known about the document besides its text. */
export interface CheckFacts {
  info: DocumentInfo;
  /** Problems of the last compile. */
  diagnostics: readonly Diagnostic[];
  images: readonly BlurryImage[];
}

/** Images with fewer dots per inch look blurry on paper. */
export const SHARP_RESOLUTION = 150;

const NOTE = /(?<![\p{L}\p{N}])(?:TODO|FIXME|TBD|XXX+|\?\?\?+|[Ll]orem ipsum)(?![\p{L}\p{N}])/gu;
const NOTE_COMMAND = /^(?:todo|fixme|missingfigure|lipsum|blindtext)$/;
const REPEATED = /(?<![\p{L}\p{N}'’-])(\p{L}+)([ \t]+|[ \t]*\n[ \t]*)(\1)(?![\p{L}\p{N}'’-])/giu;
/** Words that are correct twice: "the fact that that load ...", "he had had". */
const CORRECT_TWICE = new Set(['that', 'had']);
const FLOAT = /^\\begin\s*\{(figure|table)\*?\}/;

/** One file with what is needed to describe a place in it. */
interface Source {
  file: string;
  text: string;
  nodes: LatexNode[];
}

/** Lists everything that needs a look, in the order of the document. */
export function checkDocument(facts: CheckFacts): Finding[] {
  const { info } = facts;
  const sources = info.sources.map(({ file, text }) => ({ file, text, nodes: scanLatex(text) }));
  return withUniqueIds([
    ...compileFindings(facts.diagnostics),
    ...findOpenNotes(sources),
    ...findOpenSymbols(sources, info.rootFile),
    ...sources.flatMap((source) =>
      [
        ...findDraftWords(source),
        ...findRepeatedWords(source),
        ...findMissingCaptions(source),
        ...findUnmentioned(source, info),
        ...findBlurryImages(source, facts.images),
      ].sort((a, b) => a.line! - b.line!),
    ),
  ]);
}

/** Tells about the notes of the user and readers, all together. */
function findOpenNotes(sources: readonly Source[]): Finding[] {
  const notes = sources.flatMap((source) =>
    findNotes(source.text, source.nodes).map((note) => ({ source, note })),
  );
  const [first] = notes;
  if (!first) return [];
  const title =
    notes.length === 1 ? 'There is 1 open note' : `There are ${notes.length} open notes`;
  return [
    at(first.source, placeOfNote(first.note).from, {
      // After a new note, an ignored finding comes back.
      id: `open-notes:${notes.length}`,
      title,
      explanation: 'Notes are never in the PDF, but someone may still wait for an answer.',
    }),
  ];
}

/** With more of the same kind, one finding names all of them, so that the list stays short. */
const MAX_SINGLE_SYMBOLS = 5;

/** Compares the equations with the list of symbols, if the document has one. */
function findOpenSymbols(sources: readonly Source[], rootFile: string): Finding[] {
  const { list, listed, missing } = describeSymbols(sources, rootFile);
  // A table that Reda cannot read says nothing about what is missing in it.
  if (!list || list.tables.length === 0) return [];
  const unexplained = listed.flatMap(({ row, use }) => (use && row.meaning === '' ? [use] : []));
  const placeOf = ({ file, from }: DocumentSymbol): [Source, number] => [
    sources.find((source) => source.file === file)!,
    from,
  ];
  const describe = (
    symbols: readonly DocumentSymbol[],
    id: string,
    [one, many]: readonly [string, string],
    [explainOne, explainMany]: readonly [string, string],
  ) => {
    if (symbols.length <= MAX_SINGLE_SYMBOLS) {
      return symbols.map((symbol) =>
        at(...placeOf(symbol), {
          id: `${id}:${symbol.key}`,
          title: `\`${symbolName(symbol.key)}\` ${one}`,
          explanation: explainOne,
        }),
      );
    }
    const names = symbols.map(({ key }) => `\`${symbolName(key)}\``).join(', ');
    return [
      at(...placeOf(symbols[0]!), {
        // With another symbol, an ignored finding comes back.
        id: `${id}:${symbols.map(({ key }) => key).join(' ')}`,
        title: `${symbols.length} symbols ${many}`,
        explanation: `${names}. ${explainMany}`,
      }),
    ];
  };
  return [
    ...describe(
      missing,
      'symbol-missing',
      ['is not in the symbol list', 'are not in the symbol list'],
      [
        'Use Insert, Symbol list to add it, or to leave it out.',
        'Use Insert, Symbol list to add them, or to leave them out.',
      ],
    ),
    ...describe(
      unexplained,
      'symbol-meaning',
      ['has no meaning in the symbol list', 'have no meaning in the symbol list'],
      [
        'Use Insert, Symbol list to write what it stands for.',
        'Use Insert, Symbol list to write what they stand for.',
      ],
    ),
  ];
}

/** Two equal findings, such as the same repeated word, are ignored one by one. */
function withUniqueIds(findings: Finding[]): Finding[] {
  const counts = new Map<string, number>();
  return findings.map((finding) => {
    const count = (counts.get(finding.id) ?? 0) + 1;
    counts.set(finding.id, count);
    return count === 1 ? finding : { ...finding, id: `${finding.id}#${count}` };
  });
}

function compileFindings(diagnostics: readonly Diagnostic[]): Finding[] {
  const findings = diagnostics.map((diagnostic): Finding => {
    const { file, title, kind } = diagnostic;
    // The PDF does not say what the author wrote, so this is as bad as an error here.
    if (kind === 'missing-character') {
      return {
        ...diagnostic,
        severity: 'error',
        id: `character:${file}:${title}`,
        canIgnore: false,
      };
    }
    return {
      ...diagnostic,
      // The log text has line numbers, which change.
      id: `compile:${file}:${title}`,
      canIgnore: diagnostic.severity !== 'error',
    };
  });
  return findings.sort((a, b) => Number(a.canIgnore) - Number(b.canIgnore));
}

/** Describes a finding at a position. */
function at(
  { file, text }: Source,
  position: number,
  { id, ...rest }: Pick<Finding, 'id' | 'title' | 'explanation' | 'fix'>,
): Finding {
  const start = text.lastIndexOf('\n', position - 1) + 1;
  const end = text.indexOf('\n', position);
  return {
    file,
    line: lineOf(text, position),
    severity: 'warning',
    raw: text.slice(start, end === -1 ? text.length : end).trim(),
    canIgnore: true,
    id: `${id}:${file}`,
    ...rest,
  };
}

const lineOf = (text: string, position: number) => text.slice(0, position).split('\n').length;

function findDraftWords(source: Source): Finding[] {
  const { text, nodes } = source;
  const visible = maskCode(text, nodes);
  const words = [...visible.matchAll(NOTE)].map(({ 0: word, index }) =>
    at(source, index, {
      id: `note:${word}:${visible.slice(index, index + 60).replace(/\s+/g, ' ')}`,
      title: `\`${word}\` is still in the text`,
      explanation: 'It looks like a note to yourself. The PDF shows it.',
    }),
  );
  const body = nodes.find((node) => node.kind === 'frame' && node.part === 'start')?.to ?? 0;
  const commands = findCommands(text, NOTE_COMMAND)
    .filter(({ from }) => from >= body)
    .map(({ name, from, to }) =>
      at(source, from, {
        id: `note:${text.slice(from, to)}`,
        title: `\`\\${name}\` is still in the text`,
        explanation: 'This command is for drafts. The PDF shows it.',
      }),
    );
  return [...words, ...commands];
}

function findRepeatedWords(source: Source): Finding[] {
  const visible = maskCode(source.text, source.nodes);
  return [...visible.matchAll(REPEATED)].flatMap(
    ({ 0: found, 1: word = '', 2: gap = '', index }) => {
      if (CORRECT_TWICE.has(word.toLowerCase())) return [];
      const lineStart = visible.lastIndexOf('\n', index) + 1;
      const after = visible.slice(index + found.length).split('\n', 1)[0]!;
      const context = `${visible.slice(Math.max(lineStart, index - 20), index)}${found}${after.slice(0, 20)}`;
      const line = lineOf(source.text, index);
      return [
        at(source, index, {
          id: `repeated:${context}`,
          title: `\`${word}\` is written twice`,
          // One line at a time is all that a fix can change.
          ...(!gap.includes('\n') && {
            fix: { label: 'Remove one', line, find: found, replace: word },
          }),
        }),
      ];
    },
  );
}

function findMissingCaptions(source: Source): Finding[] {
  const { text, nodes } = source;
  return nodes.flatMap((node) => {
    const code = text.slice(node.from, node.to);
    // Only for program code from a file: a few lines between the text often need no caption.
    if (node.kind === 'listing') {
      if (listingOption(node, 'caption')) return [];
      return [missingCaption(source, node, 'program code', node.caption !== null)];
    }
    const kind = FLOAT.exec(code)?.[1];
    if (!kind) return [];
    // The parts (a), (b) and so on need no captions of their own, and theirs give no number.
    const whole = code.replace(
      /\\begin\s*\{(subfigure|subtable)\}[\s\S]*?\\end\s*\{\1\}/g,
      (part) => ' '.repeat(part.length),
    );
    const captions = findCommands(whole, /^(?:caption|captionof)\*?$/);
    const isWritten = captions.some(({ args }) => {
      const last = args.at(-1);
      return last && code.slice(last.from, last.to).trim() !== '';
    });
    if (isWritten) return [];
    return [missingCaption(source, node, kind, captions.length > 0)];
  });
}

/** Tells about a part without a caption. */
function missingCaption(source: Source, node: LatexNode, kind: string, isEmpty: boolean): Finding {
  const code = source.text.slice(node.from, node.to);
  return at(source, node.from, {
    id: `caption:${code.slice(0, 400).replace(/\s+/g, ' ')}`,
    title: `This ${kind} has ${isEmpty ? 'an empty' : 'no'} caption`,
    explanation: 'A caption says what the reader sees, and gives it a number to refer to.',
  });
}

/** Finds figures, tables and files with program code that no text refers to. */
function findUnmentioned(source: Source, info: DocumentInfo): Finding[] {
  const mentioned = new Set(
    info.sources.flatMap(({ text }) =>
      findCommands(text, /^(?:[a-zA-Z]*ref|hyperref)\*?$/).flatMap(({ args, optional }) =>
        [...args, ...(optional ? [optional] : [])].flatMap(({ from, to }) =>
          text
            .slice(from, to)
            .split(',')
            .map((label) => label.trim()),
        ),
      ),
    ),
  );
  const targets = numberDocument(knowDocument(info), source.file, source.text, source.nodes);
  return targets.flatMap((target) => {
    const code = source.text.slice(target.from, target.to);
    const isFloat =
      target.kind === 'figure' ||
      target.kind === 'table' ||
      (target.kind === 'listing' && code.startsWith('\\lstinputlisting'));
    if (!isFloat || target.file !== source.file || !target.isNumbered) return [];
    // An empty caption has its own finding.
    if (target.title === '') return [];
    // A figure is also mentioned by the label of a smaller figure in it.
    const labels = [
      ...target.labels,
      ...[...code.matchAll(/\\label\s*\{([^{}]*)\}/g)].map((match) => match[1]!.trim()),
    ];
    if (labels.some((label) => mentioned.has(label))) return [];
    return [
      at(source, target.from, {
        id: `unmentioned:${target.title}`,
        title: `${nameOf(target)} is not mentioned in the text`,
        explanation: `"${targetTitle(target)}". Readers look at it when the text tells them to. Use Insert, Reference.`,
      }),
    ];
  });
}

const nameOf = (target: PlacedTarget) =>
  target.number ? `${targetName(target)} ${target.number}` : `A ${target.kind}`;

function findBlurryImages(source: Source, images: readonly BlurryImage[]): Finding[] {
  return images
    .filter(({ file }) => file === source.file)
    .map(({ name, from, resolution }) =>
      at(source, from, {
        id: `blurry:${name}`,
        title: `\`${name}\` prints at ${Math.round(resolution)} dots per inch`,
        explanation: `${SHARP_RESOLUTION} or more looks sharp. Make the image smaller, or use a larger file.`,
      }),
    );
}
