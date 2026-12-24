/**
 * Looks for things that LaTeX accepts, but that should not be in a document that is handed in.
 *
 * Every finding is a Diagnostic, so the interface shows it like the problems of a compile.
 */

import type { Diagnostic } from '../diagnostics/diagnostic.ts';
import { findCommands } from '../latex/commands.ts';
import { scanLatex, type LatexNode } from '../latex/scanLatex.ts';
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

/** The most words or pages that a document may have. */
export interface LengthLimit {
  unit: 'words' | 'pages';
  value: number;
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
  words: number;
  pages: number | null;
  limit: LengthLimit | null;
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
    ...checkLength(facts),
    ...sources.flatMap((source) =>
      [
        ...findNotes(source),
        ...findRepeatedWords(source),
        ...findMissingCaptions(source),
        ...findUnmentioned(source, info),
        ...findBlurryImages(source, facts.images),
      ].sort((a, b) => a.line! - b.line!),
    ),
  ]);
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
  return diagnostics.map((diagnostic) => ({
    ...diagnostic,
    // The log text has line numbers, which change.
    id: `compile:${diagnostic.file}:${diagnostic.title}`,
    canIgnore: diagnostic.severity !== 'error',
  }));
}

function checkLength({ info, words, pages, limit }: CheckFacts): Finding[] {
  const used = limit?.unit === 'pages' ? pages : words;
  if (!limit || used === null || used <= limit.value) return [];
  return [
    {
      id: 'length',
      canIgnore: true,
      file: info.rootFile,
      line: null,
      severity: 'warning',
      raw: '',
      title: `The document has ${used} ${limit.unit}, but the limit is ${limit.value}`,
      explanation: 'The limit is the one that you set in the bar at the bottom.',
    },
  ];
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

function findNotes(source: Source): Finding[] {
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
    const kind = FLOAT.exec(code)?.[1];
    if (!kind) return [];
    const captions = findCommands(code, /^(?:caption|captionof)\*?$/);
    const isWritten = captions.some(({ args }) => {
      const last = args.at(-1);
      return last && code.slice(last.from, last.to).trim() !== '';
    });
    if (isWritten) return [];
    return [
      at(source, node.from, {
        id: `caption:${code.slice(0, 400).replace(/\s+/g, ' ')}`,
        title: `This ${kind} has ${captions.length > 0 ? 'an empty' : 'no'} caption`,
        explanation: 'A caption says what the reader sees, and gives it a number to refer to.',
      }),
    ];
  });
}

/** Finds figures and tables that no text refers to. */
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
    const isFloat = target.kind === 'figure' || target.kind === 'table';
    if (!isFloat || target.file !== source.file || !target.isNumbered) return [];
    // An empty caption has its own finding.
    if (target.title === '') return [];
    // A figure is also mentioned by the label of a smaller figure in it.
    const code = source.text.slice(target.from, target.to);
    const labels = [...code.matchAll(/\\label\s*\{([^{}]*)\}/g)].map((match) => match[1]!.trim());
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
