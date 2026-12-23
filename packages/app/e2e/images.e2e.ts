/**
 * Tests pasting and dropping images in the complete app, up to the image in the PDF.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { AppDriver } from './appDriver.ts';

/** A black square of 1 by 1 pixel. In the PDF it is as wide as the figure. */
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==';

const TEXT = '\\documentclass{article}\n\\begin{document}\nHello.\n\nBye.\n\\end{document}\n';

/** What Reda writes for an image, with a caption typed by the user. */
const figure = (name: string, caption: string) =>
  [
    '\\begin{figure}[htbp]',
    '  \\centering',
    `  \\includegraphics[width=0.8\\linewidth]{figures/${name}.png}`,
    `  \\caption{${caption}}`,
    `  \\label{fig:${name}}`,
    '\\end{figure}',
  ].join('\n');

let driver: AppDriver;

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

describe('inserting an image', () => {
  it.each(['Code', 'Visual'] as const)('pastes a screenshot in the %s view', async (view) => {
    driver = await AppDriver.start({ 'main.tex': TEXT });
    const app = driver;
    const ink = await app.pdfInk();
    await app.view(view);
    await app.page.locator('.cm-line', { hasText: 'Hello.' }).click();
    await app.pasteImage('image.png', PNG);
    if (view === 'Visual') await app.see('Write a caption');
    else await app.page.locator('.cm-line', { hasText: '\\caption' }).waitFor();
    await app.page.keyboard.type('A beam');

    expect(await app.saved()).toBe(
      TEXT.replace('{article}\n', '{article}\n\\usepackage{graphicx}\n').replace(
        'Hello.\n',
        `Hello.\n\n${figure('figure-1', 'A beam')}\n`,
      ),
    );
    await app.see('No problems found.');
    // The black square proves that LaTeX found the image.
    await expect.poll(() => app.pdfInk(), { timeout: 10_000 }).toBeGreaterThan(ink + 10_000);

    // One undo takes the typing back, the next one the figure.
    for (let step = 0; step < 2; step++) await app.page.keyboard.press('Control+z');
    expect(await app.saved()).toBe(TEXT);
  });

  it('drops an image file where the mouse is', async () => {
    driver = await AppDriver.start({ 'main.tex': TEXT });
    await driver.dropImage('Beam Test.png', PNG, 'Bye.');
    await driver.page.locator('.cm-line', { hasText: '\\caption' }).waitFor();
    expect(await driver.saved()).toContain(`Bye.\n\n${figure('beam-test', '')}\n\\end{document}`);
  });

  it('pastes the text when there is text as well', async () => {
    driver = await AppDriver.start({ 'main.tex': TEXT });
    await driver.page.locator('.cm-line', { hasText: 'Bye.' }).click();
    await driver.page.keyboard.press('End');
    await driver.pasteImage('image.png', PNG, ' From Word.');
    expect(await driver.saved()).toBe(TEXT.replace('Bye.', 'Bye. From Word.'));
  });

  it('explains when the image type does not work', async () => {
    driver = await AppDriver.start({ 'main.tex': TEXT });
    await driver.pasteImage('image.png', btoa('GIF89a'));
    await driver.see(/LaTeX cannot use this type of image/);
    expect(await driver.editorText()).not.toContain('figure');
  });
});
