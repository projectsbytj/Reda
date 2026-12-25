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

const GLOSSARY = String.raw`\documentclass{article}
\usepackage[acronym]{glossaries}
\makeglossaries
\newglossaryentry{beam}{name=beam,description={a long part}}
\newacronym{fem}{FEM}{finite element method}
\begin{document}
A \gls{beam} and the \gls{fem}.

\input{end}

\printglossary[title=Words]
\printglossary[type=\acronymtype]
\end{document}
`;

it('lets LaTeX sort a glossary, in one step for undo', async () => {
  driver = await AppDriver.start({ 'main.tex': GLOSSARY, 'end.tex': 'The end.\n' });
  await driver.see('The glossary is not in the PDF');
  const ink = await driver.pdfInk();
  await driver.view('Visual');
  await driver.open('end.tex');
  await driver.click('Let LaTeX sort the glossary');
  await driver.see('No problems found.');
  const fixed = driver.read('main.tex');
  expect(fixed).toBe(
    GLOSSARY.replace('\\makeglossaries', '\\makenoidxglossaries').replaceAll(
      '\\printglossary',
      '\\printnoidxglossary',
    ),
  );
  // The PDF now has the two lists.
  await expect.poll(() => driver.pdfInk()).toBeGreaterThan(ink * 1.5);

  await driver.page.keyboard.press('Control+z');
  expect(await driver.saved()).toBe(GLOSSARY);
});

it('removes what only pdfLaTeX and newer versions understand, one statement at a time', async () => {
  const start = '\\DocumentMetadata{\n  lang=en,\n}\n';
  const rest = '\\documentclass{article}\n\\pdfminorversion=7 \\pdfcompresslevel=9\n';
  const body = '\\begin{document}\nText.\n\\end{document}\n';
  driver = await AppDriver.start({ 'main.tex': start + rest + body });
  await driver.see('This needs a newer LaTeX');
  await driver.click('Remove it');
  await driver.see('\\pdfminorversion controls how');
  await driver.click('Remove it');
  await driver.see('\\pdfcompresslevel controls how');
  expect(driver.read('main.tex')).toBe(`\\documentclass{article}\n\\pdfcompresslevel=9\n${body}`);
  await driver.click('Remove it');
  await driver.see('No problems found.');
  expect(driver.read('main.tex')).toBe(`\\documentclass{article}\n${body}`);
});

it('replaces a missing font, and adds the package for links in the references', async () => {
  const text = String.raw`\documentclass{article}
\usepackage{natbib}
\usepackage{fontspec}
\setmainfont{Reda No Such Font}
\begin{document}
Text \citep{beam}.
\bibliographystyle{plainnat}
\bibliography{links}
\end{document}
`;
  driver = await AppDriver.start({
    'main.tex': text,
    'links.bib': '@article{beam, author={A. B}, title={C}, year={2001}, doi={10.1007/978_16}}\n',
  });
  await driver.see('The font Reda No Such Font was not found');
  await driver.click('Use the default font');
  await driver.see('A link in the list of references contains');
  await driver.click('Add the package url');
  await driver.see('No problems found.');
  expect(driver.read('main.tex')).toBe(
    text
      .replace('\\setmainfont{Reda No Such Font}\n', '')
      .replace('{article}\n', '{article}\n\\usepackage{url}\n'),
  );
});
