/** Tests how notes are written, find their words again, and follow the edits of the visual view. */

import { describe, expect, it } from 'vitest';
import { cleanNoteText, readNotes, writeNote } from './noteFormat.ts';
import {
  addNote,
  answerNote,
  changeNote,
  findNotes,
  keepNotes,
  noteBlocks,
  notesOn,
  removeNote,
  splitNotes,
} from './notes.ts';
import { scanLatex, withoutLines, type Range } from './scanLatex.ts';
import {
  backspace,
  copyVisible,
  enter,
  replaceVisible,
  textPosition,
  toggleList,
  type TextEdit,
} from './visualEdits.ts';
import { countWords } from './visibleText.ts';

const R = String.raw;
const document = (body: string) =>
  `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;

const apply = (text: string, { changes }: Pick<TextEdit, 'changes'>) =>
  changes.reduceRight(
    (result, { from, to, insert }) => result.slice(0, from) + insert + result.slice(to),
    text,
  );
const rangeOf = (text: string, words: string, nth = 1): Range => {
  // Behind the settings, and never in the lines of a note.
  const start = text.indexOf('\\begin{document}');
  let from = Math.max(start === -1 ? -1 : start + 15, (readNotes(text).at(-1)?.to ?? 0) - 1);
  for (let count = 0; count < nth; count++) from = text.indexOf(words, from + 1);
  return { from, to: from + words.length };
};
/** Adds a note on some words, with a text. */
function noted(text: string, words: string, note = 'Why?', nth = 1): string {
  const added = addNote(text, rangeOf(text, words, nth), 'You')!;
  const empty = apply(text, added.edit);
  const [placed] = readNotes(empty.slice(added.at));
  const at = { ...placed!, from: placed!.from + added.at, to: placed!.to + added.at };
  return apply(empty, changeNote(empty, at, { text: note })!);
}
/** The words that each note is about now. */
const wordsOf = (text: string) =>
  findNotes(text).map(({ words }) => words && text.slice(words.from, words.to));
/** An edit as the visual view makes it. */
function edited(text: string, edit: TextEdit | null): { text: string; removed: number } {
  const next = apply(text, edit!);
  const repair = keepNotes(text, edit!.changes);
  return { text: apply(next, repair), removed: repair.removed };
}
const withoutNotes = (text: string) => splitNotes(text).text;

describe('the format', () => {
  it('is a comment that a person can read', () => {
    const text = document('First one.\n\nThe beam bends. It is long.');
    const result = noted(text, 'beam bends', 'Shorter?\nOr leave it out.');
    const answered = apply(
      result,
      answerNote(result, findNotes(result)[0]!, 'AI assistant', 'Done.')!,
    );
    expect(answered).toBe(
      document(
        'First one.\n\n% Note by You on "beam bends"\n% | Shorter?\n% | Or leave it out.\n% Answer by AI assistant\n% | Done.\nThe beam bends. It is long.',
      ),
    );
  });

  it.each([
    'plain',
    '',
    'two\nlines',
    '\n\nempty lines around\n\n',
    '100 % of it, \\alpha \\end{document} } {',
    'a --> b "quoted" on "x" (place 3)',
    '% | already a comment\n% Note by Me\n% Answer by Me',
    '!TEX root = other.tex',
    '   spaces at the start and end   ',
    '\ttab',
    '“Ünï” 漢字 🙂 e\u0301',
    '\\begin{verbatim}\n\\end{lstlisting}',
    'long '.repeat(3000).trim(),
  ])('keeps every text: %j', (text) => {
    const note = { author: 'Ann B.', quote: 'say "x" (place 2)', place: 3, text, answers: [] };
    const answers = [{ author: 'You', text }];
    const written = `A.\n\n${writeNote({ ...note, answers })}B.\n`;
    expect(readNotes(written)).toMatchObject([{ ...note, answers }]);
    expect(withoutNotes(written)).toBe('A.\n\nB.\n');
    expect(
      written
        .split('\n')
        .slice(2, -2)
        .every((line) => line.startsWith('%')),
    ).toBe(true);
  });

  it('turns unusual line breaks into normal ones', () => {
    expect(cleanNoteText('a\r\nb\rc\u2028d\u0085e\0f')).toBe('a\nb\nc\nd\nef');
  });

  it('leaves other comments alone, and listings that print them', () => {
    const others = [
      '% Note by the author',
      '% Note by me on page 3\n% | a',
      '% | x',
      '\\begin{verbatim}\n% Note by You\n% | x\n\\end{verbatim}',
      '\\begin{comment}\n% Note by You\n% | x\n\\end{comment}',
    ];
    expect(readNotes(others.join('\n\n')).map(({ author }) => author)).toEqual(['me on page 3']);
    expect(readNotes('text % Note by You\n% | x\n')).toEqual([]);
  });

  it('accepts comments that another editor has moved or marked twice', () => {
    expect(readNotes('  %% Note by You on "a b"  \n  %%| one\n%\t|  two\nText')).toMatchObject([
      { author: 'You', quote: 'a b', text: 'one\n two' },
    ]);
  });
});

it('reads files with the line breaks of Windows', () => {
  const text = noted(document('A.\n\nThe beam\nbends.'), 'The beam\nbends', 'a\n\nb');
  const windows = text.replaceAll('\n', '\r\n');
  expect(findNotes(windows)[0]).toMatchObject({ quote: 'The beam bends', text: 'a\n\nb' });
  expect(wordsOf(windows)).toEqual(['The beam\r\nbends']);
  expect(splitNotes(windows).text).toBe(withoutNotes(text).replaceAll('\n', '\r\n'));
});

describe('the place of a note', () => {
  const at = (body: string, words: string) => {
    const text = document(body);
    return noted(text, words, 'x')
      .replace(/\\documentclass.*\n.*\n/, '')
      .replace(/\n\\end\{document\}\n$/, '');
  };
  const N = (words: string) => `% Note by You on "${words}"\n% | x\n`;

  it('is above the paragraph, also with hard line breaks', () => {
    expect(at('A.\n\nOne two\nthree four.', 'two\nthree')).toBe(
      `A.\n\n${N('two three')}One two\nthree four.`,
    );
  });

  it.each([
    [R`\section{A title}` + '\nText.', 'title', 0],
    [R`\section{A}` + '\nText.', 'Text', 1],
    ['\\begin{itemize}\n  \\item One\n  \\item Two\n\\end{itemize}', 'One', 1],
    ['\\begin{itemize}\n  \\item One\n  \\item Two\n\\end{itemize}', 'Two', 2],
    ['Text\n\\begin{equation}\n  a = b\n\\end{equation}\nwhere it ends.', 'a = b', 1],
    ['Text\n\\begin{equation}\n  a = b\n\\end{equation}\nwhere it ends.', 'where', 4],
    ['\\begin{quote}\nSaid.\n\\end{quote}', 'Said', 1],
    ['\\begin{verbatim}\n% a\n\ncode\n\\end{verbatim}', 'code', 0],
    ['A \\footnote{One.\n\nTwo.} b', 'Two', 0],
    ['\\begin{theorem}\nOne.\n\nTwo.\n\\end{theorem}', 'Two', 0],
    ['\\begin{tabular}{ll}\n a & b \\\\\n c & d\n\\end{tabular}', 'd', 0],
    ['\\begin{figure}\n\\includegraphics{a}\n\\caption{Words}\n\\end{figure}', 'Words', 0],
    ['\\noindent A text', 'text', 0],
    ['\\newpage\nA text', 'text', 1],
  ])('never is inside other code: %j, %j', (body, words, line) => {
    const lines = body.split('\n');
    const shown = findNotes(document(at(body, words)));
    expect(at(body, words)).toBe(
      [...lines.slice(0, line), N(words).trimEnd(), ...lines.slice(line)].join('\n'),
    );
    expect(shown[0]!.words).not.toBeNull();
  });

  it('is nowhere in the settings, on an empty line, or beside \\begin{document}', () => {
    const text = '\\documentclass{a}\n\\title{T}\n\\begin{document}Hi\n\n\nB\n\\end{document}\n';
    for (const words of ['T}', 'Hi', '\n\nB']) {
      const from = text.indexOf(words);
      expect(addNote(text, { from: from + 1, to: from + 1 }, 'You')).toBeNull();
    }
  });

  it('can be the whole paragraph', () => {
    const text = document('One two.');
    const { from } = rangeOf(text, 'two');
    const added = apply(text, addNote(text, { from, to: from }, 'You')!.edit);
    expect(added).toContain('\n% Note by You\n% |\nOne two.');
    expect(findNotes(added)[0]).toMatchObject({ quote: null, words: null, text: '' });
  });

  it('finds the words again whatever is around them', () => {
    const text = document(R`The \textbf{big beam} bends by 5\,\% -- a \emph{lot}.`);
    const result = noted(text, R`beam} bends by 5\,\% -- a \emph{lot`);
    expect(result).toContain('on "beam bends by 5 % – a lot"');
    expect(wordsOf(result)).toEqual([R`beam} bends by 5\,\% -- a \emph{lot`]);
    const other = result
      .replace(R`\textbf{big beam}`, R`big \emph{beam}`)
      .replace(R`} bends by`, '} bends\nby');
    expect(wordsOf(other)).toEqual(['beam} bends\nby 5\\,\\% -- a \\emph{lot']);
  });

  it('tells the same words apart', () => {
    const text = document('The load and the beam and the end.');
    const result = noted(text, 'the', 'x', 2);
    expect(result).toContain('on "the" (place 2)');
    expect(findNotes(result)[0]!.words!.from).toBe(result.lastIndexOf('the'));
  });

  it('shortens a long quote, and finds all of it', () => {
    const words = Array.from({ length: 80 }, (_, index) => `word${index}`).join(' ');
    const result = noted(document(`Start ${words} end.`), words);
    expect(findNotes(result)[0]!.quote!.length).toBeLessThan(160);
    expect(wordsOf(result)).toEqual([words]);
  });

  it('keeps a note whose words have changed, and one without any text', () => {
    const changed = noted(document('One two.\n\nThree.'), 'two').replace('One two', 'One 2');
    expect(findNotes(changed)[0]).toMatchObject({ words: null, quote: 'two' });
    expect(changed.slice(findNotes(changed)[0]!.block!.from)).toMatch(/^One 2/);
    const gone = noted(document('One two.\n\nThree.'), 'two').replace('One two.\n', '');
    expect(findNotes(gone)[0]).toMatchObject({ words: null, block: null });
  });

  it('finds words that moved away from their note by hand', () => {
    const text = noted(document('A.\n\nThe beam bends.'), 'The beam bends');
    expect(wordsOf(text.replace('\nThe beam', '\nNew.\n\nThe beam'))).toEqual(['The beam bends']);
  });

  it('works for a part without settings, and is not counted as words', () => {
    const text = noted('One two three.\n', 'two', 'four five six seven');
    expect(wordsOf(text)).toEqual(['two']);
    expect(countWords(text)).toBe(3);
  });

  it('keeps its name when it moves or gets an answer', () => {
    const text = noted(document('One two.'), 'two');
    const [note] = findNotes(text);
    const other = apply(text, answerNote(text, note!, 'X', 'yes')!).replace('One', 'Zero.\n\nOne');
    expect(findNotes(other)[0]!.id).toBe(note!.id);
    const twice = apply(text, {
      changes: [{ from: note!.from, to: note!.from, insert: writeNote(note!) }],
    });
    expect(new Set(findNotes(twice).map(({ id }) => id)).size).toBe(2);
    expect(wordsOf(twice)).toEqual(['two', 'two']);
  });

  it('can be removed without a trace', () => {
    const text = document('A.\n\nOne two.');
    const result = noted(text, 'two');
    expect(apply(result, removeNote(result, findNotes(result)[0]!))).toBe(text);
  });
});

describe('scanning around notes', () => {
  it('reads the document as if the notes were not there', () => {
    const body = [
      R`\section{A}`,
      'Text \\textbf{b}.',
      '\\begin{itemize}\n  \\item One\n  \\item Two\n\\end{itemize}',
      '\\begin{figure}\n  \\includegraphics[width=5cm]{a}\n  \\caption{Words}\n\\end{figure}',
      '\\begin{tabular}{ll}\n  a & b \\\\\n\\end{tabular}',
    ].join('\n\n');
    const text = document(body);
    let result = text;
    for (const words of ['A}', 'b}', 'One', 'Two', 'Words', 'a & b']) {
      const from = result.lastIndexOf(words);
      result = apply(result, addNote(result, { from, to: from + 1 }, 'You')!.edit);
    }
    const describeNodes = (code: string) =>
      scanLatex(code)
        .filter(({ kind }) => kind !== 'comment')
        .map(({ kind, from, to }) => [kind, withoutNotes(code.slice(from, to))]);
    expect(readNotes(result)).toHaveLength(6);
    expect(describeNodes(result)).toEqual(describeNodes(text));
    const figure = scanLatex(result).find(({ kind }) => kind === 'figure')!;
    expect(
      figure.kind === 'figure' && result.slice(figure.image.path.from, figure.image.path.to),
    ).toBe('a');
  });

  it('leaves a comment in a figure to the figure', () => {
    const text = document(
      '\\begin{figure}\n% Note by You\n% | x\n\\includegraphics{a}\n\\end{figure}',
    );
    expect(scanLatex(text).map(({ kind }) => kind)).toEqual(['frame', 'chip', 'frame']);
    expect(findNotes(text)).toHaveLength(1);
  });

  it('finds blocks that do not overlap', () => {
    const text = document('A\nB\n\\[ x \\]\nC\n\n\\section{D} E\nF');
    expect(noteBlocks(text).map(({ from, to }) => text.slice(from, to))).toEqual([
      'A\nB',
      '\\[ x \\]',
      'C',
      '\\section{D} E\nF',
    ]);
  });
});

describe('editing beside notes', () => {
  const TWO = noted(document('One two.\n\nThree four.'), 'four');
  const nodes = (text: string) => scanLatex(text);

  it('joins paragraphs, and moves the note to the new one', () => {
    const { text, removed } = edited(TWO, backspace(TWO, nodes(TWO), TWO.indexOf('Three')));
    expect(text).toBe(document('% Note by You on "four"\n% | Why?\nOne two.Three four.'));
    expect(removed).toBe(0);
  });

  it('splits a paragraph, and the note stays with its words', () => {
    const text = noted(document('One two. Three four.'), 'four');
    const result = edited(text, enter(text, nodes(text), text.indexOf(' Three'))).text;
    expect(result).toBe(document('One two.\n\n% Note by You on "four"\n% | Why?\nThree four.'));
  });

  it('starts a paragraph above', () => {
    const result = edited(
      TWO,
      enter(TWO, nodes(TWO), textPosition(nodes(TWO), TWO.indexOf('% N'))),
    );
    expect(withoutNotes(result.text)).toBe(document('One two.\n\n\n\nThree four.'));
    expect(result.text).toContain('Why?\nThree four');
  });

  it('removes the note of a deleted paragraph and says so', () => {
    const { from, to } = rangeOf(TWO, 'Three four.');
    expect(edited(TWO, replaceVisible(TWO, nodes(TWO), { from, to }))).toEqual({
      text: document('One two.\n\n'),
      removed: 1,
    });
    // Also with the line breaks before it, or together with other text.
    expect(edited(TWO, replaceVisible(TWO, nodes(TWO), { from: from - 40, to })).removed).toBe(1);
  });

  it('keeps the note if other text takes the place, or while it is typed again', () => {
    const { from, to } = rangeOf(TWO, 'Three four.');
    const typed = edited(TWO, replaceVisible(TWO, nodes(TWO), { from, to }, 'New'));
    expect(typed.text).toBe(document('One two.\n\n% Note by You on "four"\n% | Why?\nNew'));
    const short = typed.text.replace('New', 'N');
    const position = short.indexOf('?\nN') + 3;
    const empty = edited(short, backspace(short, nodes(short), position));
    expect(empty.removed).toBe(0);
    expect(findNotes(empty.text)[0]!.block).toBeNull();
    // Then the empty line goes too.
    const joined = edited(empty.text, backspace(empty.text, nodes(empty.text), position - 1));
    expect(joined.removed).toBe(1);
    expect(joined.text).toBe(document('One two.'));
  });

  it('keeps a note when a part of the selection goes over it', () => {
    const range = { from: TWO.indexOf('two'), to: TWO.lastIndexOf('four') };
    const result = edited(TWO, replaceVisible(TWO, nodes(TWO), range));
    expect(result.text).toBe(document('% Note by You on "four"\n% | Why?\nOne four.'));
  });

  it('counts the same words again', () => {
    const text = noted(document('the beam and the end.'), 'the', 'x', 2);
    const at = text.lastIndexOf('and the');
    const more = edited(text, replaceVisible(text, nodes(text), { from: at, to: at }, 'or the '));
    expect(more.text).toContain('(place 3)');
    const { from } = rangeOf(more.text, 'the beam');
    const less = edited(
      more.text,
      replaceVisible(more.text, nodes(more.text), { from, to: from + 4 }),
    );
    expect(less.text).toContain('(place 2)');
    expect(findNotes(less.text)[0]!.words!.from).toBe(less.text.lastIndexOf('the'));
  });

  it('turns paragraphs with notes into a list', () => {
    const text = noted(noted(document('One.\n\nTwo.'), 'One'), 'Two');
    const selection = { from: text.indexOf('One.'), to: text.indexOf('Two.') + 2 };
    const result = edited(text, toggleList(text, nodes(text), selection, 'itemize'));
    expect(withoutNotes(result.text)).toBe(
      document('\\begin{itemize}\n  \\item One.\n  \\item Two.\n\\end{itemize}'),
    );
    expect(wordsOf(result.text)).toEqual(['One', 'Two']);
    expect(result.removed).toBe(0);
  });

  it('moves a note with a cut paragraph, and does not copy it', () => {
    const { from, to } = rangeOf(TWO, 'Three four.');
    expect(copyVisible(TWO, nodes(TWO), { from: 0, to: TWO.length })).not.toContain('Note by');
    const lines = notesOn(TWO, { from, to });
    expect(lines).toBe('% Note by You on "four"\n% | Why?\n');
    const cut = edited(TWO, replaceVisible(TWO, nodes(TWO), { from, to })).text;
    const pasted = splitNotes(`${lines}Three four.`);
    const at = cut.indexOf(' two');
    const edit = replaceVisible(cut, nodes(cut), { from: at, to: at }, pasted.text);
    const repair = keepNotes(cut, edit.changes, pasted.notes);
    expect(apply(apply(cut, edit), repair)).toContain('Why?\nOneThree four. two.');
  });

  it('never loses a note or damages the text with random edits', () => {
    const start = [
      'One two three.',
      'Four \\textbf{five} six.\nSeven.',
      '\\begin{itemize}\n  \\item Eight\n  \\item Nine ten\n\\end{itemize}',
      '\\section{Eleven}',
      'Twelve thirteen.',
    ].join('\n\n');
    let seed = 7;
    const random = (limit: number) => (seed = (seed * 48271) % 2147483647) % limit;
    for (let round = 0; round < 100; round++) {
      let text = document(start);
      for (const words of ['two', 'five', 'Eight', 'Nine', 'Eleven', 'Twelve'])
        text = noted(text, words);
      for (let step = 0; step < 25; step++) {
        const bare = withoutNotes(text);
        const body = { from: text.indexOf('t}') + 3, to: text.lastIndexOf('\n\\end') };
        const position = textPosition(scanLatex(text), body.from + random(body.to - body.from));
        const other = Math.min(body.to, position + random(30));
        const run = (code: string, from: number, to: number) => {
          const parts = scanLatex(code);
          switch (step % 5) {
            case 0:
              return backspace(code, parts, from);
            case 1:
              return enter(code, parts, from);
            case 2:
              return replaceVisible(code, parts, { from, to });
            case 3:
              return replaceVisible(code, parts, { from, to: from }, 'new ');
            default:
              return toggleList(code, parts, { from, to: from }, 'itemize');
          }
        };
        const { toBare } = withoutLines(text, readNotes(text));
        const edit = run(text, position, other);
        // The editor sorts out changes that overlap (empty items next to each other in a list).
        const overlap = edit?.changes.some(
          ({ to }, index) => to > (edit.changes[index + 1]?.from ?? Infinity),
        );
        if (!edit || overlap) continue;
        const expected = run(bare, toBare(position), toBare(other))!;
        const before = readNotes(text).length;
        const next = edited(text, edit);
        if (withoutNotes(next.text) !== apply(bare, expected))
          throw new Error(
            `step ${step} at ${position}-${other} of:\n${text}\n--- gave:\n${next.text}\n--- ${JSON.stringify([edit, keepNotes(text, edit.changes)])}`,
          );
        expect(readNotes(next.text)).toHaveLength(before - next.removed);
        text = next.text;
      }
    }
  });
});
