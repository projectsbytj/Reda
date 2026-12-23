/**
 * Tests pasting a DOI in the complete app. The answer of doi.org is replaced by a fixed one,
 * so the tests do not depend on the internet.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { AppDriver } from './appDriver.ts';

const TEXT = '\\documentclass{article}\n\\begin{document}\nAs shown in\n\nBye.\n\\end{document}\n';

let driver: AppDriver;

/** Starts the app with an answer for every DOI; null means that there is no internet. */
async function start(files: Record<string, string>, title: string | null): Promise<AppDriver> {
  driver = await AppDriver.start(files);
  await driver.app.evaluate(({ net }, name) => {
    net.fetch = async () => {
      // Long enough to type something in the meantime.
      await new Promise((resolve) => setTimeout(resolve, 1000));
      if (name === null) throw new Error('net::ERR_INTERNET_DISCONNECTED');
      const author = [{ family: 'Müller', given: 'A.' }];
      const issued = { 'date-parts': [[2020]] };
      return new Response(JSON.stringify({ type: 'journal-article', title: name, author, issued }));
    };
  }, title);
  return driver;
}

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

describe('pasting a DOI', () => {
  it.each(['Code', 'Visual'] as const)('adds a citation in the %s view', async (view) => {
    const app = await start({ 'main.tex': TEXT }, 'Beams & plates');
    await app.view(view);
    await app.typeAfter('As shown in', ' ');
    await app.pasteText('https://doi.org/10.1000/a_b');
    await app.see('Looking up 10.1000/a_b...');
    await app.page.keyboard.type(', beams bend.');
    await expect
      .poll(() => app.editorText(), { timeout: 5000 })
      .toContain(
        view === 'Code' ? 'in \\cite{muller2020}, beams bend.' : '[muller2020], beams bend.',
      );
    await app.page.keyboard.type(' Always.');

    expect(await app.saved()).toBe(
      TEXT.replace('shown in', 'shown in \\cite{muller2020}, beams bend. Always.').replace(
        '\\end',
        '\n\\bibliographystyle{plain}\n\\bibliography{references}\n\\end',
      ),
    );
    expect(app.read('references.bib')).toContain('title = {{Beams \\& plates}}');
    await app.see('No problems found.');
    expect(await app.page.getByRole('alert').count()).toBe(0);
  });

  it('keeps the DOI in the text without internet', async () => {
    const app = await start({ 'main.tex': TEXT }, null);
    await app.typeAfter('As shown in', ' ');
    await app.pasteText('10.1000/a');
    await app.see(/Check your internet connection/);
    expect(await app.saved()).toContain('As shown in 10.1000/a\n');
    // The compile must not remove the message.
    await app.see(/Check your internet connection/);
  });

  it('explains what an included file cannot do', async () => {
    const app = await start(
      { 'main.tex': TEXT.replace('Bye.', '\\input{one}'), 'one.tex': 'x' },
      'T',
    );
    await app.open('one.tex');
    await app.typeAfter('x', ' ');
    await app.pasteText('10.1000/a');
    await app.see(
      /add \\bibliographystyle\{plain\} and \\bibliography\{references\} at the end of main\.tex/,
    );
    expect(await app.saved('one.tex')).toBe('x \\cite{muller2020}');
  });
});
