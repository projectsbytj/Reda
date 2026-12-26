/**
 * Tests the visual view in the complete app: what the user does there, and which LaTeX
 * that writes into the file.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppDriver } from './appDriver.ts';

/** Wraps text in a small document with the packages that the tests need. */
const doc = (body: string) =>
  `\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n${body}\n\\end{document}\n`;

let driver: AppDriver;

/** Starts the app and switches to the visual view. */
async function start(files: Record<string, string>): Promise<AppDriver> {
  driver = await AppDriver.start(files);
  await driver.view('Visual');
  return driver;
}

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

describe('switching between the views', () => {
  it('leaves the file byte for byte the same', async () => {
    // Odd spacing, tabs, Windows line endings and no line break at the end, on purpose.
    const text = [
      '\\documentclass{article}  ',
      '\\usepackage{amsmath}',
      '\\newcommand{\\vect}[1]{\\mathbf{#1}}',
      '\\title{A  title}',
      '\\begin{document}',
      '\\maketitle',
      '\\section { Spaces }\\label{sec:a}',
      "Text\twith \\textbf {bold},  \\emph{it \\textit{and} more}\\ and 50\\,\\% --- ``quoted''. % note ",
      '',
      '',
      '   Inline $ a^2+ b $ and \\( \\vect{F} \\), see~\\ref{sec:a}.',
      '\\begin{itemize}',
      '\t\\item One',
      '  \\item[x] Two \\begin{enumerate} \\item Inner \\end{enumerate}',
      '\\end{itemize}',
      '\\begin{align*}',
      '  a &= b \\\\',
      '  c&=d',
      '\\end{align*}',
      '\\begin{tabular}{ll} 1 & 2 \\end{tabular}',
      '\\begin{tabular}{lX} 3 & 4 \\end{tabular}',
      '  \\begin{figure}[!b]  \\centering\\includegraphics[ width = .5\\textwidth ]{nothing.png}',
      '\\caption{',
      '    A \\textbf{caption}',
      '    in lines }\\label{fig:a}',
      '',
      '  \\end{figure}  ',
      '\\[ x \\]  ',
      '\\end{document}',
      'After the end.',
    ].join('\r\n');
    const app = await start({ 'main.tex': text });
    const { page } = app;

    for (let round = 0; round < 2; round++) {
      // Looking at things must not count as an edit: an equation, a chip, moving around.
      await page.locator('.v-formula').nth(round).click();
      await page.locator('math-field').waitFor();
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('Escape');
      await page.locator('math-field').waitFor({ state: 'detached' });
      await page.locator('.v-chip', { hasText: 'Title' }).click();
      await page.getByRole('region', { name: 'Document settings' }).waitFor();
      await page.keyboard.press('Escape');
      await page.getByRole('region', { name: 'Document settings' }).waitFor({ state: 'hidden' });
      await page.locator('.v-chip', { hasText: 'Table' }).click();
      await page.locator('.v-code').first().waitFor();
      await page.keyboard.press('Escape');
      for (const key of ['Control+Home', 'ArrowDown', 'ArrowRight', 'Control+End', 'ArrowUp']) {
        await page.keyboard.press(key);
      }
      await app.view('Code');
      await app.view('Visual');
    }
    expect(await page.getByText('Unsaved changes').count()).toBe(0);

    // Also when the file is written again because of an edit that is taken back.
    await app.typeAfter('One', 'x');
    await page.keyboard.press('Backspace');
    expect(await app.saved()).toBe(text);
  });
});

describe('writing', () => {
  it('writes correct LaTeX for text, formatting, headings and lists', async () => {
    const app = await start({ 'main.tex': doc('Intro.') });
    const { page } = app;
    await app.typeAfter('Intro', ' Costs 50% & $5, "quoted".');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Results');
    await page.getByLabel('Paragraph style').selectOption('Section');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Some ');
    await page.keyboard.press('Control+b');
    await page.keyboard.type('bold');
    await page.keyboard.press('Control+b');
    await page.keyboard.type(' text.');
    await page.keyboard.press('Enter');
    await page.keyboard.type('one');
    await app.click('Bullet list');
    await page.keyboard.press('Enter');
    await page.keyboard.type('two');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Done.');
    expect(await app.saved()).toBe(
      doc(
        [
          "Intro. Costs 50\\% \\& \\$5, ``quoted''.",
          '',
          '\\section{Results}',
          '',
          'Some \\textbf{bold} text.',
          '',
          '\\begin{itemize}',
          '  \\item one',
          '  \\item two',
          '\\end{itemize}',
          '',
          'Done.',
        ].join('\n'),
      ),
    );
    await app.see('No problems found.');
  });

  it('keeps the code complete when deleting, cutting and pasting across it', async () => {
    const app = await start({
      'main.tex': doc('Start \\textbf{bold words} middle.\n\n\\section{Title}\nEnd.'),
    });
    const { page } = app;
    // Select from the middle of the bold text to the end of its line.
    await page.locator('.cm-line', { hasText: 'Start' }).click();
    await page.keyboard.press('Home');
    // One more step than letters, because the edge of the bold text is a step too.
    for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+End');
    await page.keyboard.press('Control+x');
    await app.typeAfter('End', ' ');
    await page.keyboard.press('Control+v');
    expect(await app.saved()).toBe(
      doc('Start \\textbf{bold }\n\n\\section{Title}\nEnd. \\textbf{words} middle.'),
    );
    await app.see('No problems found.');
  });

  it('opens the code of unknown parts in place', async () => {
    const app = await start({
      'main.tex': doc('Before.\n\\begin{tabular}{lX}\nA & B\n\\end{tabular}\nAfter.'),
    });
    const { page } = app;
    await page.locator('.v-chip', { hasText: /tabular|Table/i }).click();
    await page.locator('.cm-line', { hasText: 'A & B' }).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' \\\\ C & D');
    expect(await app.saved()).toContain('A & B \\\\ C & D\n\\end{tabular}');
    // The code closes again when the cursor leaves it.
    await page.locator('.cm-line', { hasText: 'After' }).click();
    await page.locator('.cm-line', { hasText: 'A & B' }).waitFor({ state: 'detached' });
  });
});

describe('equations', () => {
  it('changes only the edited equation', async () => {
    const body = (formula: string) =>
      `Inline $a+ b$.\n\\begin{equation}\n  ${formula}\n  \\label{eq:a}\n\\end{equation}\nEnd.`;
    const app = await start({ 'main.tex': doc(body('x =  \\frac{1}{2}')) });
    const { page } = app;
    await page.locator('.v-formula-block').click();
    await page.locator('math-field:focus').waitFor();
    await page.keyboard.type('+y^2');
    await page.keyboard.press('Enter');
    const text = await app.saved();
    expect(text.replace(/\s+/g, '')).toBe(doc(body('x=\\frac{1}{2}+y^2')).replace(/\s+/g, ''));
    expect(text).toContain('Inline $a+ b$.\n\\begin{equation}\n  x');
    await app.see('No problems found.');
  });

  it('inserts an equation, and leaves nothing behind when it stays empty', async () => {
    const app = await start({ 'main.tex': doc('Energy') });
    const { page } = app;
    await app.typeAfter('Energy', ' ');
    await app.click('Equation in the text');
    // Without waiting for the box: no letter may be lost or land in the text.
    await page.keyboard.type('E=mc^2');
    await page.keyboard.press('Enter');
    await page.locator('.v-formula').waitFor();
    await page.locator('math-field').waitFor({ state: 'detached' });
    await page.keyboard.type(' is known.');
    await app.click('Centered equation');
    await page.keyboard.press('Escape');
    await page.getByText('New equation').waitFor({ state: 'detached' });
    expect(await app.saved()).toMatch(/\nEnergy \\\(E=mc\^2\\\) is known\.\s*\n\\end\{document\}/);
    await app.see('No problems found.');
  });
});

describe('the place of an equation', () => {
  it('shows it where the PDF has it, and can move it', async () => {
    const app = await start({ 'main.tex': doc('Text\n\n\\(x=5+7\\)\n\nEnd \\[y=1\\] here.') });
    const { page } = app;
    /** Distance between the middle of an equation and the middle of the text. */
    const offCenter = (index: number) =>
      page.evaluate((nth) => {
        const formula = document.querySelectorAll('.v-formula .ML__latex')[nth]!;
        const middle = (element: Element) => {
          const { left, right } = element.getBoundingClientRect();
          return (left + right) / 2;
        };
        return Math.abs(middle(formula) - middle(document.querySelector('.cm-content')!));
      }, index);
    // Its own line in the code does not make it an equation on its own line in the PDF.
    expect(await offCenter(0)).toBeGreaterThan(100);
    expect(await offCenter(1)).toBeLessThan(5);

    await page.locator('.v-formula').first().click();
    await page.locator('math-field:focus').waitFor();
    await app.click('Center on its own line');
    await page.getByRole('button', { name: 'Put in the text' }).waitFor();
    await page.locator('math-field:focus').waitFor();
    await page.keyboard.type('+1');
    await page.keyboard.press('Enter');
    expect(await offCenter(0)).toBeLessThan(5);
    expect(await app.saved()).toContain('\n\n\\begin{equation}\n  x=5+7+1\n\\end{equation}\n\n');
    await app.see('No problems found.');
  });

  it('centers a new equation by default, also after text', async () => {
    const app = await start({ 'main.tex': doc('Energy is here.') });
    await app.typeAfter('Energy', '');
    await app.page.keyboard.press('Control+Shift+M');
    await app.page.keyboard.type('a=b');
    await app.page.keyboard.press('Enter');
    await app.page.locator('.v-formula-block').waitFor();
    expect(await app.saved()).toContain('here.\n\\begin{equation}\n  a=b\n\\end{equation}');
  });
});

describe('jumping between PDF and source', () => {
  it('opens the clicked word of a paragraph, in both views', async () => {
    // All words are different, so the one before the typed mark shows what was found.
    const words = Array.from({ length: 80 }, (_, i) => `w${'abcdefgh'[i % 8]}${i}`);
    const app = await start({ 'main.tex': doc(words.join(' ')) });
    const { page } = app;
    for (const view of ['Visual', 'Code'] as const) {
      await app.view(view);
      // The bar above the PDF appears with it and moves the page down.
      await app.see('Page 1 of 1');
      // A new PDF can replace the page at any moment, so ask again until it is there.
      const box = await vi.waitFor(async () => {
        const found = await page.locator('.pdf-page canvas').first().boundingBox();
        if (!found) throw new Error('No page yet');
        return found;
      }, 5000);
      // In the second line of the paragraph, at its left edge.
      await page.mouse.dblclick(box.x + box.width * (142 / 612), box.y + box.height * (145 / 792));
      await page.locator('.cm-content:focus').waitFor();
      await page.keyboard.type('X');
      const text = await app.saved();
      const index = words.findIndex((word) => text.includes(`X${word}`));
      expect(index).toBeGreaterThan(8);
      expect(index).toBeLessThan(20);
      await page.keyboard.press('Control+z');
      await app.saved();
    }
  });

  const lines = Array.from({ length: 60 }, (_, i) => `Paragraph number ${i}.`);
  const text = doc(`${lines.join('\n\n')}\n\nThe last beam.`);

  it('shows the place of the cursor in the PDF', async () => {
    const app = await start({ 'main.tex': text });
    const { page } = app;
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+End');
    await page.locator('.cm-line', { hasText: 'last beam' }).click();
    await page.keyboard.press('Control+Alt+j');
    await page.locator('.pdf-page').nth(1).locator('.pdf-highlight').waitFor();
    // A new size draws all pages again, which must not take the mark away.
    const before = await page.locator('.pdf-page').nth(1).elementHandle();
    await page.getByTitle('Smaller').click();
    await page.waitForFunction((old) => !old?.isConnected, before);
    expect(await page.locator('.pdf-highlight').count()).toBe(1);
    await app.see('Page 2 of 2');
  });
});

it('keeps the bar above the editor in one row, with every button', async () => {
  await start({
    'main.tex': String.raw`\documentclass{article}
\newif\ifheavy
\begin{document}
Hello.
\end{document}
`,
  });
  const { page } = driver;
  const bar = page.getByRole('toolbar', { name: 'Editor' });
  const height = async () => (await bar.boundingBox())!.height;
  /** The names of the buttons that are not in the menu "More". */
  const direct = () =>
    bar.locator(':scope > button').evaluateAll((all) => all.map((one) => one.ariaLabel));
  const settings = page.getByRole('button', { name: 'Document settings', exact: true });

  await driver.resize(1280, 800);
  await expect.poll(height).toBeLessThan(40);
  await expect.poll(async () => bar.evaluate((one) => one.scrollWidth - one.clientWidth)).toBe(0);
  expect(await direct()).toEqual([
    'Bold',
    'Italic',
    'Bullet list',
    'Numbered list',
    'Centered equation',
    'Equation in the text',
    'Insert',
    'Note',
    'All notes (0)',
    'Document settings',
    'Show in PDF',
  ]);

  await driver.resize(1000, 800);
  await expect.poll(height).toBeLessThan(40);
  await expect.poll(direct).toContain('More');
  expect(await direct()).not.toContain('Document settings');
  await bar.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: /^Show in PDF/ }).waitFor();
  await settings.click();
  await page.getByRole('region', { name: 'Document settings' }).waitFor();

  await driver.resize(800, 800);
  await page.locator('.cm-line', { hasText: 'Hello.' }).click();
  await expect.poll(height).toBeLessThan(40);
  await bar.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: /^Note/ }).waitFor();
  await page.getByRole('button', { name: 'Bullet list', exact: true }).click();
  expect(await driver.saved()).toContain('\\item Hello.');

  await driver.resize(1900, 800);
  await expect.poll(direct).not.toContain('More');
  await settings.click();
  await expect.poll(() => bar.innerText()).toMatch(/Insert\s+Note/);
});
