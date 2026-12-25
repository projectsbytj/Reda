/**
 * Tests the explanations and one-click fixes for documents that do not work in Reda at
 * first, in the complete app and with the real compiler.
 */

import { afterEach, expect, it } from 'vitest';
import { AppDriver } from './appDriver.ts';

const SOURCES = `@article{knuth,
  author = {Donald E. Knuth},
  title = {Literate Programming},
  journal = {The Computer Journal},
  year = {1984},
}
`;

let driver: AppDriver;

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

/** A document with biblatex, in the line endings of Windows. */
const withBiblatex = (style: string) =>
  String.raw`\documentclass{article}
\usepackage[
  backend=biber,
  style=${style}
]{biblatex}
\addbibresource{sources.bib}
\begin{document}
\input{chapter}
\printbibliography
\end{document}
`.replaceAll('\n', '\r\n');

it('replaces Biber in the main document while an included file is open', async () => {
  const main = withBiblatex('ieee');
  driver = await AppDriver.start({
    'main.tex': main,
    'chapter.tex': 'As in \\cite{knuth}.\n',
    'sources.bib': SOURCES,
  });
  await driver.open('chapter.tex');
  await driver.see('This document needs Biber, which Reda does not include');
  await driver.click('Use BibTeX instead');
  await driver.status(/Compiled/);
  await driver.see('No problems found.');
  const fixed = main.replace('backend=biber', 'backend=bibtex');
  expect(driver.read('main.tex')).toBe(fixed);

  await driver.page.keyboard.press('Control+z');
  expect(await driver.saved()).toBe(main);
});

it('says when BibTeX does not help for a style', async () => {
  driver = await AppDriver.start({
    'main.tex': withBiblatex('apa'),
    'chapter.tex': 'As in \\cite{knuth}.\n',
    'sources.bib': SOURCES,
  });
  await driver.click('Use BibTeX instead');
  await driver.see('Changing to BibTeX does not help for this style');
});
