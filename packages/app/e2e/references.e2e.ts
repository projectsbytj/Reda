/**
 * Tests inserting, references and their numbers in the complete app.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { AppDriver } from './appDriver.ts';

const document = (body: string, settings = '') =>
  `\\documentclass{article}\n${settings}\\begin{document}\n${body}\n\\end{document}\n`;

const BODY = [
  '\\section{Loads}',
  'See',
  '',
  'Known: \\ref{eq:force}, \\ref{sec:end} and \\ref{gone}, by \\cite{watson}.',
  '\\begin{equation}\\label{eq:force}',
  '  F = m a',
  '\\end{equation}',
  '',
  '\\begin{table}[htbp]',
  '  \\centering',
  '  \\caption{Measured loads}',
  '  \\begin{tabular}{lr}',
  '    a & 1 \\\\',
  '  \\end{tabular}',
  '\\end{table}',
  '',
  '\\input{end}',
  '\\bibliographystyle{plain}',
  '\\bibliography{refs}',
].join('\n');

const REFS = `@article{watson, author={Watson, J. and Crick, F.}, title={Molecular Structure}, journal={Nature}, year=1953}
@book{knuth, author={Knuth, D.}, title={The TeXbook}, publisher={AW}, year=1984}`;

const FILES = {
  'main.tex': document(BODY),
  'end.tex': '\\section{The end}\\label{sec:end}\nDone.\n',
  'refs.bib': REFS,
};

let driver: AppDriver;

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

const start = async (files: Record<string, string>, view: 'Visual' | 'Code' = 'Visual') => {
  driver = await AppDriver.start(files);
  await driver.compiled();
  await driver.view(view);
  return driver.page;
};

/** A line of an open list, but not of the paragraph styles above the editor. */
const option = (name: RegExp) => driver.page.locator('li[role=option]', { hasText: name });

describe('numbers', () => {
  it('are those of the PDF, and lead to their target', async () => {
    const page = await start(FILES);
    const line = page.locator('.cm-line', { hasText: 'Known:' });
    await expect.poll(() => line.textContent()).toBe('Known: 1, 2 and gone?, by [1].');
    await page.locator('.v-equation-number', { hasText: '(1)' }).waitFor();
    await page.locator('.cm-line', { hasText: 'Table 1:' }).waitFor();
    expect(await page.locator('.v-heading.v-number').textContent()).toContain('1');
    if (process.env['SHOTS']) {
      await page.locator('.v-reference').first().hover();
      await page.locator('.reference-tip').waitFor();
      await page.screenshot({ path: `${process.env['SHOTS']}/r.png` });
    }

    await page.locator('.v-reference', { hasText: '[1]' }).hover();
    await page.locator('.reference-tip', { hasText: 'Watson, J.; Crick, F., 1953' }).waitFor();
    await page.locator('.v-reference', { hasText: /^2$/ }).hover();
    await page.locator('.reference-tip', { hasText: 'The end' }).waitFor();
    await page.locator('.v-reference', { hasText: /^2$/ }).click();
    await page.locator('.cm-line', { hasText: 'Done.' }).waitFor();
    expect(await page.locator('.v-heading.v-number').textContent()).toContain('2');
    expect(driver.read('main.tex')).toBe(FILES['main.tex']);
  });

  it('change while typing, before the next compile', async () => {
    const page = await start(FILES);
    await page.locator('.cm-line', { hasText: 'Table 1:' }).waitFor();
    await page.locator('.v-heading', { hasText: 'Loads' }).last().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await option(/./).waitFor({ state: 'hidden' });
    await page.keyboard.type('/equation');
    await option(/Equation/).click();
    await page.locator('math-field').waitFor();
    await page.keyboard.type('x');
    await page.keyboard.press('Escape');
    await page.locator('.v-equation-number', { hasText: '(2)' }).waitFor();
    await page.locator('.cm-line', { hasText: 'Known: 2, 2 and' }).waitFor();
    const heading = page.locator('.v-heading', { hasText: 'Loads' }).last();
    await heading.click();
    await page.keyboard.press('Home');
    await page.keyboard.type('Big ');
    expect(await driver.saved()).toContain('\\section{Big Loads}');
  });
});

describe('references', () => {
  it('are chosen from a list, and give the target a label', async () => {
    const page = await start(FILES);
    await driver.typeAfter('See', ' ');
    await page.getByRole('button', { name: 'Insert', exact: true }).click();
    await page.getByRole('button', { name: /^Reference/ }).click();
    if (process.env['SHOTS']) await page.screenshot({ path: `${process.env['SHOTS']}/s.png` });
    await page.getByRole('combobox', { name: 'Search' }).fill('measured');
    await page.keyboard.press('Enter');
    await page.keyboard.type(' now.');
    await page.locator('.cm-line', { hasText: 'See Table\u00a01 now.' }).waitFor();
    const text = await driver.saved();
    expect(text).toContain('See Table~\\ref{tab:measured-loads} now.');
    expect(text).toContain('\\caption{Measured loads}\\label{tab:measured-loads}\n');
  });

  it('can be changed, and a citation can get another source', async () => {
    const page = await start(FILES);
    await page.locator('.v-unknown').click();
    await option(/The end/).click();
    await page.locator('.v-reference', { hasText: '[1]' }).hover();
    await page.getByRole('button', { name: 'Add source' }).click();
    await page.getByRole('combobox', { name: 'Search' }).fill('texbook');
    await page.keyboard.press('Enter');
    const text = await driver.saved();
    expect(text).toContain('and \\ref{sec:end}, by \\cite{watson,knuth}.');
    await driver.compiled();
    await page.locator('.v-reference', { hasText: '[2, 1]' }).waitFor();
  });

  it('are completed in the code view', async () => {
    const page = await start(FILES, 'Code');
    await driver.typeAfter('See', ' \\ref{force');
    await option(/Equation 1/).waitFor();
    await page.keyboard.press('Enter');
    await page.keyboard.type(' and \\cite{knu');
    await option(/Knuth, D., 1984, The TeXbook/).click();
    await page.keyboard.type(' too.');
    expect(await driver.saved()).toContain('See \\ref{eq:force} and \\cite{knuth} too.');
  });
});

describe('the list after "/"', () => {
  it.each(['Visual', 'Code'] as const)('inserts in the %s view', async (view) => {
    const page = await start({ 'main.tex': document('Hello.\n\n\n\nBye.') }, view);
    const insert = async (words: string) => {
      await page.keyboard.type(`/${words}`);
      await option(/./).first().waitFor();
      // The list ignores Enter for a moment, so that it is not pressed by accident.
      await page.waitForTimeout(150);
      await page.keyboard.press('Enter');
    };
    await page.locator('.cm-line', { hasText: 'Hello.' }).click();
    await page.keyboard.press('ArrowDown');
    if (view === 'Code') await page.keyboard.press('ArrowDown');
    if (process.env['SHOTS'] && view === 'Visual') {
      await page.keyboard.type('/');
      await option(/Figure/).waitFor();
      await page.screenshot({ path: `${process.env['SHOTS']}/u.png` });
      await page.keyboard.press('Backspace');
    }
    await insert('grid');
    await page.keyboard.type('Sizes');
    const text = await driver.saved();
    expect(text).not.toContain('/');
    expect(text).toContain('  \\caption{Sizes}\n');
    expect(text).toContain('    &  &  \\\\\n    \\midrule');
    await driver.see('No problems found.');
  });

  it('leaves a slash in a sentence alone, and can be closed', async () => {
    const page = await start({ 'main.tex': document('Hello.\n\nBye.') });
    await driver.typeAfter('Hello.', ' and/or');
    expect(await option(/./).count()).toBe(0);
    await page.keyboard.press('Enter');
    await page.keyboard.type('/toc');
    await option(/Table of contents/).waitFor();
    await page.keyboard.press('Escape');
    await option(/./).waitFor({ state: 'hidden' });
    expect(await driver.saved()).toContain('Hello. and/or\n\n/toc');
  });

  it('inserts a footnote, code, a page break and a table of contents', async () => {
    const page = await start({ 'main.tex': document('Hello.\n\nBye.') });
    const choose = async (name: RegExp) => {
      await page.getByRole('button', { name: 'Insert', exact: true }).click();
      await page.locator('[popover]').getByRole('button', { name }).click();
    };
    await driver.typeAfter('Hello.', '');
    await choose(/^Footnote/);
    await page.keyboard.type('Small');
    await page.keyboard.press('Escape');
    await choose(/^Code/);
    await page.keyboard.type('a_b');
    await page.keyboard.press('Escape');
    await choose(/^Page break/);
    await choose(/^Table of contents/);
    expect(await driver.saved()).toBe(
      document(
        'Hello.\\footnote{Small}\n\n\\begin{verbatim}\na_b\n\\end{verbatim}\n\n\\newpage\n\n\\tableofcontents\n\nBye.',
      ),
    );
  });
});
