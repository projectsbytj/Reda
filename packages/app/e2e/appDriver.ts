/**
 * Starts the real app for a test and offers short names for what a user sees and does.
 *
 * Every test gets its own project folder and its own settings folder, so the tests never
 * touch the user's documents or settings.
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {
  _electron,
  type ElectronApplication,
  type JSHandle,
  type Locator,
  type Page,
} from 'playwright-core';

const appFolder = path.join(import.meta.dirname, '..');
// Outside Electron, this package only contains the path of its program.
const electronPath = createRequire(import.meta.url)('electron') as string;

/** One running app with a temporary project. */
export class AppDriver {
  readonly app: ElectronApplication;
  readonly page: Page;
  /** Errors the page reported; a test should end with none. */
  readonly pageErrors: string[] = [];
  readonly #folder: string;
  /** What the main process printed. */
  #printed = '';

  private constructor(app: ElectronApplication, page: Page, folder: string) {
    this.app = app;
    this.page = page;
    this.#folder = folder;
    app.process().stderr?.on('data', (text) => (this.#printed += String(text)));
    page.on('pageerror', (error) => this.pageErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') this.pageErrors.push(message.text());
    });
  }

  /** Full path of the project folder. */
  get project(): string {
    return path.join(this.#folder, 'project');
  }

  /** Makes the app delete files at once, so that a test does not fill the real recycle bin. */
  async replaceRecycleBin(): Promise<void> {
    await this.app.evaluate(({ shell }) => {
      shell.trashItem = async (file) => process.getBuiltinModule('fs').promises.rm(file);
    });
  }

  /** Starts the app with these files open; the keys are file names. */
  static async start(files: Record<string, string | Uint8Array>): Promise<AppDriver> {
    const driver = await AppDriver.launch(files, (project) => ({ lastFolder: project }));
    await driver.compiled();
    return driver;
  }

  /**
   * Starts the app with other remembered settings, and does not wait for a document.
   *
   * @param settingsFor Gets the full path of the project folder.
   */
  static async launch(
    files: Record<string, string | Uint8Array>,
    settingsFor: (project: string) => object,
  ): Promise<AppDriver> {
    // The real path, as Reda stores it. Windows can give the temporary folder with a short
    // name such as RUNNER~1.
    const folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'reda app test ')));
    const settings = path.join(folder, 'settings');
    const project = path.join(folder, 'project');
    fs.mkdirSync(settings);
    fs.mkdirSync(project);
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(project, name)), { recursive: true });
      fs.writeFileSync(path.join(project, name), text);
    }
    // The app reopens the last folder, so no test has to use the system's folder dialog.
    fs.writeFileSync(path.join(settings, 'settings.json'), JSON.stringify(settingsFor(project)));
    const app = await _electron.launch({
      executablePath: electronPath,
      args: [appFolder, `--user-data-dir=${settings}`],
      // Playwright would otherwise force light colours.
      colorScheme: null,
    });
    // The sample document goes in the documents folder, which must not be the user's own.
    await app.evaluate(({ app: main }, documents) => main.setPath('documents', documents), folder);
    const driver = new AppDriver(app, await app.firstWindow(), folder);
    // On a small screen, such as that of GitHub's Windows computers, the window starts smaller.
    // Then buttons are in the menu "More" where a test does not look for them.
    await driver.resize(1400, 900);
    return driver;
  }

  /** The temporary folder that contains the project folder and stands in for the documents. */
  get folder(): string {
    return this.#folder;
  }

  /** Reads the settings that the app has saved. */
  settings(): Record<string, unknown> {
    return JSON.parse(
      fs.readFileSync(path.join(this.#folder, 'settings', 'settings.json'), 'utf8'),
    ) as Record<string, unknown>;
  }

  /** The file that tells the MCP server which folder is open. */
  get connectionFile(): string {
    return path.join(this.#folder, 'settings', 'ai-connection.json');
  }

  /** Reads a project file from disk. */
  read(name: string): string {
    return fs.readFileSync(path.join(this.#folder, 'project', name), 'utf8');
  }

  /** Changes a project file like another program would. */
  write(name: string, contents: string | Uint8Array): void {
    fs.writeFileSync(path.join(this.#folder, 'project', name), contents);
  }

  /** Deletes a project file. */
  delete(name: string): void {
    fs.rmSync(path.join(this.#folder, 'project', name));
  }

  /** Waits until the status bar shows this text. */
  async status(pattern: RegExp): Promise<void> {
    // Looks at every frame. A locator only looks twice per second and would miss a short
    // compile.
    try {
      await this.page.waitForFunction(
        (source) =>
          new RegExp(source).test(
            document.querySelector('footer [role=status]')?.textContent ?? '',
          ),
        pattern.source,
      );
    } catch (error) {
      // Says what the window showed instead, because the window is gone when someone reads this.
      const shown = await this.page
        .evaluate(
          () =>
            `${location.href} ${document.readyState}: ${document.body.innerText.slice(0, 1000)}`,
        )
        .catch(String);
      throw new Error(
        `Waited for ${pattern}. ${this.pageErrors.join(' ')}\n${shown}\n${this.#printed.slice(-2000)}`,
        {
          cause: error,
        },
      );
    }
  }

  /** Waits until no compile is running. */
  async compiled(): Promise<void> {
    await this.status(/Compiled|Failed|Stopped/);
  }

  /** Waits until a message or button text is visible. */
  async see(text: string | RegExp): Promise<void> {
    await this.page.getByText(text).first().waitFor();
  }

  /** Clicks a button by its text. */
  async click(name: string | RegExp): Promise<void> {
    await this.page.getByRole('button', { name }).click();
  }

  /** Opens a file from the file list. */
  async open(name: string): Promise<void> {
    await this.page.getByRole('navigation').getByTitle(name, { exact: true }).click();
  }

  /** Types at the end of the line that contains a text. */
  async typeAfter(text: string, typed: string): Promise<void> {
    await this.page.locator('.cm-line', { hasText: text }).click();
    await this.page.keyboard.press('End');
    await this.page.keyboard.type(typed);
  }

  /**
   * Pastes an image file at the cursor, without touching the user's clipboard.
   *
   * @param text Text that is on the clipboard together with the image.
   */
  async pasteImage(name: string, base64: string, text = ''): Promise<void> {
    await this.#paste(await this.#imageData(name, base64, text));
  }

  /** Pastes cells like a spreadsheet offers them: as text with tabs, as HTML and as a picture. */
  async pasteCells(text: string, base64: string): Promise<void> {
    const data = await this.#imageData('image.png', base64, text);
    await data.evaluate((clipboardData) =>
      clipboardData.setData(
        'text/html',
        '<html><body><table><tr><td>x</td></tr></table></body></html>',
      ),
    );
    await this.#paste(data);
  }

  /** Pastes text that another program also offers with its formatting. */
  async pasteHtml(html: string, text: string): Promise<void> {
    await this.#paste(
      await this.page.evaluateHandle(
        ([rich, plain]) => {
          const data = new DataTransfer();
          data.setData('text/html', rich!);
          data.setData('text/plain', plain!);
          return data;
        },
        [html, text],
      ),
    );
  }

  /** Pastes normal text at the cursor. */
  async pasteText(text: string): Promise<void> {
    await this.#paste(
      await this.page.evaluateHandle((plain) => {
        const data = new DataTransfer();
        data.setData('text/plain', plain);
        return data;
      }, text),
    );
  }

  async #paste(data: JSHandle<DataTransfer>): Promise<void> {
    // Playwright's own dispatchEvent creates a paste event without contents.
    await data.evaluate((clipboardData) => {
      const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
      const { activeElement } = document;
      const isField = activeElement instanceof HTMLInputElement;
      (isField ? activeElement : document.querySelector('.cm-content'))?.dispatchEvent(event);
    });
  }

  /** Drops an image file on the line that contains a text. */
  async dropImage(name: string, base64: string, line: string): Promise<void> {
    await this.#drop(this.page.locator('.cm-line', { hasText: line }), name, base64);
  }

  /**
   * Drops an image file on a picture in the visual view.
   *
   * @param side Where on the picture; an edge puts the image beside it.
   * @param onlyDrags True to hold it there without dropping it.
   */
  async dropImageOnPicture(
    name: string,
    base64: string,
    side: 'left' | 'middle' | 'right' = 'middle',
    { index = 0, onlyDrags = false } = {},
  ): Promise<void> {
    const at = { left: 0.05, middle: 0.5, right: 0.95 }[side];
    const picture = this.page.locator('.v-picture').nth(index);
    await this.#drop(picture, name, base64, at, onlyDrags ? 'dragover' : 'drop');
  }

  /** @param at The place in the element, from 0 at its left edge to 1 at its right one. */
  async #drop(
    target: Locator,
    name: string,
    base64: string,
    at = 0,
    type: 'dragover' | 'drop' = 'drop',
  ): Promise<void> {
    const box = (await target.boundingBox())!;
    await target.dispatchEvent(type, {
      dataTransfer: await this.#imageData(name, base64),
      clientX: Math.round(box.x + (at === 0 ? 10 : box.width * at)),
      clientY: Math.round(box.y + box.height / 2),
    });
  }

  /** Creates what the browser hands over when a user pastes or drops an image. */
  #imageData(name: string, base64: string, text = '') {
    return this.page.evaluateHandle(
      (image) => {
        const bytes = Uint8Array.from(atob(image.base64), (char) => char.charCodeAt(0));
        const data = new DataTransfer();
        data.items.add(new File([bytes], image.name, { type: 'image/png' }));
        if (image.text) data.setData('text/plain', image.text);
        return data;
      },
      { name, base64, text },
    );
  }

  /** Changes the size of the window. */
  async resize(width: number, height: number): Promise<void> {
    await this.app.evaluate(
      ({ BrowserWindow }, size) =>
        BrowserWindow.getAllWindows()[0]!.setSize(size.width, size.height),
      { width, height },
    );
    await this.page.waitForFunction((outer) => window.outerWidth === outer, width);
  }

  /** Switches to the visual or the code view. */
  async view(name: 'Visual' | 'Code'): Promise<void> {
    await this.page.getByRole('button', { name, exact: true }).click();
    await this.page
      .locator(name === 'Visual' ? '.cm-visual' : '.cm-editor:not(.cm-visual)')
      .waitFor();
  }

  /** Saves with the keyboard and returns the file once the compile has finished. */
  async saved(name = 'main.tex'): Promise<string> {
    await this.page.keyboard.press('Control+s');
    await this.status(/Compiling/);
    await this.compiled();
    return this.read(name);
  }

  /** The text in the editor. */
  async editorText(): Promise<string> {
    return (await this.page.locator('.cm-line').allInnerTexts()).join('\n');
  }

  /** Counts the dark dots on the first PDF page: a fingerprint of what it shows. */
  async pdfInk(): Promise<number> {
    const canvas = this.page.locator('.pdf-page canvas').first();
    await canvas.waitFor();
    return canvas.evaluate((element) => {
      const { width, height } = element as HTMLCanvasElement;
      const context = (element as HTMLCanvasElement).getContext('2d');
      const dots = context?.getImageData(0, 0, width, height).data ?? [];
      let dark = 0;
      for (let i = 0; i < dots.length; i += 4) if (dots[i]! < 128) dark++;
      return dark;
    });
  }

  /** Closes the window like a user, which also saves. */
  async close(): Promise<void> {
    const closed = this.app.waitForEvent('close');
    await this.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
    await closed;
  }

  /** Stops the app if it still runs, and removes the temporary folder. */
  async dispose(): Promise<void> {
    await this.app.close().catch(() => {});
    // Windows can keep files locked for a moment after a program ends.
    fs.rmSync(this.#folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
