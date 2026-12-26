import { describe, expect, it } from 'vitest';
import type { DocumentInfo } from '../project/documentInfo.ts';
import { checkDocument, type CheckFacts } from './checkDocument.ts';
import { findBlurry, imageSize } from './images.ts';

const infoOf = (body: string): DocumentInfo => ({
  rootFile: 'main.tex',
  sources: [
    {
      file: 'main.tex',
      text: `\\documentclass{article}\n\\newcommand{\\note}{TODO}\n\\begin{document}\n${body}\n\\end{document}`,
    },
  ],
  labels: {},
  citations: {},
  bibliography: [],
});

const check = (body: string, facts: Partial<CheckFacts> = {}) =>
  checkDocument({
    info: infoOf(body),
    diagnostics: [],
    images: [],
    ...facts,
  });
const titles = (body: string) => check(body).map(({ title, line }) => `${line}: ${title}`);

const FIGURE =
  '\\begin{figure}\n\\includegraphics{a}\n\\caption{Beam}\\label{fig:a}\n\\end{figure}';

describe('checkDocument', () => {
  it('finds nothing in a finished document', () => {
    expect(
      titles(
        `See Figure~\\ref{fig:a}. % TODO the the\n${FIGURE}\nAll that that had had $a a$ no-no no \\verb|TODO| ha ha-ha.`,
      ),
    ).toEqual([]);
  });

  it('tells about open notes once, at the first one', () => {
    const note = '% Note by Ann on "beam"\n% | TODO the the\nThe beam.\n';
    expect(titles(note)).toEqual(['6: There is 1 open note']);
    expect(titles(`${note}\n${note}`)).toEqual(['6: There are 2 open notes']);
    // An ignored finding is known by its id, and comes back after a new note.
    expect(check(note)[0]!.id).not.toBe(check(`${note}\n${note}`)[0]!.id);
  });

  it('compares the equations with the list of symbols', () => {
    const list = (rows: string, leftOut = '') =>
      `% Symbol list of Reda.${leftOut}\n\\begin{tabular}{lll}\n\\hline\nSymbol & Meaning & Unit \\\\\n\\hline\n${rows}\n\\hline\n\\end{tabular}\n`;
    const rows = '$E$ & Energy & J \\\\\n$\\sigma_x$ & & \\\\\n$q$ & & \\\\';
    const body = `${list(rows)}\nWith $E$, $n$\nand $\\sigma_{x}$.`;
    expect(titles(body)).toEqual([
      '15: `n` is not in the symbol list',
      '16: `σ_x` has no meaning in the symbol list',
    ]);
    expect(titles(body.replace('of Reda.', 'of Reda. Left out: n'))).toHaveLength(1);
    // Only with a list.
    expect(titles('With $E$ and $n$.')).toEqual([]);
    const many = check(`${list(rows)}\n$E \\sigma_x a b c f g h$`);
    expect(many.map(({ title }) => title)).toEqual([
      '6 symbols are not in the symbol list',
      '`σ_x` has no meaning in the symbol list',
    ]);
    expect(many[0]!.explanation).toContain('`a`, `b`, `c`');
    expect(many[0]!.canIgnore).toBe(true);
  });

  it('finds notes and repeated words, with a fix', () => {
    expect(titles('A TODO here.\n\nIs the the end.\n\\todo{x}\nOne\none ???')).toEqual([
      '4: `TODO` is still in the text',
      '6: `the` is written twice',
      '7: `\\todo` is still in the text',
      '8: `One` is written twice',
      '9: `???` is still in the text',
    ]);
    const [, repeated] = check('A TODO here.\n\nIs the the end.');
    expect(repeated!.fix).toMatchObject({ line: 6, find: 'the the', replace: 'the' });
    expect(check('One\none')[0]!.fix).toBeUndefined();
  });

  it('starts with errors and missing characters, which cannot be ignored', () => {
    const problem = { file: 'main.tex', line: 4, severity: 'warning', raw: '' } as const;
    const found = check('A TODO here.', {
      diagnostics: [
        { ...problem, title: 'No label' },
        { ...problem, title: 'The character is missing', kind: 'missing-character' },
      ],
    });
    expect(found.map(({ title, canIgnore }) => [title, canIgnore])).toEqual([
      ['The character is missing', false],
      ['No label', true],
      ['`TODO` is still in the text', true],
    ]);
  });

  it('finds figures and tables without a caption or a reference', () => {
    expect(titles(FIGURE)).toEqual(['4: Figure 1 is not mentioned in the text']);
    expect(titles(`${FIGURE} \\hyperref[fig:a]{there}`)).toEqual([]);
    expect(titles(FIGURE.replace('Beam', ' '))).toEqual(['4: This figure has an empty caption']);
    const table = '\\begin{table}\\begin{tabular}{l}a\\end{tabular}\\end{table}';
    expect(titles(table)).toEqual(['4: This table has no caption']);
    const inner = FIGURE.replace(
      '\\includegraphics{a}',
      '\\begin{subfigure}{1cm}\\caption{L}\\label{fig:l}\\end{subfigure}',
    );
    expect(titles(`\\ref{fig:l}\n${inner}`)).toEqual([]);
    // Parts need no captions and no mention of their own, but the figure does.
    expect(titles(`\\ref{fig:a}\n${inner.replace('{L}', '{}')}`)).toEqual([]);
    expect(titles(`\\ref{fig:a}\n${inner.replace('\\caption{L}', '')}`)).toEqual([]);
    expect(titles(inner)).toEqual(['4: Figure 1 is not mentioned in the text']);
    expect(titles(inner.replace('\\caption{Beam}', ''))).toEqual(['4: This figure has no caption']);
  });

  it('keeps the id of a finding when the text around it changes', () => {
    const [first] = check(`Is the the end.\n${FIGURE}`);
    const later = check(`New line.\n\nIs the the end.\n${FIGURE}`);
    expect(later.map(({ id }) => id)).toContain(first!.id);
    const twice = check('a a\n\na a').map(({ id }) => id);
    expect(new Set(twice).size).toBe(2);
  });

  it('includes the problems of the compile', () => {
    const diagnostics = [
      { file: 'main.tex', line: 3, severity: 'error' as const, raw: 'x', title: 'Bad' },
      { file: 'main.tex', line: 4, severity: 'badbox' as const, raw: 'y', title: 'Wide' },
    ];
    const findings = check('Text', { diagnostics });
    expect(findings.map(({ title, canIgnore }) => [title, canIgnore])).toEqual([
      ['Bad', false],
      ['Wide', true],
    ]);
  });
});

describe('images', () => {
  const png = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 1, 44, 0, 0, 0, 200,
    8,
  ]);

  it('reads sizes', () => {
    expect(imageSize(png)).toEqual({ width: 300, height: 200 });
    const jpeg = Uint8Array.from([
      0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 1, 0xff, 0xc2, 0, 17, 8, 0, 200, 1, 44, 3, 0, 0, 0,
    ]);
    expect(imageSize(jpeg)).toEqual({ width: 300, height: 200 });
    expect(imageSize(new TextEncoder().encode('%PDF-1.7'))).toBeNull();
  });

  it('finds the file of a coarse image', async () => {
    const info = infoOf('\\includegraphics{b}\n\\includegraphics[width=5cm]{a.png}');
    const printed = [
      { width: 300, height: 200, resolution: 80 },
      { width: 10, height: 10, resolution: 300 },
    ];
    const sizeOf = async (_file: string, name: string) =>
      name === 'a.png' ? imageSize(png) : { width: 10, height: 10 };
    const images = await findBlurry(info, printed, sizeOf);
    expect(images).toMatchObject([{ name: 'a.png', resolution: 80 }]);
    const findings = check('', { info, images });
    expect(findings.map(({ title, line }) => [line, title])).toEqual([
      [5, '`a.png` prints at 80 dots per inch'],
    ]);
  });
});
