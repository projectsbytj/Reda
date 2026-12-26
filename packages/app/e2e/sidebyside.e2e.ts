/**
 * Tests images side by side in the complete app: adding one, the captions and controls of the
 * parts, references to them, and that LaTeX prints what the visual view shows.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { AppDriver } from './appDriver.ts';
import { png } from './png.ts';

const FIGURE = [
  '\\begin{figure}[htbp]',
  '  \\centering',
  '  \\includegraphics[width=0.8\\linewidth]{figures/a.png}',
  '  \\caption{Two beams}',
  '  \\label{fig:beams}',
  '\\end{figure}',
].join('\n');

const part = (name: string, caption = '', width = '0.48') =>
  [
    `  \\begin{subfigure}[t]{${width}\\linewidth}`,
    '    \\centering',
    `    \\includegraphics[width=\\linewidth]{figures/${name}.png}`,
    `    \\caption{${caption}}`,
    '  \\end{subfigure}',
  ].join('\n');

const figure = (...parts: string[]) =>
  FIGURE.replace(/ {2}\\includegraphics.*/, () => parts.join(''));

const doc = (body: string, packages = ['graphicx']) =>
  [
    '\\documentclass{article}',
    ...packages.map((name) => `\\usepackage{${name}}`),
    '\\begin{document}',
    `Compare Figure~\\ref{fig:beams}.\n\n${body}\n\nBye.`,
    '\\end{document}\n',
  ].join('\n');

const IMAGES = {
  'figures/a.png': png(300, 200, 60),
  'figures/b.png': png(300, 200, 120),
  'figures/c.png': png(200, 260, 180),
};
const base64 = (width: number, height: number, shade: number) =>
  png(width, height, shade).toString('base64');

let driver: AppDriver;

async function start(files: Record<string, string>): Promise<AppDriver> {
  driver = await AppDriver.start({ ...files, ...IMAGES });
  await driver.view('Visual');
  if (files['main.tex']!.includes('figures/a')) {
    await driver.page.locator('.v-picture canvas').first().waitFor();
  }
  return driver;
}

const controls = () => driver.page.getByRole('toolbar', { name: 'Figure' });
const press = (name: string) => controls().getByRole('button', { name, exact: true }).click();
const parts = () => driver.page.locator('.v-part');

/** Where the pictures are on the page, relative to the figure and in percent of its width. */
const places = (container: string, items: string) =>
  driver.page.evaluate(
    ([outer, inner]) => {
      const whole = document.querySelector(outer!)!.getBoundingClientRect();
      return [...document.querySelectorAll(`${outer} ${inner}`)].map((element) => {
        const box = element.getBoundingClientRect();
        return {
          left: Math.round(((box.left - whole.left) / whole.width) * 100),
          width: Math.round((box.width / whole.width) * 100),
          bottom: Math.round(box.bottom - whole.top),
        };
      });
    },
    [container, items],
  );

afterEach(async () => {
  const errors = driver.pageErrors;
  await driver.dispose();
  expect(errors).toEqual([]);
});

describe('images side by side', () => {
  it('are made by dropping an image on an edge, and get captions', async () => {
    const app = await start({ 'main.tex': doc(FIGURE) });
    const { page } = app;
    const mark = page.locator('.v-drop-mark');
    const image = base64(200, 260, 200);
    for (const [side, text] of [
      ['middle', 'Replace this image'],
      ['left', 'Put beside it'],
      ['right', 'Put beside it'],
    ] as const) {
      await app.dropImageOnPicture('d.png', image, side, { onlyDrags: true });
      await expect.poll(() => mark.textContent()).toBe(text);
      await expect.poll(() => mark.getAttribute('class')).toContain(`v-drop-${side}`);
    }
    const before = (await page.locator('.v-picture').boundingBox())!;
    const strip = (await mark.boundingBox())!;
    expect(Math.abs(strip.x + strip.width - before.x - before.width)).toBeLessThan(2);

    await app.dropImageOnPicture('d.png', image, 'right');
    await expect.poll(() => parts().count()).toBe(2);
    expect(await mark.count()).toBe(0);
    const packages = ['subcaption', 'graphicx'];
    // An image that is higher than wide also gets a limit for its height.
    const tall = (caption = '') =>
      part('d', caption).replace(
        'width=\\linewidth',
        'width=\\linewidth, height=0.8\\textheight, keepaspectratio',
      );
    expect(await app.saved()).toBe(doc(figure(part('a'), '\\hfill\n', tall()), packages));
    await app.see('No problems found.');

    // Beside each other, and the pictures end at the same height, as in the PDF.
    await expect.poll(() => page.locator('.v-part canvas').count()).toBe(2);
    const [left, right] = await places('.v-parts', '.v-picture');
    expect(left).toMatchObject({ left: 0, width: 48 });
    expect(right).toMatchObject({ left: 52, width: 48, bottom: left!.bottom });

    await parts().first().locator('.v-part-caption').click();
    await page.keyboard.type('Steel, 5 %');
    await page.keyboard.press('Tab');
    await page.keyboard.type('Oak & more');
    await page.keyboard.press('Enter');
    // The shared caption is normal text below them.
    await page.keyboard.type(' in a test');
    const written = figure(part('a', 'Steel, 5 \\%'), '\\hfill\n', tall('Oak \\& more'));
    const complete = doc(written.replace('Two beams', 'Two beams in a test'), packages);
    expect(await app.saved()).toBe(complete);
    await expect
      .poll(() => parts().locator('.v-part-caption').allTextContents())
      .toEqual(['(a)Steel, 5 %', '(b)Oak & more']);
    // Half a command would break the figure, so it stays in the field until it is complete.
    await parts().first().locator('.v-part-caption').click();
    await page.keyboard.press('Escape');
    await app.see('No problems found.');

    // One step takes the image away again.
    for (let step = 0; step < 4 && app.read('main.tex').includes('subfigure'); step++) {
      await page.keyboard.press('Control+z');
      await app.saved();
    }
    expect(await app.saved()).toBe(doc(FIGURE));
  });

  it('have controls for the width, the order and the image, each one step', async () => {
    const text = doc(figure(part('a', 'One'), '\\hfill\n', part('b', 'Two')), [
      'subcaption',
      'graphicx',
    ]);
    const app = await start({ 'main.tex': text });
    const { page } = app;
    const captions = () => parts().locator('.v-part-text').allTextContents();
    await parts().nth(1).locator('.v-picture').click();
    await controls().getByText('Image (b)').waitFor();
    await press('Third');
    await expect.poll(async () => (await places('.v-parts', '.v-part'))[1]!.width).toBe(31);
    await press('Move left');
    await expect.poll(captions).toEqual(['Two', 'One']);
    // The bar went along with the image, and the first one cannot go further.
    await controls().getByText('Image (a)').waitFor();
    expect(await controls().getByRole('button', { name: 'Move left' }).isDisabled()).toBe(true);
    await controls().getByLabel('Width').fill('60');
    await page.keyboard.press('Enter');
    // Now both do not fit in one row, in the visual view and in the PDF.
    await expect.poll(() => page.locator('.v-row').count()).toBe(2);
    expect(await app.saved()).toBe(
      text.replace(
        figure(part('a', 'One'), '\\hfill\n', part('b', 'Two')),
        figure(part('b', 'Two', '0.6'), '\\par\\medskip\n', part('a', 'One')),
      ),
    );
    await app.see('No problems found.');

    let choosing = page.waitForEvent('filechooser');
    await press('Add image beside it');
    await (
      await choosing
    ).setFiles({ name: 'new.png', mimeType: 'image/png', buffer: png(300, 200, 0) });
    await expect.poll(() => parts().count()).toBe(3);
    await controls().getByText('Image (b)').waitFor();
    await press('Remove image');
    await expect.poll(() => parts().count()).toBe(2);
    choosing = page.waitForEvent('filechooser');
    await press('Replace image');
    await (
      await choosing
    ).setFiles({ name: 'other.png', mimeType: 'image/png', buffer: png(300, 200, 30) });
    await page.getByRole('img', { name: 'Image figures/other.png' }).waitFor();
    expect(await app.saved()).toContain('{figures/other.png}');
    // The images stay in the project.
    expect(app.read('figures/new.png')).not.toBe('');

    // Back to the start: replace, remove, add, width, move, width.
    await page.locator('.v-picture').first().click();
    for (let step = 0; step < 6; step++) await page.keyboard.press('Control+z');
    expect(await app.saved()).toBe(text);

    // With one image left, it is a normal figure again. Nothing that was written gets lost.
    await parts().first().locator('.v-picture').click();
    await page.keyboard.press('Delete');
    await expect.poll(() => parts().count()).toBe(0);
    expect(await app.saved()).toBe(
      doc(FIGURE.replace('a.png', 'b.png').replace('Two beams', 'Two beams. Two'), [
        'subcaption',
        'graphicx',
      ]),
    );
    await page.keyboard.press('Control+z');
    expect(await app.saved()).toBe(text);
  });

  it('can be referred to one by one', async () => {
    const text = doc(figure(part('a'), '\\hfill\n', part('b', 'Bent')), ['subcaption', 'graphicx']);
    const app = await start({ 'main.tex': text });
    const { page } = app;
    await app.typeAfter('Bye.', ' See');
    await page.getByRole('button', { name: 'Insert', exact: true }).click();
    await page.getByRole('button', { name: /^Reference/ }).click();
    const options = page.locator('li[role=option]');
    await options.filter({ hasText: 'Figure 1a' }).waitFor();
    expect(await options.allTextContents()).toHaveLength(3);
    await page.getByRole('combobox', { name: 'Search' }).fill('1a');
    await page.keyboard.press('Enter');
    await page.locator('.cm-line', { hasText: 'Bye. See Figure\u00a01a' }).waitFor();
    const saved = await app.saved();
    expect(saved).toContain('Bye. See Figure~\\ref{fig:beams-a}');
    expect(saved).toContain('\\caption{}\\label{fig:beams-a}\n  \\end{subfigure}\\hfill');
    await app.see('No problems found.');
    // The number in the PDF is the same.
    await expect
      .poll(() => page.locator('.pdf-text').first().textContent())
      .toMatch(/See Figure\s*1a/);

    const reference = page.locator('.v-reference', { hasText: '1a' });
    await reference.hover();
    await page.locator('.reference-tip', { hasText: 'Figure 1a' }).waitFor();
    await reference.click();
    await controls().getByText('Image (a)').waitFor();
    // Pasting replaces the selected image, and not the other one.
    await app.pasteImage('pasted.png', base64(300, 200, 10));
    await parts().first().getByRole('img', { name: 'Image figures/pasted.png' }).waitFor();
    expect(await parts().count()).toBe(2);
  });

  it('are made with Ctrl+K in an included file, which says what to add', async () => {
    const main = [
      '\\documentclass{article}',
      '\\usepackage{graphicx}',
      '\\begin{document}',
      '\\input{part}',
      '\\end{document}\n',
    ].join('\n');
    const app = await start({ 'main.tex': main, 'part.tex': `Text.\r\n\r\n${FIGURE}\r\n` });
    const { page } = app;
    await app.open('part.tex');
    await app.view('Visual');
    await page.locator('.v-picture canvas').waitFor();
    const run = async () => {
      await page.keyboard.press('Control+k');
      await page.keyboard.type('side by side');
      await page.keyboard.press('Enter');
    };
    await page.locator('.cm-line', { hasText: 'Text.' }).click();
    await run();
    await app.see('Click the picture that gets another image beside it, then try again.');
    await page.locator('.v-figure-caption').click();
    const choosing = page.waitForEvent('filechooser');
    await run();
    const images = [png(200, 100, 0), png(200, 100, 90)];
    await (
      await choosing
    ).setFiles(
      images.map((buffer, index) => ({ name: `n${index}.png`, mimeType: 'image/png', buffer })),
    );
    await expect.poll(() => parts().count()).toBe(3);
    await app.see(/Add \\usepackage\{subcaption\} in main\.tex/);
    const saved = await app.saved('part.tex');
    expect(saved).toContain('\\end{subfigure}\\hfill\r\n  \\begin{subfigure}[t]{0.31');
    expect(app.read('main.tex')).toBe(main);
    // The compiler's own message is explained as well.
    await app.see(/needs the .?subcaption.? package/);

    // It works in the code view too, for the figure with the cursor.
    await app.view('Code');
    await page.locator('.cm-line', { hasText: '\\caption{Two beams}' }).click();
    const again = page.waitForEvent('filechooser');
    await run();
    await (
      await again
    ).setFiles({ name: 'n4.png', mimeType: 'image/png', buffer: png(200, 100, 200) });
    await expect.poll(() => app.editorText(), { timeout: 10_000 }).toContain('n4.png');
    expect((await app.saved('part.tex')).match(/begin\{subfigure\}/g)).toHaveLength(4);
  });

  it('look like the PDF for four images, and stay code when Reda does not know better', async () => {
    const four = figure(
      part('a'),
      '\\hfill\n',
      part('b', 'With words'),
      '\\par\\medskip\n',
      part('c', 'A longer caption that needs more than one line below this picture'),
      '\\hfill\n',
      part('a'),
    );
    const byHand = '\\begin{figure}\\subcaptionbox{A}{\\includegraphics{a}}\\end{figure}';
    const app = await start({
      'main.tex': doc(`${four}\n\n${byHand}`.replace('{a}}\\end', '{figures/a}}\\end'), [
        'subcaption',
        'graphicx',
      ]),
    });
    const { page } = app;
    await page.locator('.v-chip', { hasText: 'Figure' }).waitFor();
    await app.see('No problems found.');
    expect(await page.locator('.v-row').count()).toBe(2);
    await expect.poll(() => page.locator('.v-part canvas').count()).toBe(4);
    const shown = await places('.v-parts', '.v-picture');
    expect(shown.map(({ left }) => left)).toEqual([0, 52, 0, 52]);
    expect(shown[0]!.bottom).toBe(shown[1]!.bottom);
    expect(shown[2]!.bottom).toBe(shown[3]!.bottom);
  });
});
