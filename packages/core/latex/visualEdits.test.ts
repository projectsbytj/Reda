/**
 * Tests the editing rules of the visual view. "|" marks the cursor; two of them a selection.
 */

import { describe, expect, it } from 'vitest';
import { scanLatex } from './scanLatex.ts';
import {
  backspace,
  copyVisible,
  enter,
  insertFormula,
  moveFormula,
  pasteText,
  replaceVisible,
  setHeading,
  textPosition,
  toggleList,
  toggleStyle,
  typeText,
  type TextEdit,
} from './visualEdits.ts';

/** Splits the marks from the text. */
function parse(marked: string) {
  const from = marked.indexOf('|');
  const to = marked.lastIndexOf('|');
  const text = marked.replaceAll('|', '');
  return { text, nodes: scanLatex(text), range: { from, to: Math.max(from, to - 1) } };
}

/** Applies an edit and marks the cursor. */
function apply(text: string, edit: TextEdit | null): string {
  if (!edit) return 'nothing';
  let result = text;
  for (const { from, to, insert } of edit.changes.toReversed()) {
    result = result.slice(0, from) + insert + result.slice(to);
  }
  if (edit.cursor === undefined) return result;
  return `${result.slice(0, edit.cursor)}|${result.slice(edit.cursor)}`;
}

const at = (marked: string, run: (p: ReturnType<typeof parse>) => TextEdit | null) => {
  const parsed = parse(marked);
  return apply(parsed.text, run(parsed));
};
const pressBackspace = (marked: string) =>
  at(marked, ({ text, nodes, range }) => backspace(text, nodes, range.from));
const pressEnter = (marked: string) =>
  at(marked, ({ text, nodes, range }) => enter(text, nodes, range.from));
const bold = (marked: string) =>
  at(marked, ({ text, nodes, range }) => toggleStyle(text, nodes, range, 'bold'));
const heading = (marked: string, level: number | null) =>
  at(marked, ({ text, nodes, range }) => setHeading(text, nodes, range.from, level));
const list = (marked: string) =>
  at(marked, ({ text, nodes, range }) => toggleList(text, nodes, range, 'itemize'));
const cut = (marked: string) =>
  at(marked, ({ text, nodes, range }) => ({
    changes: replaceVisible(text, nodes, range).changes,
  }));

describe('backspace', () => {
  it.each([
    ['plain text', 'ab|c', 'a|c'],
    ['an emoji', 'a👍🏽|c', 'a|c'],
    ['inside bold text', '\\textbf{ab|}', '\\textbf{a|}'],
    ['after bold text', '\\textbf{ab}|', '\\textbf{a|}'],
    ['at the start of bold text', 'x\\textbf{|ab}', '|\\textbf{ab}'],
    ['after empty bold text', 'x\\textbf{}|', 'x|'],
    ['a symbol', '50\\%|', '50|'],
    ['a citation', 'see \\cite{a}|', 'see |'],
    ['the start of a heading', '\\section{|A}', '|A'],
    ['a paragraph break', 'a\n\n|b', 'a|b'],
    ['a line break inside a paragraph', 'a\n|b', 'a |b'],
    ['an empty line after a heading', '\\section{A}\n\n|\n\nb', '\\section{A|}\n\nb'],
    ['text after a heading', '\\section{A}\n\n|b', '\\section{A|}\n\nb'],
    ['the line after a comment', '% a\n|b', '% a|\nb'],
    ['the start of the document', '\\begin{document}\n|a', '\\begin{document}\n|a'],
  ])('handles %s', (_name, before, after) => {
    const result = pressBackspace(before);
    expect(result === 'nothing' ? before : result).toBe(after);
  });

  it('removes bullets', () => {
    const begin = '\\begin{itemize}\n';
    const end = '\n\\end{itemize}';
    expect(pressBackspace(`${begin}\\item a\n\\item |b${end}`)).toBe(`${begin}\\item a |b${end}`);
    expect(pressBackspace(`${begin}\\item |a\n\\item b${end}`)).toBe(`|a\n${begin}\\item b${end}`);
    expect(pressBackspace(`${begin}\\item |a${end}`)).toBe('|a');
    expect(pressBackspace(`${begin}\\item a${end}\n\n|b`)).toBe(`${begin}\\item a|${end}\n\nb`);
  });
});

describe('enter', () => {
  it.each([
    ['starts a paragraph', 'a| b', 'a\n\n|b'],
    ['adds one line after an empty one', 'a\n|\nb', 'a\n\n|\nb'],
    ['leaves a heading', '\\section{A|}\nb', '\\section{A}\n\n|\nb'],
    ['splits a heading', '\\section{A|B}', '\\section{A}\n\n|B'],
    ['continues bold text', '\\textbf{a|b}', '\\textbf{a}\n\n\\textbf{|b}'],
    ['goes outside at the end of bold text', '\\textbf{a|}', '\\textbf{a}\n\n|'],
  ])('%s', (_name, before, after) => {
    expect(pressEnter(before)).toBe(after);
  });

  it('adds items, and ends the list at an empty one', () => {
    const list = (items: string) => `\\begin{itemize}\n${items}\n\\end{itemize}`;
    expect(pressEnter(list('  \\item a|'))).toBe(list('  \\item a\n  \\item |'));
    expect(pressEnter(list('  \\item a\n  \\item |'))).toBe(`${list('  \\item a')}\n\n|`);
    expect(pressEnter(list('\\item |'))).toBe('|');
  });
});

describe('deleting a selection', () => {
  it('keeps the code that is still needed', () => {
    expect(cut('a|b \\textbf{c|d} e')).toBe('a\\textbf{d} e');
    expect(cut('|\\textbf{cd}| e')).toBe(' e');
    expect(cut('\\section{a|b}\nc|d')).toBe('\\section{a}d');
    expect(cut('a|b % note|\nc')).toBe('a\nc');
  });

  it('never leaves text in a list before its first item', () => {
    expect(cut('a|b\n\\begin{itemize}\n\\item c\n\\item d|e\\end{itemize}')).toBe(
      'a\\begin{itemize}\n\\item e\\end{itemize}',
    );
  });

  it('never deletes the document settings', () => {
    const start = '\\documentclass{article}\\begin{document}';
    expect(cut(`|${start}text\\end{document}|`)).toBe(`${start}\\end{document}`);
  });
});

describe('toolbar', () => {
  it('switches bold on and off', () => {
    expect(bold('a |b| c')).toBe('a \\textbf{b} c');
    expect(bold('a \\textbf{|b|} c')).toBe('a b c');
    expect(bold('\\textbf{a|b|c}')).toBe('\\textbf{a}b\\textbf{c}');
    expect(bold('a|')).toBe('a\\textbf{|}');
  });

  it('keeps a command apart from the next word', () => {
    expect(bold('\\item\\textbf{|a|}')).toBe('\\item a');
    expect(cut('\\foo|, |bar')).toBe('\\foo bar');
  });

  it('keeps code nested when a selection cuts through it', () => {
    expect(bold('|a \\textit{b| c}')).toBe('\\textbf{a \\textit{b c}}');
    expect(bold('|a \\textbf{b|} c')).toBe('\\textbf{a} \\textbf{b} c');
  });

  it('makes every paragraph and item bold separately', () => {
    expect(bold('|a\n\nb|')).toBe('\\textbf{a}\n\n\\textbf{b}');
    expect(bold('\\begin{itemize}|\n\\item a\n\\item b|\n\\end{itemize}')).toBe(
      '\\begin{itemize}\n\\item \\textbf{a}\n\\item \\textbf{b}\n\\end{itemize}',
    );
  });

  it('changes headings', () => {
    expect(heading('a\nTi|tle\nb', 1)).toBe('a\n\\section{Ti|tle}\nb');
    expect(heading('\\section*{Ti|tle}', 2)).toBe('\\subsection*{Title}');
    expect(heading('\\section{Ti|tle}', null)).toBe('Title');
    expect(heading('|', 1)).toBe('\\section{|}');
    expect(heading('\\begin{itemize}\\item a|\\end{itemize}', 1)).toBe('nothing');
  });

  it('makes and removes lists', () => {
    const made = '\\begin{itemize}\n  \\item a\n  \\item b|\n\\end{itemize}';
    expect(list('|a\n\nb|')).toBe(made);
    expect(list(made)).toBe('a\n\nb');
    expect(list(made.replaceAll('itemize', 'enumerate'))).toBe(made.replace('|', ''));
  });

  it('inserts formulas', () => {
    const insert = (marked: string, display: boolean) =>
      at(marked, ({ text, nodes, range }) => insertFormula(text, nodes, range, display));
    expect(insert('a |', false)).toBe('a \\(|{}\\)');
    expect(insert('a.|', false)).toBe('a. \\(|{}\\)');
    expect(insert('\\section{a |}', true)).toBe('\\section{a \\(|{}\\)}');
    expect(insert('a |b', true)).toBe('a \n\\begin{equation}\n  |{}\n\\end{equation}\nb');
  });
});

describe('moving a formula', () => {
  const move = (text: string) => {
    const nodes = scanLatex(text);
    const node = nodes.find((part) => part.kind === 'math')!;
    return apply(text, moveFormula(text, nodes, node));
  };
  const own = (formula: string) => `\\begin{equation}\n  |${formula}\n\\end{equation}`;

  it.each([
    ['a\n\n\\(x=5+7\\)\n\nb', `a\n\n${own('x=5+7')}\n\nb`],
    ['so $x$ is', `so \n${own('x')}\n is`],
    ['a\n\\begin{equation}\n  x\n  = 1\n\\end{equation}\nb', 'a\n\\(|x = 1\\)\nb'],
    ['a\n\\[ x \\]\nb', 'a\n\\(|x\\)\nb'],
  ])('moves %j', (before, after) => {
    expect(move(before)).toBe(after);
  });

  it.each([
    '\\section{The $x$}',
    '\\textbf{The $x$}',
    '\\begin{equation}\n  x \\label{eq:x}\n\\end{equation}',
    '\\begin{align}\n  x &= 1\n\\end{align}',
  ])('leaves %j where it is', (text) => {
    expect(move(text)).toBe('nothing');
  });
});

describe('typing and pasting', () => {
  it('writes special characters as text', () => {
    expect(typeText('%', '50')).toBe('\\%');
    expect(typeText('\\', '')).toBe('\\textbackslash{}');
    expect(typeText('"', 'say ')).toBe('``');
    expect(typeText('"', 'yes')).toBe("''");
  });

  it('keeps letters out of the command before them', () => {
    expect(typeText('a', '\\ldots')).toBe('{}a');
    expect(typeText('a', 'line\\\\')).toBe('a');
  });

  it('recognises pasted LaTeX', () => {
    expect(pasteText('R&D: 50%')).toBe('R\\&D: 50\\%');
    expect(pasteText('\\textbf{a} & b')).toBe('\\textbf{a} & b');
    expect(pasteText('C:\\Users\\me')).toContain('textbackslash');
  });
});

describe('copying', () => {
  const copy = (marked: string) => {
    const { text, nodes, range } = parse(marked);
    return copyVisible(text, nodes, range);
  };
  it('completes code that is only partly selected', () => {
    expect(copy('a |b \\textbf{c|d}')).toBe('b \\textbf{c}');
    expect(copy('\\textbf{a|b} c|')).toBe('\\textbf{b} c');
    expect(copy('\\textbf{a|b|c}')).toBe('b');
    expect(copy('\\begin{itemize}\n\\item a|b\n\\item c|\n\\end{itemize}')).toBe(
      '\\begin{itemize}\n\\item b\n\\item c\n\\end{itemize}',
    );
  });
});

describe('a figure', () => {
  const open = '\\begin{figure}\n  \\includegraphics{a.png}\n  \\caption{';
  const close = '}\n  \\label{x}\n\\end{figure}';
  /** Writes FIG(caption) in full, so the tests are easy to read. */
  const full = (short: string) =>
    short.replace(/FIG\(([^)]*)\)/g, (_match, caption: string) => open + caption + close);
  const bare = '\\begin{figure}\n\\includegraphics{a.png}\n\\end{figure}';
  const typeB = (marked: string) =>
    at(full(marked), ({ text, nodes, range }) => replaceVisible(text, nodes, range, 'B'));

  it.each([
    ['goes to the next paragraph', 'FIG(a|b)\n\nText', 'FIG(ab)\n\n|Text'],
    ['starts a paragraph at the end', 'FIG(a|)', 'FIG(a)\n\n|'],
    ['starts one before a heading', 'FIG(a|)\n\n\\section{A}', 'FIG(a)\n\n|\n\n\\section{A}'],
    ['uses an empty line again', 'FIG(a|)\n\n\n\n\\section{A}', 'FIG(a)\n\n|\n\n\\section{A}'],
    [
      'starts one before the end of the document',
      '\\begin{document}\nFIG(a|)\n\\end{document}',
      '\\begin{document}\nFIG(a)\n\n|\n\\end{document}',
    ],
  ])('Enter in the caption %s', (_name, before, after) => {
    expect(pressEnter(full(before))).toBe(full(after));
  });

  it('Backspace deletes in the caption, but never the figure', () => {
    expect(pressBackspace(full('FIG(ab|)'))).toBe(full('FIG(a|)'));
    expect(pressBackspace(full('FIG(|ab)'))).toBe('nothing');
    expect(pressBackspace(full('FIG(|)'))).toBe('nothing');
    expect(pressBackspace(full('FIG(a)\n\n|Text'))).toBe(full('FIG(a|)\n\nText'));
    expect(pressBackspace(`${bare}|`)).toBe('nothing');
  });

  it('writes next to the picture only into the caption', () => {
    const text = full('One\n\nFIG(ab)\n\nTwo');
    const nodes = scanLatex(text);
    const start = text.indexOf('ab');
    expect(textPosition(nodes, text.indexOf('\\begin'))).toBe(start);
    expect(textPosition(nodes, text.indexOf('\n\nTwo'))).toBe(start + 2);
    expect(textPosition(nodes, text.indexOf('Two'))).toBe(text.indexOf('Two'));
  });

  it('typing over the caption keeps the picture', () => {
    // The whole visible line, as a triple click selects it.
    const text = full('FIG(ab)\n\nTwo');
    const range = { from: 0, to: text.indexOf('\n\nTwo') + 1 };
    const edit = replaceVisible(text, scanLatex(text), range, 'B');
    expect(apply(text, edit)).toBe(full('FIG(B|)\n\nTwo'));
    expect(copyVisible(text, scanLatex(text), range)).toBe('ab');
  });

  it('deletes the figure in a selection that goes beyond it', () => {
    expect(typeB('One|\n\nFIG(ab)\n\nTw|o')).toBe('OneB|o');
  });

  it('stays on its own lines', () => {
    expect(typeB('On|e\n\n|FIG(ab)')).toBe(full('OnB|\n\nFIG(ab)'));
    expect(typeB('FIG(a|b)\n\nTw|o')).toBe(full('FIG(aB|)\n\no'));
    expect(
      at(`${bare}|`, ({ text, nodes, range }) => replaceVisible(text, nodes, range, 'B')),
    ).toBe(`${bare}\n\nB|`);
  });

  it('keeps the caption one paragraph', () => {
    const paste = (insert: string) =>
      at(full('FIG(a|)'), ({ text, nodes, range }) => replaceVisible(text, nodes, range, insert));
    expect(paste('b\n\nc\nd')).toBe(full('FIG(ab c d|)'));
    expect(paste('\\\\\n')).toBe(full('FIG(a |)'));
  });

  it('formats the caption like other text', () => {
    expect(bold(full('FIG(a |b|)'))).toBe(full('FIG(a \\textbf{b})'));
    expect(list(full('FIG(a|)'))).toBe('nothing');
    expect(heading(full('FIG(a|)'), 1)).toBe('nothing');
    const formula = ({ text, nodes, range }: ReturnType<typeof parse>) =>
      insertFormula(text, nodes, range, true);
    expect(at(full('FIG(a |)'), formula)).toBe(`${open}a \\(|{}\\)${close}`);
  });
});

describe('any sequence of edits', () => {
  /** Checks that braces and environments still match and that lists start with an item. */
  function problem(text: string): string | null {
    let braces = 0;
    for (const match of text.matchAll(/\\[\s\S]|[{}]/g)) {
      if (match[0] === '{') braces++;
      if (match[0] === '}' && --braces < 0) return 'a } too many';
    }
    if (braces > 0) return 'a } is missing';
    const open: string[] = [];
    for (const [, kind, name] of text.matchAll(/\\(begin|end)\{(\w+)\}/g)) {
      if (kind === 'begin') open.push(name!);
      else if (open.pop() !== name) return `\\end{${name}} does not match`;
    }
    if (open.length > 0) return `${open.at(-1)} is not closed`;
    for (const node of scanLatex(text)) {
      if (node.kind === 'chip' && node.label.startsWith('Figure')) return 'a figure is a box';
      if (node.kind !== 'list') continue;
      const start = text.slice(node.begin.to, node.items[0]?.marker.from ?? node.end.from);
      if (start.trim() || node.items.length === 0) return 'a list does not start with an item';
    }
    return null;
  }

  it('leaves valid LaTeX', () => {
    // A fixed sequence of pseudo-random numbers, so a failure can be repeated.
    let seed = 7;
    const random = (limit: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % limit;
    };
    const original = `\\begin{document}
\\section{One \\textit{two}}

Some \\textbf{bold \\emph{and} more} text, 50\\% of $x^2$ \\cite{a}.
Second line --- with a dash.

\\begin{itemize}
  \\item First \\textbf{item}
  \\item Second
  \\begin{enumerate}
    \\item Inner
    \\item Other
  \\end{enumerate}
\\end{itemize}

\\begin{figure}[htbp]
  \\centering
  \\includegraphics[width=0.8\\linewidth]{figures/beam.png}
  \\caption{A \\textbf{loaded} beam of $x$ m}
  \\label{fig:beam}
\\end{figure}

\\begin{center}
Middle \\underline{part}
\\end{center}

Another paragraph.

\\begin{figure}
  \\includegraphics{b.png}
\\end{figure}

Last paragraph.
\\end{document}`;

    for (let round = 0; round < 400; round++) {
      let text = original;
      for (let step = 0; step < 12; step++) {
        const nodes = scanLatex(text);
        // The editor never puts the cursor inside hidden code, so neither does this.
        const isHidden = (position: number) =>
          nodes.some((node) => {
            const pieces =
              node.kind === 'style' || node.kind === 'heading'
                ? [
                    { from: node.from, to: node.inner.from },
                    { from: node.inner.to, to: node.to },
                  ]
                : node.kind === 'figure' && node.caption
                  ? [
                      { from: node.from, to: node.caption.from },
                      { from: node.caption.to, to: node.to },
                    ]
                  : node.kind === 'list' || node.kind === 'block'
                    ? [
                        node.begin,
                        node.end,
                        ...('items' in node ? node.items.map((i) => i.marker) : []),
                      ]
                    : [node];
            return pieces.some(({ from, to }) => from < position && position < to);
          });
        const place = () => {
          let position;
          do position = random(text.length + 1);
          while (isHidden(position) || position < 16 || position > text.length - 14);
          return textPosition(nodes, position);
        };
        const [a, b] = [place(), place()];
        const range = { from: Math.min(a, b), to: Math.max(a, b) };
        const styles = ['bold', 'italic', 'mono'] as const;
        const actions: (() => TextEdit | null)[] = [
          () => backspace(text, nodes, a),
          () => enter(text, nodes, a),
          () => toggleStyle(text, nodes, range, styles[random(3)]!),
          () => setHeading(text, nodes, a, [null, 1, 2][random(3)]!),
          () => toggleList(text, nodes, range, 'itemize'),
          () => insertFormula(text, nodes, { from: a, to: a }, random(2) === 1),
          () => replaceVisible(text, nodes, { from: a, to: Math.min(a + 30, text.length) }),
        ];
        const action = random(actions.length);
        const edit = actions[action]!();
        if (!edit) continue;
        const next = apply(text, { changes: edit.changes });
        expect(
          problem(next),
          `action ${action} at ${a}-${b} in:\n${text}\n--- gave:\n${next}`,
        ).toBeNull();
        text = next;
      }
    }
  });
});
