/**
 * Follows which file LaTeX is reading, from what it prints while it runs.
 *
 * Tectonic writes the log file only at the end, so a compile that was stopped has none. The
 * printed text is all that is left. LaTeX prints "(name" when it opens a file and ")" when it
 * closes it, but documents can print parentheses too. This class rather knows nothing than
 * something wrong: the user would search for a mistake in the wrong file.
 */

/** Length at which TeX breaks a line in two, even in the middle of a file name. */
const WRAP_LENGTH = 79;
/** Longer than any file name. A document can print full lines forever. */
const MAX_LINE = 1000;
/** No document needs this many. More means that the document prints parentheses forever. */
const MAX_NAMES = 2000;

/** Tectonic's own message about a download, which can be in the middle of a line of LaTeX. */
const DOWNLOAD = /note: downloading .+$/;
/** Tectonic starts LaTeX, or starts it again for the references. */
const NEW_RUN = /^note: (?:Running|Rerunning) /;
/** LaTeX quotes a piece of the text in the line after this one. */
const BAD_BOX = /^(?:Overfull|Underfull) .+ at lines? \d/;
/** What LaTeX prints between file names, such as the numbers of finished pages. */
const NO_TEXT = /\[[^\]]*\]?|\{[^}]*\}|<[^>]*>|\s/g;

/** The files that are open now. */
export class ReadingFile {
  readonly #find: (name: string) => string | null;
  /** What `find` answered. A name can appear thousands of times. */
  readonly #found = new Map<string, string | null>();
  /** The open files. A parenthesis that is no file is `unknown`. */
  #open: { file: string | null; unknown: boolean }[] = [];
  /** True when the parentheses can no longer be trusted, until LaTeX starts again. */
  #isLost = false;
  #line = '';
  #skipNext = false;

  /** @param find Returns the full path of a file of the user, or null for any other name. */
  constructor(find: (name: string) => string | null) {
    this.#find = find;
  }

  /** Reads one complete line of the output. */
  addLine(line: string): void {
    if (NEW_RUN.test(line)) {
      this.#open = [];
      this.#isLost = false;
      this.#line = '';
      this.#skipNext = false;
      return;
    }
    if (this.#isLost) return;
    if (DOWNLOAD.test(line)) {
      // LaTeX's own line goes on after the message.
      this.#line += line.replace(DOWNLOAD, '');
      return;
    }
    this.#line += line;
    const length = [...this.#line].length;
    if (length > 0 && length % WRAP_LENGTH === 0 && length < MAX_LINE) return;
    this.#follow(this.#line);
    this.#line = '';
  }

  /**
   * The user's file that LaTeX reads now, or null if that is not certain.
   *
   * @param rest The beginning of a line that is not complete yet.
   */
  current(rest = ''): string | null {
    if (this.#line || rest) {
      const last = this.#line + rest;
      this.#line = '';
      this.#follow(last);
    }
    if (this.#isLost) return null;
    // A package that the user's file loads does not matter, but unknown text does.
    const innermost = this.#open.findLast(({ file, unknown }) => file !== null || unknown);
    return innermost?.file ?? null;
  }

  #follow(line: string): void {
    if (this.#skipNext) {
      this.#skipNext = false;
      return;
    }
    this.#skipNext = BAD_BOX.test(line);

    const before = this.#open.length;
    let end = 0;
    let hasText = false;
    for (const match of line.matchAll(/\)|\("?([^()[\]{}"<]*)"?/g)) {
      hasText ||= line.slice(end, match.index).replace(NO_TEXT, '') !== '';
      end = match.index + match[0].length;
      if (match[0] !== ')') {
        this.#open.push(this.#describe(match[1]!.trim()));
      } else if (this.#open.length === 0 || (hasText && this.#open.length <= before)) {
        // Such as a smiley. It would close a file that is still open.
        this.#isLost = true;
        return;
      } else this.#open.pop();
    }
    if (this.#open.length > MAX_NAMES || this.#found.size > MAX_NAMES) this.#isLost = true;
  }

  #describe(name: string): { file: string | null; unknown: boolean } {
    if (!this.#found.has(name)) this.#found.set(name, name ? this.#find(name) : null);
    const file = this.#found.get(name) ?? null;
    // LaTeX's own files are not in the user's folder, but their ending identifies them.
    return { file, unknown: file === null && !/^\S+\.[a-z]{2,4}$/.test(name) };
  }
}
