# Decisions

Every choice made while building, with the reason. The overall plan is separate.

## Phase 0 (2026-12-16)

### Differences from the plan

| Plan                                                       | What we do                                        | Reason                                                                            |
| ---------------------------------------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------- |
| Latest versions                                            | TypeScript 6.0.3 instead of 7.0.2                 | typescript-eslint 8.76.0, which checks our code, supports only versions below 6.1 |
| Scaffold with the electron-vite template, then restructure | Wrote the same parts directly in the final layout | Avoids generating files and then moving or deleting most of them                  |

### Structure

- **The app uses core's TypeScript files directly.** There is no separate build step for core, so
  a change in core shows up at once. Node.js can run these files too, which lets
  `scripts/*.mjs` share code with the app.
- **All libraries are devDependencies.** The build copies the code it needs into `out/`, so the
  packaged app needs no `node_modules`. Consequence: check security with plain `npm audit`,
  because `npm audit --omit=dev` skips everything.
- **The preload script is built as CommonJS (`.cjs`).** Electron's sandbox requires it.
- **ESLint enforces two design rules:** core and mcp cannot import Electron or React, and the
  interface cannot import Electron or Node.js.

### Tectonic

- **Version 0.17.0**, the newest numbered release. The newer "continuous" build changes without
  notice, so it cannot be pinned.
- **Windows: `msvc` build. Linux: `musl` build**, which includes the libraries it needs and
  therefore depends less on the Linux distribution.
- The SHA-256 checksums in `scripts/fetch-tectonic.mjs` come from GitHub's release data.

### Security warnings

`npm audit` reports 13 issues (12 moderate, 1 high), all in electron-builder's own dependencies.
It runs only on the developer's computer and is not part of the app. The suggested fix is a
downgrade to 25.1.0, so we keep 26.18.0 and look again in Phase 5.

### Pinned versions

| Package                   | Version | License    | Used for                                   |
| ------------------------- | ------- | ---------- | ------------------------------------------ |
| electron                  | 45.8.1  | MIT        | Desktop window                             |
| electron-vite             | 6.0.0   | MIT        | Development server and builds              |
| vite                      | 8.4.4   | MIT        | Used by electron-vite                      |
| @vitejs/plugin-react      | 6.3.1   | MIT        | React support in Vite                      |
| electron-builder          | 26.18.0 | MIT        | Packaging                                  |
| react, react-dom          | 19.3.1  | MIT        | Interface                                  |
| typescript                | 6.0.3   | Apache-2.0 | Type checking                              |
| vitest                    | 5.1.2   | MIT        | Tests                                      |
| eslint                    | 10.17.0 | MIT        | Finding mistakes                           |
| @eslint/js                | 10.0.1  | MIT        | ESLint's basic rules                       |
| typescript-eslint         | 8.76.0  | MIT        | ESLint for TypeScript                      |
| eslint-plugin-react-hooks | 7.1.1   | MIT        | ESLint rules for React                     |
| eslint-config-prettier    | 10.2.0  | MIT        | Stops ESLint and Prettier from disagreeing |
| globals                   | 17.15.0 | MIT        | Names ESLint should know                   |
| prettier                  | 3.10.3  | MIT        | Formatting                                 |
| @types/node               | 24.19.5 | MIT        | Types for Node.js                          |
| @types/react              | 19.3.4  | MIT        | Types for React                            |
| @types/react-dom          | 19.3.0  | MIT        | Types for React                            |

### Decided for Phase 1

- **Tectonic always runs with `--untrusted`.** A document from someone else then cannot start
  programs on the computer. Packages that need to, such as `minted`, will not work.
- **shadcn/ui with Tailwind CSS** for the interface components. Chosen "for now", so it can be
  reconsidered.
- **The GitHub repository is private for now.** Auto-update (Phase 5) needs a public one.

## Phase 1 (2026-12-16)

- **Tectonic stops at the first error.** It can continue with `-Z continue-on-errors`, but one
  missing package then produced 50 false errors in our test. One real error at a time is clearer.
- **Offline is detected from Tectonic's third failed download**, then Reda compiles again with
  `--only-cached`. A single lost connection does not count as offline.
- **Ten more error rules**, approved on 2026-12-16: wrong `\end`, misspelled environment, missing
  `\item`, too many table cells, stray `&`, missing package, missing image or file, extra `}`,
  double superscript, text before `\begin{document}`.
- **Small additions to the approved rules:** "needs the package ..." for commands such as
  `\includegraphics`, `\end` without `\begin`, and texts for four common warnings. Without the
  first one, "Did you mean" would have nothing sensible to say about a correct command.
- **Rules can name a search for the real line**, because LaTeX often notices a mistake later.
- **The main document is found automatically** when an included file is open: `% !TEX root`, then
  `\input` and `\include`, then the only document in the folder.
- **Files that are not UTF-8 are not opened**, because saving them would destroy letters. Line
  endings (Windows or Linux) are kept as they were.
- **The packaged interface is served from `app://reda/`** instead of loose files. It then has
  fewer rights, and the background worker of pdf.js works.
- **The window saves before it closes.** Otherwise the last 3 seconds of typing would be lost.
- **shadcn/ui components are copied in by hand**, only the two that are needed. They use `cn`, a
  small package by the author of shadcn/ui.

### Pinned versions

| Package                        | Version | License    | Used for             |
| ------------------------------ | ------- | ---------- | -------------------- |
| codemirror                     | 6.0.2   | MIT        | Editor               |
| @codemirror/view               | 6.44.3  | MIT        | Editor               |
| @codemirror/state              | 6.7.6   | MIT        | Editor               |
| @codemirror/commands           | 6.11.2  | MIT        | Editor               |
| @codemirror/language           | 6.13.1  | MIT        | Editor               |
| @codemirror/legacy-modes       | 6.5.5   | MIT        | LaTeX colours (stex) |
| @codemirror/lint               | 6.9.8   | MIT        | Error marks          |
| @codemirror/search             | 6.7.3   | MIT        | Find and replace     |
| @lezer/highlight               | 1.2.5   | MIT        | Colours              |
| pdfjs-dist                     | 6.5.438 | Apache-2.0 | PDF view             |
| tailwindcss, @tailwindcss/vite | 4.3.5   | MIT        | Styles               |
| cn                             | 0.5.2   | MIT        | Combines style names |
| class-variance-authority       | 0.7.1   | Apache-2.0 | Button variants      |
| lucide-react                   | 1.93.0  | ISC        | Icons                |
| react-resizable-panels         | 4.27.5  | MIT        | Movable borders      |

## Phase 2

- **Automated app test** (`npm run test:app`), approved on 2026-12-16. It opens the real app with
  temporary folders, so it never touches real documents. It uses playwright-core, which does not
  download a browser.
- **Reda never overwrites a change made by another program.** Before saving it compares the file on
  disk with what it last read or wrote. Without unsaved edits the new version simply appears;
  otherwise the user chooses.
- **chokidar watches the project folder.** Node.js can do this itself, but reports one save as
  several changes and behaves differently on Windows and Linux.
- **The MCP server works with any AI app** (asked for on 2026-12-16). Its tools and texts name no AI
  company. Reda shows settings that other apps can copy; they start the server with Reda's own
  program, so Node.js does not have to be installed.
- **`@modelcontextprotocol/server` instead of `@modelcontextprotocol/sdk`**, which the plan named.
  It replaces the old package, which gets fixes only until about January 2027.
- **The assistant reaches only the folder that is open in Reda.** The app writes that folder and the
  place of Tectonic to `ai-connection.json` in its data folder; the server reads it for every request.
- **Assistants can also create files** (`create_document`, asked for on 2026-12-16). The plan only
  had editing. It accepts LaTeX files inside the project and never replaces an existing file.
- **Assistants compile into `.build/ai`**, because the app often compiles at the same moment.
- **`render_page` uses PDFium as WebAssembly**, so one file runs on every system. MuPDF is AGPL and
  therefore not allowed; other libraries need a separate build for each system.
- **`@anthropic-ai/mcpb` is installed in the project**, not globally as planned: everyone gets the
  same version, and `npm run build` makes the bundle.
- **"Connect to Claude" shows the bundle in its folder** with the steps to install it. See FINDINGS
  for why it does not open the file directly.
- **`AiProvider` is only an interface.** Reda itself has no AI feature.

| Package                      | Version | License                                | Used for                    |
| ---------------------------- | ------- | -------------------------------------- | --------------------------- |
| playwright-core              | 1.66.0  | Apache-2.0                             | App test                    |
| chokidar                     | 6.0.1   | MIT                                    | Watching the project folder |
| @modelcontextprotocol/server | 2.5.0   | Apache-2.0                             | MCP server                  |
| @modelcontextprotocol/client | 2.5.0   | Apache-2.0                             | Testing the server          |
| @anthropic-ai/mcpb           | 2.1.2   | MIT                                    | Making the bundle           |
| @hyzyla/pdfium               | 3.0.1   | MIT; PDFium is BSD-3-Clause/Apache-2.0 | Page images                 |
| zod                          | 4.6.7   | MIT                                    | Checking tool inputs        |
| vite                         | 8.4.4   | MIT                                    | Building the server         |

## Phase 3

- **The visual view never converts the document.** It is the same CodeMirror text with decorations
  that hide code or draw something in its place. Each edit changes only the characters it needs.
- **The editing rules are plain functions in `packages/core/latex`**, without any window: what
  typing, Enter, Backspace and the buttons change. A test makes thousands of random edits and checks
  that the LaTeX stays complete.
- **Own LaTeX scanner.** The existing parsers for CodeMirror, `lezer-latex` and
  `codemirror-lang-latex`, are AGPL and therefore not allowed. Reda's scanner only knows what the
  visual view shows; everything else becomes a box with code.
- **Own SyncTeX reader.** `synctex-js` has had no updates since 2022, and Reda needs only a small
  part of the format.
- **A double-click in the PDF finds the word, not just the line**, because a paragraph often is one
  long line. The words around it tell equal words apart.
- **MathLive 0.111.4.** All four published security advisories are fixed in it; the newest two needed
  0.111.1. As a second protection, formulas with commands for HTML, links or styles are never given
  to MathLive. They are shown as code.
- **MathLive's result is merged into the original formula**, because it writes a formula in its own
  style. Its private commands, such as `\differentialD`, are replaced by standard LaTeX.
- **An equation that MathLive does not understand completely stays a box with code**, so that it
  cannot lose anything.
- **New files open in the code view first.** The choice then stays until Reda is closed.

| Package  | Version | License | Used for                      |
| -------- | ------- | ------- | ----------------------------- |
| mathlive | 0.111.4 | MIT     | Drawing and editing equations |

## Phase 4

- **A pasted image becomes a file in `figures`, next to the main document**, because LaTeX looks up
  paths from there, also for files that are included from other folders.
- **File names get only small letters, digits and hyphens.** Spaces and accents cause trouble in LaTeX
  or on another computer. Screenshots have no name of their own and become `figure-1`, `figure-2`.
- **An existing image is never replaced.** The label comes from the name, so a name is also not used
  twice with different endings.
- **The figure goes after the paragraph, list or table with the cursor**, never inside it.
- **`\usepackage{graphicx}` is added when it is missing**, but only if the open file has the
  `\documentclass`. For an included file, the error panel explains what to add.
- **Text wins when the clipboard has both text and an image.** Word and Excel add a picture of the text
  that was copied.
- **PNG, JPG and PDF only**, recognised by their contents. Tectonic cannot read the other types.
- **Dropping an image file works the same way.** It uses the same code, and the backlog asks for it.
- **Copied cells are read from the plain text on the clipboard**, one line per row with tabs between
  the cells. Every spreadsheet writes it the same way, unlike the HTML version. The HTML only tells
  Reda that a table was copied, so other text with tabs is pasted as before.
- **Tables use `booktabs`**, as planned: horizontal lines only. The caption goes above the table.
- **The first row is the heading, unless it only has numbers.** A wrong guess is one line to delete.
- **Inside other code, such as a table or a listing, cells are pasted as text**, because a table cannot
  be inserted there.
- **Colours, bold text and merged cells are not copied.** The plain text does not contain them.
- **A pasted DOI stays in the text until its source is found.** Without internet, nothing is lost, and
  the user can keep typing in the meantime.
- **Reda writes the BibTeX itself, from the facts that doi.org has** (CSL JSON). The BibTeX that
  doi.org offers depends on the publisher and often has characters that stop the bibliography.
- **Titles are in double braces**, because many styles would remove their capitals, also from names.
- **Keys are the first author and the year**, such as `watson1953`. A source that is in the list
  already is not added twice; its DOI is compared.
- **Only the end of the `.bib` file is written**, so entries of the user cannot get lost.
- **For an included file, a biblatex document or a list written by hand, Reda explains what to add**
  instead of changing a file that is not on screen.
- **Recent folders are listed by an id.** The interface never sends a path, so it cannot ask for a
  folder that the user has not chosen before.
- **The sample is copied to the documents folder**, because a document needs a normal folder that the
  user can write in. An existing copy is never replaced.
- **The theme uses Electron's `nativeTheme`.** The page already follows the computer's light or dark
  setting, and this changes the system's own dialogs along with it.
- **New equations are centered by default** (Ctrl+Shift+M), as the user asked. Ctrl+Shift+E inserts one
  inside a sentence. Centered equations use `equation`, so they are numbered and can be referred to.
- **The visual view centers only what the PDF centers.** Before, a formula in the text looked centered
  when it was alone on its line, but LaTeX printed it at the left.
- **Icons are drawn as SVG in the repository.** `npm run make-icons` turns them into PNG and ICO files
  with Electron, so no extra image library is needed.

## Phase 5

- **NSIS installer for the current user, with one click.** It needs no administrator rights, so
  updates need none either.
- **Ubuntu gets only a `.deb`, not the AppImage from the plan.** Ubuntu 24 blocks Electron's sandbox
  for an AppImage, and the launcher then starts the app with `--no-sandbox`, which design rule 5
  forbids. The `.deb` installs an AppArmor profile that allows the sandbox. An AppImage also has
  another path at every start, which would break the settings of AI apps.
- **Updates download in the background and install when Reda closes**, never while someone is
  writing. The window saves first, as with normal closing. Ubuntu asks for a password, so there it
  only happens after a click.
- **`electron-updater` 6.8.11**, because it uses the same `builder-util-runtime` as electron-builder
  26.18.0.
- **One running copy.** A double-click on a second document opens it in the same window. The
  development version is not limited, so it can run next to the installed one.
- **Electron's fuses switch off what Reda does not use**, such as attaching a debugger, and let Reda
  start only with its original code. Running as Node.js stays on, because AI apps need it.
- **License texts are collected by the build**, so the installer always has them for every library.
- **A version tag builds a draft release on GitHub.** Publishing it is always done by a person.
- **GitHub Actions are pinned to a commit**, because a tag can be moved to other code.
- **No code signing yet.** It costs money and only matters when other people install Reda.

| Package          | Version | License | Used for                            |
| ---------------- | ------- | ------- | ----------------------------------- |
| electron-updater | 6.8.11  | MIT     | Finding and installing new versions |

## Look (2026-12-23)

The user likes the gentle look of the Omarchy operating system, and chose Rosé Pine from mockups of
three of its themes.

- **Rosé Pine colours: "Main" in dark mode and "Dawn" in light mode.** Omarchy itself only has the light
  one. The accent is the purple of the palette, where Omarchy uses teal.
- **All text has a contrast of at least 4.5 to 1.** For that, some text colours are a little darker or
  lighter than in the palette. Change a colour only after checking this again.
- **JetBrains Mono for the interface and the code**, as in Omarchy. It ships with Reda, so it looks the
  same on every computer and works offline. Its joined characters are off, because `--` and `---` must
  stay readable in LaTeX.
- **The text of the visual view keeps its serif font**, so it still looks like a document.
- **Square corners, and every panel is a tile with its own border.** The tile that the user works in has
  the accent colour. New elements should use `var(--radius)` or Tailwind's `rounded-md`, both 0.
- **The page of the PDF stays white in dark mode**, because it shows what will be printed.
- **The icon has the same colours:** three balanced stones. The `.tex` icon uses darker ones, so that they
  stand out on white paper.

| Package                             | Version | License | Used for                           |
| ----------------------------------- | ------- | ------- | ---------------------------------- |
| @fontsource-variable/jetbrains-mono | 5.3.1   | OFL-1.1 | Font of the interface and the code |

## Figure cards (2026-12-23)

In the visual view a figure shows its real picture, its caption and controls, as the user asked.

- **The caption stays text of the editor.** Only the code around it is hidden, so bold text, formulas,
  undo and saving work as everywhere else, and the file remains the only copy.
- **Only simple figures become a picture:** one image, at most one caption, `\centering` and labels.
  Everything else stays a box with code, also options such as `trim`, `angle` and `page`, a comment in
  the figure, and `width` together with `height`, which stretches the image. The card must never show
  something that looks different in the PDF.
- **Each control changes only its own characters.** A width keeps `\textwidth` or `\columnwidth` and
  changes the number. Choosing a percentage removes `height` and `scale`, which would contradict it.
- **An image that is higher than wide gets a height limit:** `height=0.8\textheight, keepaspectratio`
  after the width. LaTeX does not shrink a figure that is too tall, and 80 % of the text width can be
  more than a page for such an image. LaTeX calculates the limit itself, so it fits every page size.
  Reda adds it when an image is inserted or replaced and when a width is chosen, and never changes
  other figures by itself. Wide images stay without it, so their code stays short.
- **"Exactly here" writes `[H]` and adds `\usepackage{float}`** if it is missing. In an included file
  Reda cannot add it, so a new error explanation says what to add to the main document.
- **One key never deletes a figure.** Backspace at the start of the caption selects the picture, and
  typing over the whole caption line replaces only the caption.
- **A figure always keeps its own lines.** Text beside it would join its paragraph in the PDF, so edits
  that would bring it there keep an empty line.
- **Enter in a caption goes to the next paragraph**, because LaTeX allows no empty line in a caption.
  Pasted line breaks become spaces for the same reason.
- **Images are read by a request of their own (`readImage`)**, only inside the project folder, and only
  PNG, JPG and PDF by their contents. A path outside is refused before the disk is touched: only
  looking for a file on another computer can already send data there.
- **Pictures are drawn on a canvas**, so the page's security policy did not have to be loosened.
- **Only pictures near the visible part are loaded**, as copies of at most 1400 by 2000 dots. The last ten
  that are out of view stay in memory, and the size of every picture, so that text does not jump.
- **Replacing copies the new image to `figures`.** The old file stays, so undo always works.
- **The size of an image without a relative width is an estimate.** It is compared with the text width
  of a normal article (345 pt) and one dot per 1/72 inch, because only LaTeX knows the real values.

## New documents, saving and printing (2026-12-23)

- **A new document gets a folder of its own**, named after its title, because a document soon has images
  and sources beside it. An existing folder is never overwritten.
- **Templates are ordinary `.tex` files** in `packages/app/templates`. Their pictures are made with the
  real compiler by `npm run make-template-previews`, so they cannot show something else than the PDF.
- **The blank template has a line that prints an empty page.** LaTeX makes no PDF at all without text, and the
  compiler reports that as an error, so a new document would start with one. The line does nothing as soon as
  there is text.
- **Own templates are copies** in Reda's data folder. Removing one moves it to the recycle bin.
- **The interface sends only the template, the title and the author.** The place is chosen in the
  system's dialog, so the interface cannot write to any other folder.
- **"Save PDF" remembers one place per document**, so that handing in a corrected version is one click.
  It compiles first if there are newer changes, and warns if the PDF is older than the text.
- **Printing draws every page at 300 dpi** and opens the system's own print window. The preview already
  draws the pages itself, so this needs no second PDF viewer.

## Document settings (2026-12-23)

- **A panel and not a window**, so that the PDF beside it shows the effect of every choice.
- **Each choice changes only the code of its own setting**, and compiles at once. It is one step for undo.
- **A setting that the panel cannot show completely is marked as custom**, for example a title with
  formatting or four different margins. A title like that can only be changed as code.
- **A new title also adds `\maketitle`** if the document has none, because it would not be visible.
- **"No page numbers" writes `\pagenumbering{gobble}`.** With `\pagestyle{empty}`, the page with the title
  would keep its number.
- **The citation styles are those of BibTeX.** All five were tested with Tectonic. biblatex has its own
  ones and stays custom.

## Table cards (2026-12-23)

- **Only tables that a plain grid shows correctly become cards.** Joined cells, lines over some columns,
  comments and unknown columns stay a box with code, so no edit can lose anything.
- **The open cell is a normal input field**, because selecting, correcting and accents work there without
  extra code. What is typed goes into the document at once, so the PDF follows.
- **A cell is only written if the table is still intact.** Half a command such as `\textbf{` would swallow
  the rest of the table, so it waits until the bracket is closed.
- **Lines belong to a place, not to a row.** Moving a row leaves the line below the heading where it is.
- **Several pages use `longtable`**, with the heading repeated on each page. The code then has the heading
  twice, and Reda changes both.

## Version history (2026-12-23)

The user asked for revision control with Git inside Reda, without GitHub. A backup to GitHub can follow.

- **Git, through `isomorphic-git`.** Nothing has to be installed, and other Git programs can read the
  history. Design rule 1 still holds: the `.tex` files are the document, and deleting the history changes
  nothing in them.
- **A separate repository in `.reda/history`.** The project's own `.git` is never touched. A `.gitignore`
  inside `.reda` keeps the history out of it, without changing a file of the user.
- **Commits are written without Git's staging area.** The files are the only state, so nothing can get out
  of step.
- **Commits are signed "Reda"**, without the name or email address of the user, because the hidden folder
  can be shared together with the project by accident.
- **Automatic versions: at the start, ten minutes after the first change, and at the end.** The countdown
  does not start again with every change, or someone who never pauses would get no version.
- **Every restore saves the state before it.** So no confirmation is needed. After one file or passage came
  back, that state is saved too.
- **Restoring never deletes files.** A file that is newer than the version stays.
- **Words are compared by Reda, not by Git**, because a paragraph often is one long line. LaTeX commands
  count as one word. Replaced words with only spaces between them are shown as one replacement.
- **The history page covers the panels.** Nothing can be typed there, so a version is always compared with
  what is on disk, and the last edits are saved before the page opens.
- **A restored text reaches the editor like the change of another program**, so Ctrl+Z works after it.
- **One program at a time writes to the history**, with a lock file, because the MCP server is a separate
  program. Files are written completely or not at all.
- **A history from someone else is not trusted.** Names in it are checked like all other paths, so that
  restoring cannot write outside the project.
- **The MCP server saves a version before the first edit of an assistant**, and again after a pause of ten
  minutes. If that fails, the edit still happens.

| Package        | Version | License      | Used for                           |
| -------------- | ------- | ------------ | ---------------------------------- |
| isomorphic-git | 1.45.16 | MIT          | Saving and reading versions        |
| diff           | 9.0.0   | BSD-3-Clause | Comparing lists of lines and words |

### Version tree and branches (2026-12-23)

The user asked to see the history like a Git tree, with every revision and branch.

- **Going back to an older version starts a branch there.** Before, the old text was added on top of the
  newest version. A branch shows what really happened, and nothing newer is moved or replaced. Restoring
  one file or passage still adds a version on the current branch.
- **Git's own HEAD says which branch is current**, because the app and the MCP server both add versions and
  must agree. Existing histories need no change: they are on "main".
- **Names of branches are in `reda-branches.json` inside the history**, because Git does not allow spaces and
  many other characters. If that file is lost, the names of the Git branches are shown.
- **A numbered branch disappears when it is left without a version of its own.** Looking at five old versions
  would otherwise leave five branches. All its versions are on another branch too.
- **Branches cannot be deleted in Reda.** The user has not asked for it.
- **The newest version of every branch is always listed**, also when it is older than the first 200, so that
  every branch can be reached.
- **The tree is drawn by Reda** (`layoutTree.ts` and an SVG), without a library. "Main" is always in the first
  lane, so the tree keeps its shape when the user goes to another branch. Labels and points show the same as
  the colors.

### Merging (2026-12-23)

The user asked to merge branches "just like git".

- **A merge is a normal Git merge commit with two parents**, also when Git could simply move the branch
  forward. So the tree always shows where branches came together.
- **Never conflict markers in the document.** LaTeX would print them or stop. Reda asks before it writes
  anything, so a merge either happens completely or not at all.
- **Lines first, then sentences.** A paragraph often is one long line. By lines alone, two changes in different
  sentences of a paragraph would be a conflict. Changes that touch each other are always a question.
- **Written with the library `diff`, which Reda has already** (`mergeTexts.ts`). The merge of
  `isomorphic-git` works by lines only and puts its markers into the files.
- **Without questions the merge happens at once**, because the state before it is saved.
- **Deleted files stay**, as everywhere in the history. A file that was deleted here but changed on the other
  branch comes back.
- **An old copy of a file does not count as a change.** Files that are new on one branch stay in the folder
  after going to another one, and are saved there too. Reda looks for a state that both branches have had,
  or it would ask about text that the user never changed there.
- **Two images that both changed** can only be chosen as a whole.

## Inserting, numbers, outline and word count (2026-12-23)

- **Reda counts, and LaTeX decides.** The `.aux` file has the numbers of all labels, but none for parts
  without one, and it is as old as the last PDF. Reda counts sections, figures, tables and equations by
  itself, so numbers follow every keystroke. If one of its numbers differs from LaTeX, or the document
  changes the counting, it only shows the numbers of LaTeX for that kind.
- **After a failed compile the last good numbers stay.** LaTeX has written none for the new text.
- **Unknown document classes get no counted numbers**, only those of labels.
- **A reference includes its word**, joined with `~`, unless the word is there already. LaTeX itself only
  prints the number, which people forget.
- **Labels are made when they are needed**, from the caption. Only in the open file, because Reda does not
  change files that are not on screen.
- **A click on a reference goes to its target**, as in the PDF. Changing it is in the box that appears
  under the mouse.
- **Numbers cannot be selected or edited**, because they are not part of the text.
- **The word count leaves out equations, cells, citations and code.** Rules differ between universities,
  so the tooltip says what counts.
- **There is no limit for the words or pages.** It was built and then removed again on 2026-12-23; the
  count is enough.
- **`@codemirror/autocomplete`** (6.20.4, MIT) was already part of the editor. It draws the lists.

## Check before handing in (2026-12-23)

- **A finding is a `Diagnostic`**, so the problem panel shows it like a problem of the compiler.
- **Ignored findings are remembered by their text, not their line**, so they stay ignored when lines are
  added above. They are in Reda's settings, for each main document. Errors cannot be ignored.
- **The sharpness comes from the PDF**, because only there the printed size is certain. The PDF has no file
  names, so images are matched by their number of dots. Below 150 dots per inch is reported.
- **"that that" and "had had" are not reported**, because they are often correct.
- **Commands before `\begin{document}` are not searched for notes.** They define commands and print nothing.

## Report values (2026-12-23)

- **Values are ordinary commands in `values.tex`.** The document compiles without Reda, and a script can
  write the file. The package `siunitx` prints the unit. The file loads it itself, so the main document
  only needs `\input{values}`.
- **The text uses `\maxDeflection{}`, with the braces.** Without them LaTeX removes the space after it.
- **A name needs two words.** LaTeX has many commands with one word, such as `\angle`, and a value with that
  name would stop the compile. Digits become words, because commands can only have letters.
- **The name as typed is a comment behind the value**, if the command alone does not say it.
- **The user decides about every other place with the same number.** Two equal numbers can mean different
  things. Numbers in tables and equations are not offered.
- **A number inside a command is never offered**, such as the width of an image.
- **An existing `values.tex` with other contents is not touched.** Reda asks to rename it.
- **Reda does not calculate with values.**

## Review of AI edits (2026-12-23)

- **The MCP server records its edits, and the app shows them.** Only edits through Reda's own connection are
  marked. Those of other programs are in the version history.
- **The list is in `.reda/ai-changes.json`**, next to the version history, so it survives a restart.
- **A change is found by its text and the text around it**, not only by its position, because other programs
  can edit the file in between. A change that is not there anymore counts as decided.
- **Edits at the same place become one change**, so that Undo brings back the text of the user, not an
  earlier attempt of the assistant.
- **CodeMirror's merge extension is not used.** It compares the file with one old version, so it would also
  mark what the user typed, and it cannot draw in the visual view.
- **Both programs use a lock for the folder `.reda`**, the same one as for the history (`withLock`).

## Tables and plots from data (2026-12-23)

- **Plots use pgfplots and read the data file**, instead of an image that Reda makes. The document stays normal
  LaTeX, and the plot has the fonts of the text.
- **Columns are chosen by number, and the names are skipped.** Names can contain characters that LaTeX cannot
  read, and pgfplots does not know quotes. A file with quotes around its numbers can only be a table.
- **More than 5,000 rows are thinned out** to about 2,000 points. Measured with the bundled compiler: 1,000 rows
  take 1.0 s, 10,000 rows 2.4 s, and 50,000 rows with thinning 3.2 s.
- **A table has a comment with the name of its file and a fingerprint of its content.** So Reda also notices a
  change that was made while it was closed, and asks only once.
- **The heading of a linked table is never updated**, because people often write better names there.

## Several versions of a document (2026-12-23)

- **The versions are normal LaTeX in the main document**: two commands and one line with the current version.
  So the document also compiles without Reda, and a history of the project includes the choice.
- **There are two forms**, `\onlyin{Short}{...}` in a sentence and `\ifversion{Short} ... \fi` around lines.
  With only the first, code listings would not work, and errors in a long passage would all point to its end.
- **The commands use the LaTeX kernel and no package**, and they also work in headings and PDF bookmarks.
- **Passages cannot be nested, and a selection grows to whole commands and lists**, so that the braces always
  match.
- **Reda blanks the text of other versions with spaces** before it counts words and numbers. All positions stay
  the same, so nothing else had to change.
- **To save every version, Reda gives the changed text to the compiler directly** (standard input). No extra file
  appears in the project, and the document is not changed.

## The command box (2026-12-23)

- **The shortcut is Ctrl+K.** Neither Reda nor its editor used it on Windows and Linux, and many programs open such
  a box with it.
- **It explains and acts.** Every entry says how to do it by hand and shows the code, so that the user learns it.
  What Reda cannot do, such as centering text, is there too, but only explained.
- **An action that is not possible now stays in the list**, with the reason, instead of disappearing.
- **The search needs no AI.** Every entry has a list of everyday words. Words such as "how do I add" do not have to
  fit. Typos and words that do not fit are only allowed when nothing else is found.
- **Commands from the Insert menu are defined once**, in `insertCommands.ts`, for the menu, the "/" list and this box.

## A compile that never ends (2026-12-25)

- **Saving no longer waits for a compile.** The scheduler saves after every pause and on Ctrl+S, and only
  remembers the compile. There is still never more than one.
- **An error is not shown if the open file was saved while LaTeX ran.** LaTeX reads the files bit by bit, so it can
  have read half of the old and half of the new text. The compile of the new text follows anyway and shows the
  errors that are real.
- **The limit is two minutes after the last download**, not in total. The first use of a package can take minutes on
  a slow connection. An endless compile downloads nothing new, so it cannot restart the clock forever. The price: one
  single file that takes longer than the limit to download is stopped too.
- **The limit is in `compileDocument`**, which every compile goes through: the app, "Save every version" (the limit is
  for each version) and the MCP server. The app writes the limit of the settings to `ai-connection.json` for the server.
- **"Still compiling" appears after 20 seconds**, or after a sixth of the limit if that is shorter. Such a short limit
  can only be written in the settings file, as the tests do.
- **A newer text may stop a running compile, but only after some patience**: when it counts as slow (20 seconds) or
  after twice the time of the last good compile, whichever is longer. Otherwise a correction would wait for the time
  limit. The patience doubles after each compile that was stopped this way. So a long document gets its PDF, also
  when Reda does not know yet how long it takes and the user goes on typing.
- **Without a newer text, only the limit or the user stops a compile.** Ctrl+S does not remember another compile when
  the running one already has the newest text.
- **The same text is not started again by itself after a stop**, for example when a click on the problem opens an
  included file. Ctrl+S and Compile do start it, and so does opening the project again.
- **Reda names the file that LaTeX was reading only when it is certain.** LaTeX prints parentheses around files, but a
  document can print its own. When they do not fit, the message has no file.
- **The compiler is ended with SIGKILL.** It has nothing to tidy up, and a busy program cannot ignore it. On Windows,
  Node.js ends a program at once with every signal.

## Biber and fixes with several changes (2026-12-25)

- **Reda explains that Biber is missing and offers BibTeX.** Tectonic starts Biber as a separate program and does not
  include it. Its own message is only "No such file or directory (os error 2)". Reda blames Biber only when starting
  it was the last thing that Tectonic did, because the same message can be about any file.
- **The button changes one option of `biblatex`** and nothing else. If one line loads several packages, the option goes
  into a `\PassOptionsToPackage` line above it, because the other packages would refuse it.
- **The button also appears for styles that need Biber**, such as `apa`. Reda has no list of these styles; `biblatex`
  itself reports it at the next compile, and then the text says that the change does not help.
- **Two routine messages are hidden:** the note that `biblatex` uses BibTeX, and the request to run BibTeX, which Reda
  has already done. Both also appear when the list of references is right. The request of `imakeidx` to run LaTeX again
  is hidden too.
- **A fix can change several places of one file** (`more` in `QuickFix`). It is all or nothing, and one step for
  Ctrl+Z. A fix never changes two files, because Ctrl+Z only works in the open one.
- **A fix names the text to replace, not its position**, so it still works after typing. `locateFix` takes the nearest
  place and changes only the characters that differ.
- **Rules can search the whole document** (`place` in `rules.ts`), for problems that LaTeX reports in a file of a
  package.

## Lists that stay empty (2026-12-25)

- **Reda warns when a glossary, a list of symbols or an index is not in the PDF.** LaTeX itself says nothing: it only
  writes "No file main.gls" in its log.
- **The log decides, not only the text.** It names the packages that are really loaded and the sorted files that LaTeX
  did not find. So comments do not count, and a sorted file from another program needs no warning.
- **One sorted file is enough for all glossaries**, because `makeglossaries` makes none for a glossary without entries.
- **The button lets LaTeX sort the glossary** (`\makenoidxglossaries`). It keeps all options except `automake`, which
  is an error with that command. LaTeX sorts slowly, but that only matters for hundreds of entries.
- **There is no button if a simple replacement is not enough:** the commands are in several files or inside the
  definition of another command, or the package uses the option `record`. The text then says what to change.
- **For symbols and indexes Reda only explains the limit.** The text for symbols names Reda's own symbol list, which takes
  over the entries. Reda does not delete the old commands; see "Symbol list".

## Documents for pdfLaTeX or a newer LaTeX (2026-12-25)

- **The button removes exactly one statement**, with its line only if nothing else is on it. Tectonic stops at the first
  error, so a document with four such lines needs four clicks. Reda never removes something that was not reported.
- **There is no button if the value is not a plain number or text in braces**, or if the document only reads the
  setting, as in `\ifnum\pdfminorversion=5`.
- **Only commands of pdfTeX itself count.** Packages also define names that start with `\pdf`, such as `\pdfbookmark`.
- **The option `pdftex` is explained too.** It was not in the plan, but it is common in the same old documents.
- **"Use the default font" removes the line** of `\setmainfont`, `\setsansfont`, `\setmonofont` or `\setmathfont`. For
  `\newfontfamily` there is no button, because the command it creates would be missing.
- **`minted` is only explained.** Its code would have to be rewritten for `listings`, and the result looks different.
- **The package `url` goes into the main document**, directly after `\documentclass`, where it is always allowed.

## Characters that LaTeX leaves out (2026-12-25)

- **Reda replaces only what gets lost.** The characters that LaTeX's own font prints were measured (see FINDINGS), so
  ±, ×, °, → and accented letters stay as they are in a sentence. In a formula, almost none of them print.
- **One function finds out how LaTeX reads every place** (`findSpecialCharacters`): text, formula, name, listing or
  comment. Typing, pasting, table cells, the equation editor and the problem list all use it, so they cannot disagree.
- **Only new text is changed**, never what was in the file already. That is what the button in the problem list is for.
- **Signs that follow each other become one formula**, so that LaTeX sets the right space between them, and the digits
  of ¹² become one exponent. A letter after a command gets a space before it, as in `\sigma x`.
- **The settings of the document decide.** `unicode-math` only gives formulas a full font, so ≤ in a sentence is still
  replaced. With `\setmainfont` Reda trusts the choice of the user and leaves the text alone.
- **Old fonts, as in `\usepackage[T1]{fontenc}`, print × as Œ, without any warning.** Reda replaces these characters
  too, and lists the ones that are there already.
- **ℝ and a few others need `amssymb`.** Reda adds it in the visual view, if the settings are in the open file.
  Otherwise the character stays and the problem list explains what to add.
- **A command in opened code gets a space after it**, because nobody can see that the next letter would become part of
  its name. A space that the user types then does not add a second one.
- **The problem list has one line for each line of the document with a missing character**, at most ten for each
  character. The log has no line numbers and often names the wrong file, so Reda looks in all files of the document.
- **Characters that nobody can see**, such as a zero-width space, are not reported.
- **Names of units in `siunitx` commands and definitions of commands are never changed**, because a formula is not
  always allowed there.

## Paper of a new document (2026-12-25)

- **The country of the computer decides about the first choice**, not the language: many people outside the US use
  English. Only if the system names no country does Reda look at the region in its language setting.
- **The list of countries with US Letter is the one of Unicode (CLDR)**, with the smaller US territories added.
- **Reda sets the paper with the same function as the settings panel**, so the panel shows it and it is in the code
  only once. geometry takes it from the class.
- **The templates stay A4 in the repository**, and so do their pictures, because the difference is hardly visible there.
- **Own templates keep their paper.** The choice is switched off for them and says "As in the template".
- All four templates were compiled with both papers, also with other margins: the pages are 612 by 792 pt and 595 by
  842 pt.

## Files and chapters (2026-12-25)

- **One function knows how LaTeX names a file** (`findFileLinks`). New chapters, renaming and deleting all use it. It
  does not know `\import`, and it leaves lines alone that are commented out.
- **A chapter is a file in `chapters`**, because one place is easy to find. Reda uses `\include` only if the document
  already does. Letters and `standalone` documents get no chapters.
- **Renaming changes only the name, not the folder or the ending.** Moving a file would also break the paths inside it.
- **Names with characters that LaTeX or Windows cannot handle are refused**, on every system, because projects move
  between computers. Spaces are refused only for `.bib` files (see FINDINGS). Names that differ only in capitals count
  as the same, except when a file gets new capitals itself.
- **The user sees the lines before they change, and Reda compares them again before it acts.** If they are different by
  then, nothing happens and the window shows the new ones.
- **Several files change together or not at all.** If one cannot be written, the others get their old text back.
- **Renaming, deleting and replacing need a saved version first.** A folder that is too large for the history therefore
  cannot do them in Reda. Without a version there would be no way back.
- **The history remembers a rename**, so comparing shows the changed words and not a deleted and a new file. Merging
  branches does not follow renames yet.
- **Ctrl+Z does not take a rename back**, because it only knows the text of the open file.
- **A copy never becomes the main document by itself.** `main-copy.tex` would otherwise compete with `main.tex`.
- **`values.tex` cannot be renamed while it has values**, because Reda finds them by that name.
- **Find in all files searches plain text**, not patterns, and only `.tex`, `.bib`, `.sty` and `.cls`. It uses the
  unsaved text of the open file. It lists at most 1000 places. Links to other folders are not searched.
- **Files that are not UTF-8 are named but never changed**, because writing them could damage their letters.

## Search, selection and links in the PDF (2026-12-25)

- **pdf.js puts the text on the page, invisible above the picture** (`TextLayer`). Its viewer is not used: it is much
  larger and brings its own look, and Reda's preview already swaps in a new version without flashing.
- **Reda finds the letter under the mouse itself.** With the browser's own selection, nothing was selected when the
  drag started beside a line, and a drag to the empty space after a line ended in the wrong place.
- **Search results are marked with the browser's `CSS.highlights`**, so the elements of the text stay as they are and
  a selection survives a search.
- **The search reads the pages without drawing them**, one after another from the page in view. It gives the window a
  turn every 12 ms. The text of all pages stays in memory only while the search is open.
- **A hyphen at the end of a line can be left out in a search or typed**, because nobody can tell whether LaTeX added it.
- **An accent that is typed must be there**, and a letter without one finds both. Quotes and dashes from the keyboard
  find the typographic ones.
- **Words that continue on the next page are not found**, because a page number or a footnote stands between the parts.
- **Copied text keeps the lines of the PDF, and the hyphens at their ends.** Joining lines would destroy tables, lists
  and code, and Reda cannot tell them from paragraphs.
- **Pages far from the view lose their text too**, except pages with a selection, which would shrink. Their picture,
  which needs most of the memory, is always removed.
- **A new version continues an open search without scrolling.** The nearest result becomes the current one.
- **Only links that hyperref made work.** The PDF of other documents contains no link at all. Guessing them, for example
  that "[3]" is a citation, would sometimes go to the wrong place, and adding the package would change the document.
  The command box (Ctrl+K) shows the line to add.
- **The four templates load hyperref**, so that links work in every new document. The option `hidelinks` leaves the page
  as it was. Reda adds other packages directly after `\documentclass`, so hyperref stays the last one.
- **A link never changes the size of the pages**, even if it asks for that.
- **If the place is in view already, Reda only marks it**, for example a footnote on the same page.
- **The first click follows a link.** Waiting for a possible double-click would make every link slow, so a double-click
  on a link does not go to the source.
- **Web links need a yes, and the address is checked twice**, in the interface and again in the main process. Only
  http, https and mailto are allowed. The address is shown as it will be opened, so a letter that only looks like
  another one is visible (`xn--`). A mail address that names an attachment is refused, because some mail programs would
  attach that file.
- **Scripts, forms and other actions in a PDF do nothing.** Reda only reads links to a place and to an address.

## Pasting formatted text (2026-12-25)

- **Only the visual view converts.** The code view is for people who want to see exactly what goes into the file. A table
  alone still becomes a table in both views, as before.
- **The interface only copies the page into a tree of names, attributes and texts; `@reda/core` does the rest.** The HTML
  is parsed by DOMParser, in a document that is not shown: nothing in it runs or loads. The rules can be tested without
  a browser, and the app tests compare the result with the real parser of Chromium.
- **There are two steps with a simple list of blocks between them.** `readPasted.ts` knows the programs, and
  `writePasted.ts` knows LaTeX. Another program needs a change in only one of them.
- **All text is escaped.** Only the LaTeX source of a formula on a website (KaTeX, MathJax, Wikipedia) is taken over, and only if
  every command in it is on a list of commands that draw signs. A list of forbidden commands would never be complete.
- **Links are kept only for `http`, `https` and `mailto`.** Everything else in an address that could end the command
  is written as `%7D` and so on.
- **Equations of Word are marked with visible text**, "(TODO: equation E=mc2)", and not with a LaTeX comment: "Check
  document" already looks for TODO in the text, and a comment would not be seen in the PDF.
- **Heading 1 is always the highest heading of the class**, also if the cursor is in a subsection. Long texts are
  often pasted in several parts, and a part must not become deeper because of the part before it. The heading above the
  cursor only limits this: a copied "Heading 3" below a section becomes a subsection, so that no number is "2.0.1".
- **Formatting is lost where LaTeX does not allow it:** a heading or a caption is one line, and `\textbf` cannot hold a
  paragraph. At the edge of a bold word, the text goes beside it.
- **A table between paragraphs is centered and has no caption**, so it stays in its place. It becomes a numbered table if
  Word has a caption beside it. Long texts in cells get columns with a fixed width, and more than 30 rows go on over
  several pages. Joined cells are filled with empty ones, so that Reda can still show the table as a table.
- **The numbers of a list go on after a paragraph** only if the first part was pasted too. Otherwise a copied item 5
  would start with 5, which is rarely wanted.
- **`hyperref` goes below the other packages**, but above `cleveref` and others that must come after it. It gets the option
  `hidelinks`, because red boxes would appear around all links of the document.
- **Without its settings in the open file, a document gets no package.** Links then show their address as text, tables
  use `\hline`, and formulas that need a package are marked. So the result always compiles.
- **Text counts as formatted only if the plain text would lose something.** Text that is only code, as from VS Code, is
  pasted as before, also with colors and bold letters. Two paragraphs of Word are formatted, because Word separates
  them with one line break, which means nothing in LaTeX.
- **The message stays until it is closed.** The next compile, a few seconds later, would remove a normal one.
- **Raised and lowered text** (`\textsuperscript`, `\textsubscript`) is now shown as such in the visual view. Numbers are
  written as formulas, like the characters ² and ₂.
- **Crossed-out text keeps its words**, with a message, because LaTeX needs another package for the line. Text that
  Word has marked as deleted is left out and counted.

## Second copy in another place (2026-12-26)

The version history is on the same disk as the document. A second copy works without an account; a backup to GitHub
can still follow. The code is in `packages/core/backup`, and `copyFolder.ts` starts with a picture of the folders.

- **The copy is a normal folder with normal files**, and the history in it is a normal Git repository. So it can be used
  without Reda.
- **One place for all projects, one folder for each**, such as `Bachelor thesis (3f0a91c2d4e5)`. The number is a hash of
  three things: a random id in the project (`.reda/project-id`), a random id of this computer, and the full path. Each
  alone would mix projects: a duplicate made in the file manager has the same id, a new project can be in the
  folder of a deleted one, and a cloud program can keep one project on two computers. The price is that a moved
  project starts a new copy. A second copy too many is better than two projects in one.
- **The place has an id too** (`reda-copies.json`). On Windows, another USB drive can have the same letter, and on Linux an
  empty folder stays when a drive is removed. Reda then waits and does not write there.
- **The order of writing makes a removed drive harmless**: contents of the history, files, names of the newest versions,
  and at the end the note that the copy is complete. Each file is written under another name, flushed to the disk
  and renamed. A test interrupts a copy at every single rename and lets `git fsck --strict` check the result.
- **Nothing in the copy is deleted.** Before a file is replaced, Reda looks whether the history in the copy has its
  contents. If not, the file moves to `older files`. This one rule also covers unknown types, files over 50 MB, and
  files that someone has changed in the copy. Only what LaTeX makes from a `.tex` file with the same name, such as
  its PDF, is replaced without that.
- **`.git` is not copied**, because a repository that another program changes at the same moment could be copied half. Its
  owner has another way to keep it.
- **Links are never followed**, in both directions, and are listed as left out. A link could lead to a whole disk, or
  write outside the copy.
- **What changed is found by size and time**, compared with a list in the copy. If only the time is different, the
  contents decide, because the file system FAT stores times only roughly.
- **Versions that only the copy knows get a branch** (`kept-1a2b3c4`), for example after the user has put an old folder in
  the place of the project. Moving the branch without that would hide newer versions.
- **A copy from someone else is not trusted.** From its history, only contents whose hash is right, and names that are
  safe, are taken over. Its settings file and hooks are not, because Git can start programs from them. The names of
  files come from the folder itself and not from a list that could contain `../`.
- **A restored project always gets a new folder**, so nothing needs a warning, and it is a project of its own from then on.
- **One file at a time.** Node.js has four threads for files, and a network drive that is gone can block one for half a
  minute. Saving a document must never wait for that.
- **Reda looks for a missing drive every minute**, and only at one small file.
- **The status bar is quiet for a day**, because a USB drive is often not connected. Problems are in the settings at once.
- **The choices are in `second-copies.json`** beside the settings, because `@reda/core` reads and writes it. It also
  has the time of each last copy, for when the drive is away.
- **"The same disk" compares the drives of the operating system.** Two partitions of one disk look like two disks. For a
  cloud folder the same disk is fine, so this is only a remark.

## Images side by side (2026-12-26)

- **One figure with parts, using `subfigure` of the package subcaption.** It is the maintained package for
  this, gives every part its letter, caption and label, and is plain LaTeX that works without Reda. The packages
  `subfig` and `subfigure` cannot be loaded together with it, so Reda says that instead of breaking
  the document.
- **Widths are written as `0.48\linewidth`, not `\textwidth`.** With one column both are the same. With two
  columns, which the settings of Reda offer, 48 % of `\textwidth` is a whole column, so nothing would be
  side by side.
- **Reda writes `[t]`**, so that the images end at the same height and the captions start at the same height. LaTeX's
  own default centers the parts, which looks wrong as soon as two images or captions have different heights.
- **Two or three in a row, four in two rows.** As long as all parts have the width that Reda gave them, adding
  or removing one changes all widths (48 % or 31 %). After the user has chosen a width, no width changes by
  itself: a new image uses the room in the row, or goes below.
- **`\hfill` or `\par\medskip` between the parts.** LaTeX also starts a new row by itself, but then without
  space above it. Reda changes one into the other when a part does not fit anymore or fits again. Empty
  lines, `\\` and `\quad` that the user has written stay, unless the parts do not fit beside each other.
- **The rows are calculated like the line breaks of LaTeX** (`figureRows.ts`), so the visual view shows a new row
  where the PDF has one, also for figures written by hand. Where Reda cannot be sure, the figure stays a
  box of code: for example rows that LaTeX stretches because of a missing `\centering`, lengths such as
  5 cm, a `~` where a row ends, comments with text, and `\textwidth` in one of two columns. An empty `%` at the
  end of a line is allowed, because it only hides the line break.
- **Captions of the parts are input fields.** CodeMirror cannot show two pieces of its text beside each
  other. The fields work like the cells of a table (`textField.ts` is used by both). The shared caption is
  still normal text.
- **An empty caption is written for every part**, because `\caption{}` prints the letter "(a)", and without it
  LaTeX gives the part no number.
- **Going back to one image keeps what was written.** The caption of the image that is left is added to the shared
  one, and its label stays, so that references to it still work.
- **Tall images share the page.** With one row the limit is 80 % of the page height as before. With two rows it is
  36 %, so that all rows and captions fit. Reda only changes limits that have one of its own values.
- **Check document** looks at the shared caption, because that one has the number. Captions and mentions of the parts
  are the choice of the author. A mention of a part counts for the figure.
- **The code changes come from a comparison of the old and the new code of the figure**, word by word. So only
  different words are replaced, and marks elsewhere in the figure stay.

## Notes in the text (2026-12-26)

- **A note is a comment on lines of its own, above the paragraph.** LaTeX skips such a line with its line break, so nothing in
  the PDF moves. A comment at the end of a line would swallow the line break, which is a space. Another file for the notes
  would lose them as soon as the text is changed or moved by another program.
- **Every line of the text starts with `% |`.** So a note can contain anything, also an empty line, `%` or `% !TEX root`,
  which other programs would obey. A first line without a `|` line below it is a normal comment.
- **The place is the quoted words and which time they appear in the paragraph**, not a position: positions are wrong after the first
  edit by hand. The quote is the text that a reader sees, so making a word bold or breaking a line changes nothing.
  Longer quotes are shortened in the middle.
- **If the words are gone, the note stays at its paragraph** and shows them. Longer quotes, of at least twelve characters and two
  words, are also looked for in the three paragraphs on each side, for text that was moved by hand. If they are there
  more than once, Reda does not guess.
- **Tables, figures, equations and verbatim text have their notes in front of the whole block.** Inside, a comment can be
  printed or break the block. Notes in a list item go above the item.
- **There is no number in the file for each note.** It would mean nothing to a person, and two copies would have the same. The
  assistant gets a short fingerprint of the content instead, which is different after the note was changed.
- **A deleted paragraph takes its notes along, with a message that stays.** Without it, the note would be about the next
  paragraph. Text that is only replaced keeps the note, because the note is often the reason for the change. Cutting
  puts the notes on the clipboard, copying does not: the same question twice helps nobody.
- **The scanner leaves the notes out before it reads the text**, and adds them afterwards. Otherwise a comment before the first item
  or in front of a heading would change how the visual view shows it. Other comments are shown as before.
- **Ctrl+Shift+N, not Ctrl+Alt+M as in Word**: AltGr is Ctrl+Alt, and AltGr+M types µ on a German keyboard. The note is not in the
  list after `/`, because an empty line has no words.
- **Answers and "done" by an assistant are not changes to review.** They are not in the PDF, and they are visible on the card. The
  version before them is still kept, and marked changes in the same file move along with them.
- **The assistant's tool for replacing text ignores matches in notes** when the text is also outside of them. A note repeats
  the words that it is about, so nearly every such edit would otherwise be refused as not clear.

### The PDF with notes

- **The page becomes wider, and the text stays.** `todonotes` and `\marginpar` are not possible in captions, tables and
  footnotes, and a margin of 2.5 cm is too narrow to read. LaTeX writes down where two invisible marks land, and draws the
  notes in the next run, which it does anyway.
- **The files are put together in one text for the compiler's standard input.** So no file of the user is touched and no copy
  has to be kept up to date. Only files with notes are put in; the others are still read by LaTeX. `\include` becomes
  its text between two `\clearpage`, `\includeonly` still counts, and the build files are in `.build/notes`.
- **No marks inside equations, verbatim text, special table columns and unknown environments.** The number is in front of them. Headings and
  captions get their own short form without marks, so that the lists at the front are the same.
- **If the document does not compile with the marks, all notes go on a last page**, and Reda says so. Files read with `\subfile`
  always have theirs there.
- **Characters that the fonts of the document do not have are printed as `[?]`**, so that nobody thinks that nothing was there.

## Numbers with units (2026-12-26)

- **A quantity is drawn as text only if Reda knows exactly what the PDF prints.** It reads the options of `siunitx` in the
  document, its own `.sty` and `.cls` files and `values.tex`. An unknown option, unit or character, or `\sisetup` in the middle
  of the text, leaves the box with the code. A wrong unit that looks right is worse than a box.
- **`packages/core/latex/units.ts` is the only list of units**, for reading, writing and suggestions, and for values and data too.
- **What the user types is what the PDF prints.** `m/s` in a document that prints powers therefore gets
  `[per-mode=symbol]`, and the field shows `m s^-1` for a unit that is printed like that. Only the changed
  characters of the command are written, so other options and the spelling of the rest stay.
- **`J/kg K` is refused**, because it can mean two things. The message asks for brackets.
- **`\SI` stays `\SI`.** New quantities use it too if the document uses only the old names, or if `physics` or a
  definition of the document takes away `\qty`.
- **The box writes once, when it closes**, so one Ctrl+Z takes back the whole edit. An invalid entry is never written.
- **Tab accepts the offer only while the button is visible**, that is after a short pause behind a number with a unit. At any other time
  Tab does what it always did. Enter would be wrong, because it ends a paragraph there.
- **The offer prefers silence.** It needs a number and a unit that is no usual word. "5 A students", amounts of money, years and
  names such as "Figure 5 m" get none. It only appears in the visual view, and not in table cells.
- **Cells of tables show quantities, but are edited as code**, because the field of a cell shows its code for
  everything else too.
- **The bar above the editor measures itself.** The width of its texts depends on the system, so fixed widths were wrong as soon as
  a button was added. First the texts go, then the last buttons move into "More"; the names stay the same
  for screen readers. The formatting buttons stay longest, because they are used most.

## Symbol list (2026-12-26)

`symbols.ts` finds the symbols, and `symbolList.ts` reads, writes and compares the list.

- **The list is a normal table with a comment above it** (`% Symbol list of Reda. Left out: n, \dot{m}`). There is no
  other file and no other place for the meanings, so changes by hand count, and the document compiles everywhere.
- **The panel writes every field at once, like the panel for values.** There is no draft that could be lost, and each
  change is one step for Ctrl+Z. If the list is in another file, that file is opened, because Ctrl+Z only works there.
- **A small reader of its own finds the symbols.** It reads all formulas, also in footnotes, captions and tables, which
  the visual view does not read. It decides by simple rules and is sometimes wrong, so leaving out and adding by hand are
  one click. When in doubt, a letter is a symbol.
- **What is one symbol:** a letter with its accents, style and subscript. Powers and primes do not count, and neither does
  how a subscript is set: `\sigma_{max}` and `\sigma_{\mathrm{max}}` are the same. `x_{i+1}` belongs to `x_i`, and
  `\Delta T` is one symbol, because Δ alone means nothing.
- **π, e with a power, and indices are found but not proposed.** Added by hand, they still count as used.
- **The d of dx** is recognized in a fraction such as dy/dx, after an integral, and directly in front of a letter if no letter
  is before it. So `bdh` is a product.
- **An own command counts as one symbol if its definition is one**, or an upright word that is no unit, such as
  `\Re`. A command with a whole formula in it counts as that formula.
- **The order is Latin letters, then Greek ones**, as in most standards. A new symbol goes before the first one that
  comes later, so an order that somebody has made by hand stays.
- **The place is below the table of contents** and other lists there, otherwise before the first heading. The cursor does not
  matter, because it is usually in the middle of a chapter. The heading has no number and is not in the table
  of contents, like that of the table of contents itself.
- **`longtable`, so that a long list continues on the next page** with its heading. LaTeX counts each one as a table, and
  the next table would be Table 2. `\addtocounter{table}{-1}` in front of it prevents that. Behind it, two tables would have the
  same name for links in the PDF. The visual view treats that code as a part of the table.
- **In two columns, where LaTeX has no long tables, the list is several short tables** of 16 rows with fixed column
  widths. A column can end between them, and they look like one table. Packages such as `supertabular` would need code that the
  visual view cannot show. The same form is used without any package if the list is in a file without settings, because
  one step for Ctrl+Z cannot change two files.
- **Units use `\unit` if the document loads siunitx**, and are normal text otherwise. Reda does not add the package only for
  the list.
- **The check only looks at the symbols if there is a list.** Up to five symbols have a finding each, so that a click leads
  to each of them. More are one finding, which comes back when another symbol joins it.
- **If the table has code that Reda cannot read**, such as joined cells, the panel says so and changes nothing.
- **Entries of `nomencl` are only copied.** The old commands stay in the text, because they do no harm.
- **The words "Symbols", "Symbol", "Meaning" and "Unit" are English** in every document. They can be changed in the table.

## Program code from a file (2026-12-26)

- **`listings` and not `minted`**, because minted starts Python during the compile. Listings that a document
  prints with minted stay as they are.
- **`\lstinputlisting` and not a copy of the code in the text.** So the PDF shows the script that was really used, and the
  listing is right again as soon as the script changes.
- **A script from outside is copied to `code`; one in the project stays where it is.** The copy keeps capital letters and
  underscores, because Matlab finds functions by their file name. The same file dropped twice is used again, and a
  different file with the same name gets `-2`. Reda says that the copy is used from now on, because changes in the
  old place do not reach the PDF.
- **A copy is converted to UTF-8, a file that stays in place is not.** Other programs may need its encoding. Reda explains
  how to save it as UTF-8.
- **The settings go directly after `\usepackage{listings}`.** So an `\lstset` of the user comes later and wins. In an
  included file, Reda cannot see the top of the document, so it says which line is needed.
- **The table for characters such as `Δ` is only written when a script needs it**, because it is long. Without it, `listings`
  prints these characters in the wrong place and LaTeX says nothing. Reda warns about it, with a button for the fix.
- **No language for TypeScript, Julia and others.** An unknown name stops LaTeX, and a similar language would mark the wrong words.
- **Line numbers in the PDF are those of the file**, also for an excerpt (`firstnumber`). Otherwise "see line 40" is wrong.
- **The card shows the first 12 lines, without colours.** Colours that are different from the PDF would mislead.
- **Listings with options that change what is printed and that the card cannot show stay a box of code**: `linerange`,
  `title`, `escapechar`, a short caption. Options that change nothing on the card are kept.
- **`[` and `]` in a caption get braces when they are typed.** `listings` ends the caption at a `]`, also inside
  `\cite[p. 2]{x}`, and prints a jumbled text without a message.
- **"Show in folder" and no "Open".** Windows would run a `.bat` or `.py` file instead of opening an editor.
- **The history finds scripts by the names in the documents, not by a search.** A folder can contain a whole source tree, which
  does not belong in the history of a report. Files of the last version are kept too, and a script is saved before a restore
  replaces it. The second copy already copies everything.
- **Other code files are not in the file list or "Find in all files", and do not start a compile.** Reda is not a code editor.
- **`.txt`, `.log` and `.md` only through the Insert menu.** Dropped into the text, a `.txt` file is more often data.
- **"Check document" looks at captions and mentions of files only.** Short code in the text often has no caption on purpose.
