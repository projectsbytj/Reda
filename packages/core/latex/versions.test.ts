/** Tests documents with several versions. */

import { describe, expect, it } from 'vitest';
import { readSettingsOf } from './documentSettings.ts';
import { scanLatex } from './scanLatex.ts';
import {
  activeText,
  changeVersions,
  countPassages,
  findPassages,
  problemWithVersion,
  readVersions,
  setVersionOf,
  type VersionChange,
} from './versions.ts';
import type { TextEdit } from './visualEdits.ts';

function apply(text: string, edit: TextEdit | null): string {
  if (!edit) throw new Error('There is no edit');
  return edit.changes.reduceRight(
    (result, { from, to, insert }) => result.slice(0, from) + insert + result.slice(to),
    text,
  );
}
const change = (text: string, kind: VersionChange['kind'], name: string) =>
  apply(text, changeVersions(text, { kind, name }));

const DOC = `\\documentclass{article}
\\begin{document}
One two three.

\\begin{itemize}
  \\item First
  \\item Second
\\end{itemize}

\\section{A heading here}

Last \\textbf{bold words} end.
\\end{document}
`;
const TWO = change(change(DOC, 'add', 'Full'), 'add', 'Short');

/** Puts a part of the text in a version. */
function only(text: string, part: string, version: string | null): string | null {
  const from = text.indexOf(part);
  const edit = setVersionOf(text, scanLatex(text), { from, to: from + part.length }, version);
  return edit && apply(text, edit);
}

describe('changeVersions', () => {
  it('adds, shows and removes versions', () => {
    expect(readVersions(DOC)).toBeNull();
    expect(readVersions(TWO)).toEqual({ names: ['Full', 'Short'], current: 'Full' });
    const short = change(TWO, 'show', 'Short');
    expect(readVersions(short)).toEqual({ names: ['Full', 'Short'], current: 'Short' });
    expect(readVersions(change(short, 'remove', 'Short'))).toEqual({
      names: ['Full'],
      current: 'Full',
    });
    expect(change(change(TWO, 'remove', 'Short'), 'remove', 'Full')).toBe(DOC);
  });

  it('refuses names that LaTeX or the list cannot have', () => {
    expect(problemWithVersion('Full, long', null)).toContain('letters');
    expect(problemWithVersion('50%', null)).toContain('letters');
    expect(problemWithVersion('full', readVersions(TWO))).toContain('already');
    expect(problemWithVersion('Für alle 2', readVersions(TWO))).toBeNull();
    expect(changeVersions(TWO, { kind: 'show', name: 'Other' })).toBeNull();
  });

  it('is not listed as custom code in the settings', () => {
    expect(readSettingsOf(TWO)!.custom).toEqual([]);
  });
});

describe('setVersionOf', () => {
  it('uses the short form in a sentence, and undoes it', () => {
    const changed = only(TWO, ' two', 'Short')!;
    expect(changed).toContain('One \\onlyin{Short}{two} three.');
    expect(only(changed, 'two', 'Full')).toContain('One \\onlyin{Full}{two} three.');
    expect(only(changed, 'two', null)).toBe(TWO);
  });

  it('puts whole lines between two commands, and undoes it', () => {
    const changed = only(TWO, 'One two three.', 'Short')!;
    expect(changed).toContain('\n\\ifversion{Short}\nOne two three.\n\\fi\n');
    expect(only(changed, 'two', null)).toBe(TWO);
    expect(only(TWO, '  \\item Second', 'Short')).toContain(
      '\\item First\n\\ifversion{Short}\n  \\item Second\n\\fi\n\\end{itemize}',
    );
  });

  it('never cuts a list or a command in half', () => {
    expect(only(TWO, 'three.\n\n\\begin{itemize}\n  \\item Fi', 'Short')).toContain(
      '\\ifversion{Short}\nOne two three.\n\n\\begin{itemize}\n  \\item First\n  \\item Second\n\\end{itemize}\n\\fi',
    );
    expect(only(TWO, 'Last \\textbf{bold', 'Short')).toContain(
      '\\onlyin{Short}{Last \\textbf{bold words}} end.',
    );
    expect(only(TWO, 'heading', 'Short')).toContain('\\section{A \\onlyin{Short}{heading} here}');
  });

  it('refuses a part inside another one, and nothing', () => {
    const changed = only(TWO, ' two', 'Short')!;
    expect(only(changed, 'One \\onlyin{Short}{two} three.', 'Full')).toBeNull();
    expect(only(TWO, '\n\n', 'Full')).toBeNull();
    expect(only(TWO, 'two', null)).toBeNull();
  });
});

describe('passages', () => {
  const text = `${TWO.slice(0, TWO.indexOf('One'))}A \\onlyin{Short}{few} \\onlyin{Full}{many} words.

\\ifversion{Short}
Short text. % \\fi
\\begin{verbatim}
\\fi
\\end{verbatim}
\\fi
\\ifversion{Full}
Full text.
\\fi
End.
\\end{document}`;

  it('finds them, but not the definitions or code listings', () => {
    expect(findPassages(TWO)).toEqual([]);
    const found = findPassages(text);
    expect(found.map(({ version, isBlock }) => [version, isBlock])).toEqual([
      ['Short', false],
      ['Full', false],
      ['Short', true],
      ['Full', true],
    ]);
    expect(text.slice(found[3]!.inner.from, found[3]!.inner.to)).toBe('\nFull text.\n');
    expect([...countPassages([text, TWO])]).toEqual([
      ['Short', 2],
      ['Full', 2],
    ]);
  });

  it('leaves out the other versions without moving anything', () => {
    const active = activeText(text, { names: ['Full', 'Short'], current: 'Full' });
    expect(active).toHaveLength(text.length);
    expect(active.indexOf('many')).toBe(text.indexOf('many'));
    expect(active.slice(active.indexOf('A ')).replace(/\s+/g, ' ')).toBe(
      'A many words. Full text. End. \\end{document}',
    );
    expect(activeText(text, null)).toBe(text);
  });

  it('shows them in the visual view', () => {
    const nodes = scanLatex(text);
    expect(nodes.filter((node) => node.kind === 'style')).toHaveLength(2);
    const labels = nodes.flatMap((node) => (node.kind === 'chip' ? [node.label] : []));
    expect(labels).toContain('Only in Short');
    expect(labels).toContain('End of the part for Full');
  });
});
