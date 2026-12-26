# Findings

What we learned while building: surprises, log formats and measurements.

## Phase 0 (2026-12-16, Windows 11)

- **Electron is no longer downloaded by `npm install`.** Version 45 has no install script; the
  program is fetched by `install-electron` (our `npm run fetch-electron`).
- **Git Bash has its own `tar`** that cannot open `.zip` files. The download script therefore
  uses the one in `C:\Windows\System32`.
- **Tectonic has two command styles.** We use the newer one, `tectonic -X compile`. The flags in
  the plan (`--synctex`, `--keep-logs`, `--outdir`, `--only-cached`, `--untrusted`) are all in
  its documentation.
- **The first compile is slow, later ones are fast.** `samples/hello.tex` took 68.1 s the first
  time (Tectonic downloaded LaTeX packages and built its "latex" format) and 0.4 s the second.
  A first-run message in the app will matter.
- **Download progress can be detected.** Tectonic prints one line per file, for example
  `note: downloading cmr10.pfb`. Phase 1 can use this for "Downloading packages...".
- **Tectonic's LaTeX packages are from around 2021 to 2022.** The log reports
  `LaTeX2e <2021-11-15>`, although Tectonic itself is from July 2026. Documents that need newer
  package features may fail here and work in Overleaf.
- **A harmless message on Windows:** `Fontconfig error: Cannot load default config file`. The PDF
  is still correct. Not yet tested: documents that choose fonts installed on the computer.
- **The Windows Tectonic needs only DLLs that come with Windows** (found by searching the
  executable for DLL names), so no Visual C++ runtime has to be installed.
- **The unpacked test package is 408 MB**, including 52 MB for Tectonic. Installers are
  compressed and will be smaller; Phase 5 measures them.
- **Packaging works with npm workspaces.** electron-builder says "no node modules found", which
  is expected because the build already contains the libraries. It also leaves Electron's
  `default_app.asar` in the package; it is unused, and Phase 5 can remove it.
- **Not tested yet: Ubuntu.** The Linux download, sandbox and packaging have not been run.

## Phase 1 (2026-12-16, Windows 11)

### How Tectonic's log differs from what LaTeX Workshop's parser expects

The parser is now at `src/parse/parser/latexlog.ts`, as the plan said. These things had to change:

| Tectonic does this                                            | What Reda does                               |
| ------------------------------------------------------------- | -------------------------------------------- |
| Names files without folder marks or ending: `(chapters/beams` | Checks whether `chapters/beams.tex` exists   |
| Cuts lines after 79 characters, even inside words             | Joins them before reading                    |
| Writes `! ! LaTeX Error: File ... not found..`                | Removes the doubled characters               |
| Reports "File ended while scanning" after closing the file    | Remembers which file was closed last         |
| Gives no line for an unclosed `{`                             | Searches the document for the brace          |
| Reports a missing package one or more lines too late          | Searches for the line that loads it          |
| Stops at the first error, so every reference looks undefined  | Hides those warnings while there is an error |

### Other behaviour of Tectonic

- **A missing package looks the same online and offline** in the log. Only the program's output
  shows the difference: `failure fetching "x.sty" from network (3/3)`.
- **Without internet, one missing file took 23 s**, because Tectonic retries. Stopping it after the
  third failure and using `--only-cached` took about 8 s in total.
- **The very first compile cannot work offline**: Tectonic crashes with "this bundle isn't cached".
  Reda shows a clear message instead.
- **Some packages are missing from its collection**, for example `chessboard`.
- **Fonts installed on Windows work** (tested with Arial), despite the Fontconfig message.

### The app

- **Compile times:** about 0.5 s for a short document and 1.6 s for 60 pages with siunitx.
- **A redraw could cancel the loading of a new PDF**, so the previous document stayed visible. The
  scrollbar changed the width of the pane, and that started the redraw. Loading and drawing are now
  independent, and the space for the scrollbar is reserved.
- **The unpacked test package is 414 MB** (408 MB in Phase 0).
- **Not tested yet: Ubuntu.**

### Known limits

- Problems inside `.bib` files are not explained; only the citation is reported as unknown.

## Phase 2 (2026-12-16, Windows 11)

- **Claude Desktop from the Windows Store package does not open `.mcpb` files.** Version 19.28495
  declares no file type, so a double-click does not install the bundle. Documentation of another
  project says the same about the Linux version. Installing from its settings is the way on both.
- **Claude Desktop on Windows contains Node.js 24.23**, read from its program file. The bundle needs
  22.2 or newer.
- **Not answered yet: does Claude Desktop on Ubuntu contain Node.js?** The Linux version is in beta.
  Test it there. The settings for other AI apps do not depend on this.
- **Windows can block `npm` in PowerShell** ("running scripts is disabled"), because npm installs a
  PowerShell script. `npm.cmd` is not affected. The README explains both solutions.
- **Sizes:** the server is one file of 8 MB, mostly PDFium; the bundle is 3.4 MB.
- **An AI app can pass the placeholder `${user_config.folder}`** for a setting that was left empty.
  The server treats it as empty.
- **For Phase 5:** an AppImage runs from a temporary folder, so the copied settings for other AI apps
  would stop working. A .deb package does not have this problem.
- **`npm audit` lists problems in electron-builder and mcpb only.** Both are used for building and are
  not part of the app.
- **Tested:** an MCP client with the settings from the window, with the packaged app and with the
  unpacked bundle. **Not tested yet:** inside Claude Desktop itself, other AI apps, and Ubuntu.

## Phase 3 (2026-12-17, Windows 11)

- **MathLive needs about 0.1 s until it accepts keys**, and it reports changes a moment later. Letters
  typed at once landed in the text, and a quick Enter lost the last one. Reda keeps early keys for the
  equation and reads it once more when it closes.
- **MathLive rewrites formulas even when nothing changed**, for example the spaces in `align*`. Reda
  compares with MathLive's own first version and leaves the file alone if they are equal.
- **In SyncTeX data, the line of a paragraph is the line where it ends.** The spaces between its words
  have the right lines, so Reda uses those.
- **The PDF is often a few seconds older than the text**, so a clicked word may not exist anymore. The
  words around it then decide where the cursor goes.
- **Only one test window may be open at a time**, because two windows take the keyboard from each other.
- **Speed:** a document of 146 KB needs about 20 ms per key in the visual view.

### Known limits

- The edge of bold or italic text is one extra step for the arrow keys, without a visible movement.
- The numbers of sections, figures and equations are only shown in the PDF.
- While a paragraph has a warning, the visual view underlines the complete paragraph.
- Editing a system of equations (`align`) can change its spacing.
- **Not tested yet:** Ubuntu, and typing with an input method for Asian languages.

### Hands-on test (2026-12-22, Windows 11)

- **Passed:** editing text and an equation in the visual view, and jumping from a word in the PDF. The
  test list also had the connection to Claude Desktop; it was reported only as "all the tests passed",
  so check it again before a release.
- **"Near the top of the document" was unclear.** The hint for a missing package also fitted a line
  above `\documentclass`, where LaTeX refuses it. The hints now name both limits, and that mistake has
  its own explanation.

## Phase 4 (2026-12-22, Windows 11)

- **Images:** the app tests paste and drop with artificial events, so that they leave the clipboard of
  the person at the computer alone.
- **A table row that starts with `[` or `*` breaks the row above it**, because LaTeX reads it as an
  option of `\\`. Units such as `[mm]` are common there, so Reda puts the character in braces.
- **The table tests use the format that spreadsheets are known to write**, not the programs themselves.
- **doi.org needs 2 to 10 seconds** for an answer, and refuses several questions at the same moment
  (error 429). Checked with nine DOIs: papers, books, a chapter, a preprint and software.
- **Publishers call book chapters many things, even "other".** Reda looks at whether there is a book
  around it instead.

### Known limits

- A table with more rows than fit on a page is cut off in the PDF, because `table` cannot be split.
- Long texts in cells are not wrapped, so a wide table can stick out into the margin.
- With `natbib` and its style `plainnat`, a DOI with `_` can stop the compile, unless the document also
  loads the package `url`. Since 2026-12-25 the problem list explains this and adds the package.

### Hands-on test (2026-12-22, Windows 11)

- **Passed:** the sample document, a real screenshot, a dragged image file, cells from a spreadsheet, a
  DOI, recent folders, settings with dark colours, the shortcuts and the icon in the taskbar.
- **Not tested yet:** Ubuntu, and which spreadsheet programs were used was not noted.

## Phase 5 (2026-12-22, Windows 11)

- **Tested with the packaged app and a pretend update on a local server:** opening a document from the
  command line, a second start that hands its document to the open window, finding and downloading an
  update, and restarting to install it. The pretend installer did nothing.
- **electron-builder writes the icon into `reda.exe` without an extra download** since it uses
  `resedit`. Only the installer itself needs downloads: 7zip and NSIS.
- **`npm audit` reports problems in `tar`, `tmp`, `zod` and others.** They belong to tools that run
  during development and builds (electron-builder and mcpb). The installed app does not contain them.
- **One report does concern the installed app:** the `semver` 7.7.4 inside `electron-updater` can be
  slow with a hostile version range. The updater only compares single versions, so Reda never reaches
  that code. Update `electron-updater` when it uses `semver` 7.8.6 or newer.
- **`default_app.asar` stays in the package** when it is built from the development copy of Electron.
  It is 0.1 MB and is never used, because the app starts only from `app.asar`.
- **The first installer went to a folder named `@redaapp`**, after the package. The name is now set to
  `reda` in `electron-builder.yml`.
- **Size:** the installer has 136 MB and the installed app 380 MB.

### Hands-on test of the installer (2026-12-22, Windows 11)

- **Passed:** installing without questions, the entry in the Start menu, opening a `.tex` file with a
  double-click, compiling, and a second file that opens in the same window.
- **Not tested yet:** a real update from GitHub, the `.deb` on a real Ubuntu computer, and the release
  workflow.

### First checks on GitHub (2026-12-22)

- **Ubuntu 24.04: everything passed**, including all app tests with the real Tectonic. This was the first
  time that Reda ran on Linux.
- **Windows: one app test failed**, because the temporary folder there has a short name (`RUNNER~1`). The
  test had put that name into the settings. Reda itself always stores the long one.

## Figure cards (2026-12-23, Windows 11)

- **How Tectonic 0.17.0 finds an image**, tested with small documents. A name without an ending gets
  `.pdf`, `.png`, `.jpg` and `.jpeg`, in this order, each also in capitals. For every ending it looks next
  to the main document first and then in the folders of `\graphicspath`. A dot in the name, as in
  `beam.v2`, does not stop it from adding an ending. `readImage` does the same.
- **`[H]` without the `float` package** gives "Unknown float option `H'".
- **30 photos of 4000 by 3000 dots:** the first one is visible about one second after switching to the
  visual view. Scrolling quickly through all of them had pauses of 0.1 to 0.2 seconds at most. The text
  did not jump on the way down, and once by 9 pixels on the way up. Making the smaller copies in the
  background did not help measurably, so the simple way stayed.
- **All 46 app tests pass** with the real Tectonic, 9 of them for figures.

### Tall images (2026-12-23)

- **Found in real use:** "Float too large for page by 7.61566pt" after pasting a tall image. An image of
  300 by 576 dots at 80 % of the text width gives the same warning in a normal article.
- **With `height=0.8\textheight, keepaspectratio` it is gone**, also at 100 % of the width, in an A4
  report with 12 pt text, and with margins of 1 inch.

### A picture that jumped away (2026-12-23)

- **Found by the checks on GitHub**, where the screen is small. A figure that changes, for example when it
  is selected, counted as one line of text until CodeMirror had measured it again. If the text scrolled in
  the same moment, CodeMirror moved the picture out of view. The figure now reports its real height.
- **All 49 app tests also pass in a window of 1024 by 720 dots.**

## New documents and saving the PDF (2026-12-23, Windows 11)

- **All five templates compile** with the real Tectonic, without errors.
- **A bug in switching views**, found by the app tests: opening a file directly after another one could
  stop with "Field is not present in this state" and an empty editor. CodeMirror was still measuring the
  old text while the view changed. The scroll position is now read before the change.
- **All 54 app tests pass.** They replace the system's dialogs, so the real save dialog and the real print
  window still need a try by hand.

## Version history (2026-12-23, Windows 11)

Measured on the development laptop, outside the window:

- **200 versions of a text of 81 KB** take 2.9 MB. Saving one takes about 0.03 seconds.
- **40 images of 8 MB (320 MB together)** take 16 seconds the first time, in the background. The longest
  pause was 0.02 seconds, because Node.js compresses on another thread. After that, a version of the same
  project takes 0.3 seconds, and 0.7 seconds after a restart.
- **Git's own check (`git fsck --strict`) finds no errors** in a history that Reda has made.
- **CodeMirror joins an edit with the one before it** when they are close together in time and place. Ctrl+Z
  then took back a restored text together with the user's last words. Changes from outside are now always a
  step of their own.
- **Three libraries inside `isomorphic-git` have no license file.** Their texts are in
  `THIRD_PARTY_NOTICES.md`.
- **600 versions on 7 branches** are listed in 0.4 seconds the first time and in less than 0.1 seconds after
  that.
- **Git's times are whole seconds.** Versions that were saved in the same second had no clear order, so the
  tree sorts by parents first and by time second.
- **Not tested yet:** Ubuntu, and a project in a folder that OneDrive or another program synchronises.

## Table cards (2026-12-23, Windows 11)

- **CodeMirror reported hidden code as typed text in one place.** In an empty caption with a drawn block
  directly below it, it compares the page with a range that is one line break longer, so the end no longer
  matches. One letter then arrived together with all the hidden code behind it, and was written a second
  time. Figures with the caption above the image had this mistake too. `withoutHiddenRest` in
  `visualView.ts` removes the part that is the same.

## Numbers and lists (2026-12-23, Windows 11)

- **`--keep-intermediates` keeps the `.aux` file** in `.build`, at almost no extra time.
- **Typing at the start of a heading went before it.** Home puts the cursor in front of the hidden
  `\section{`. `textPosition` now moves it into the heading.
- **Nothing behind an open `<dialog>` can get the focus.** Keys typed directly after a choice were lost
  until the window was closed before the text was inserted.

## pgfplots with the bundled compiler (2026-12-23)

- `compat=1.18` gives two warnings about a missing character in every plot. `compat=1.17` does not.
- Decimal commas need the full name `/pgf/number format/read comma as period` inside `table[...]`.
- File names with spaces, `&`, `_` and accents work in `table {...}`.

## A compile that never ends (2026-12-25, Linux)

- **A stopped Tectonic leaves nothing**: no log, no `.aux`, no PDF. It writes all files at the end. The files of the
  compile before it stay.
- **Without `--print`, its output does not say where it is** (only "Running TeX"). With `--print`, everything that
  LaTeX prints arrives at once, also a line that is not complete, such as `(part`. The log is still written.
- **`--print` puts messages about downloads in the middle of LaTeX's lines**, such as
  `(size10.clo))note: downloading tikz.sty`.
- **`--print` took no measurable extra time** for a document of 272 pages (3.1 to 4.4 s without it, 3.2 to 3.9 s with it).
- **`\def\x{\x a}\x` is not endless.** It stops in 0.2 s with "TeX capacity exceeded". `\def\x{\x}\x` is, and so is a
  loop that prints: that one wrote 12 MB in 5 s, so Reda keeps only a part of the output.
- **Tectonic reads the main file while it runs.** A document that was replaced by a shorter one during the compile ended
  with "Emergency stop".

## Biber (2026-12-25, Linux)

- **With `backend=bibtex`, the styles `ieee`, `authoryear` and `numeric` work** in Tectonic 0.17.0. `apa` stops with
  "Biber backend is required by style".
- **Old files of Biber do no harm.** Tectonic does not read its output folder. A `.bcf`, `.run.xml` or `.bbl` from
  another program next to the document is replaced in memory.
- **Not tested:** the message on Windows. Reda also accepts "program not found", which Rust programs print there.

## Lists that need another program (2026-12-25, Linux)

- **`nomencl`, `glossaries`, `makeidx` and `imakeidx` compile without an error**, and the list is missing.
  `glossaries-extra` prints a page of instructions in its place.
- **LaTeX reads a sorted file only next to the document**, not in `.build`.
- **The changed glossary appears in the PDF**, tested with the options `acronym`, `symbols`, `index` and `automake`, with
  `\newglossary`, with formulas as names, and with `glossaries-extra`.

## Documents for pdfLaTeX or a newer LaTeX (2026-12-25, Linux)

- **Some settings of pdfTeX do no harm:** `\pdfoutput=1`, `\pdfpagewidth`, `\pdfpageheight`, `\pdfmapfile` and
  `\pdfsavepos` compile without an error, so there is nothing to explain.
- **All others stop with "Undefined control sequence"**, among them `\pdfminorversion`, `\pdfcompresslevel`,
  `\pdfobjcompresslevel`, `\pdfgentounicode` and `\pdfinfo`.
- **`\input{glyphtounicode}` is reported in line 7 of that file**, which belongs to LaTeX. Reda searches the document for
  the line that reads it.
- **The option `pdftex` breaks `graphicx`, `color` and `hyperref`**, each with another message.
- **Packages break long messages into lines that start with their name.** The log reader now joins them for errors too.
- **`\babelfont` with a missing font** gives the same message as `\setmainfont`. Reda explains it without a button.

## Which characters are missing in the PDF (2026-12-25, Linux, Tectonic 0.17.0)

- **LaTeX's own text font** (Latin Modern) has ± × ÷ · ° µ ¬ ∞ √ → ← ↑ ↓ −, dashes, quotes, ½, ², €, accented letters
  and the Greek capitals. It lacks the small Greek letters, ≤ ≥ ≠ ≈ and nearly all other signs. Bold, italic,
  sans-serif, typewriter, small capitals and other sizes have the same ones (except ™ and ﬁ in typewriter), and so do
  the classes `IEEEtran` and `scrartcl`.
- **In a formula, every character outside ASCII is missing**, also ± and °.
- **With `\usepackage[T1]{fontenc}`, or the packages `fourier` and `stix2`, characters are wrong without a warning**:
  ± prints as ś, × as Œ, ° as ř, µ as ţ and ß as SS. Only letters such as é and ñ are right.
- **`unicode-math` changes only formulas.** The text keeps the font above.
- **`libertinus` and `libertine` print most signs in the text.** `libertinus` also does so in formulas.
- Every command in `characterTable.ts` was compiled in a sentence, in bold text, with T1 and in a formula. No
  character was missing, and the pages were looked at.
- **The log names the font but no line**: `There is no ≤ ("2264) in font cmr10` in a formula and
  `There is no ≤ (U+2264) in font [lmroman10-regular]` in the text.
- **MathLive replaces typed signs itself**, for example ≤ with `\le`.
- **CodeMirror cannot say on which side of a space a second space was typed**, because the page looks the same.

## Names of included files (2026-12-25, Linux, Tectonic 0.17.0)

- **`\include` and `\input` accept** spaces, dots as in `v1.2`, `ö` and the characters `'()!+=;@` in a name.
- **A `.bib` file with a space in its name does not work.** BibTeX reports errors, both with `\bibliography` and with
  `\addbibresource`, and Tectonic still ends without an error.

## Text and links of a PDF (2026-12-25, Linux, Tectonic 0.17.0, pdf.js 6.5.438)

- **hyperref names the places** (`section.2`, `cite.knuth`, `Hfootnote.1`), and pdf.js finds them with `getDestination`.
  They are `XYZ` by default, and `FitH` with `pdfview=FitH`. Both were tested.
- **A link that is split over two lines is two links** with the same address.
- **For links to files, programs, `run:` and `javascript:`, pdf.js gives only `unsafeUrl` and no `url`.** Reda never
  reads that field.
- **pdf.js gives joined letters, and a space as a piece of its own** when LaTeX stretched it. An empty piece can carry
  the end of the line.
- **The invisible letters have another font than the picture.** Every piece has exactly the right width, but inside a
  long piece a letter can be off by a few pixels. A mark or selection can therefore start slightly beside the letter.
- **The four templates compile with hyperref**, also together with `float`, `subcaption`, `longtable`, `siunitx`,
  `pgfplots`, `listings` and `amssymb`.

## Formatted text on the clipboard (2026-12-25, Linux, Tectonic 0.17.0)

Nothing here was copied on Windows. The HTML for the tests was written by hand in the form of published examples.

- **65 examples of Word 2016 to 2023 and Google Docs from the tests of CKEditor 5** were pasted into the app, to look at the
  result. They are not part of this repository. None of them has an equation, a footnote or a comment.
- **Word skips levels in lists**, for example from 2 to 4, and gives a list inside another list a name of its own.
- **`\url` with a `#` in a heading stops LaTeX** ("File ended while scanning use of \@@BOOKMARK"). `\href` does not.
- **`\%`, `\#` and `\&` in an address are right** in text, footnotes, headings, captions, tables and bold text: the PDF has
  the plain characters. `_` and `~` need nothing.
- **`hyperref` above `float` gives two tables the same name** in the PDF ("Object @table.1 already defined").
- **A `\label` in the heading of a long table is written once for every page**, so it belongs above `\endfirsthead`.
- **Pasting at 86 places of a document** with headings, lists, a table, a caption and formulas compiled every time.
- **Chromium reports an `onerror` in the parsed page** as blocked by the security policy, although it could not run.

## Second copies (2026-12-26, Linux, Node.js 24)

Nothing here was tried with a real USB drive, a network drive, a cloud program or on Windows.

- **500 versions (about 2000 files of the history) took 4.6 seconds** the first time, on the same disk. A copy without
  changes took 0.1 seconds. Every file is flushed to the disk, so a USB or network drive needs longer.
- **On a full disk** (a 3 MB `tmpfs`), the copy stopped with ENOSPC, the settings said why, and the next attempt,
  after the large file was removed from the project, completed it.

## Images side by side (2026-12-26, Linux, Tectonic 0.17.0)

- **Numbers:** `\ref` of a part prints "2a" (`\newlabel{x}{{2a}...}` in the .aux file). `\caption*` and a part
  without a caption use up no letter. A label in a part without a caption prints "??".
- **Packages:** `subcaption` can be loaded before `\usepackage[font=small]{caption}` and before hyperref. With
  `subfig` LaTeX stops with "This package can't be used in cooperation", with `subfigure` because of a
  command that is defined twice.
- **Rows:** four parts of 30 % with `\hfill` make rows of 3 and 1. Between two parts, a line break in the code is a
  space of about 1 % of the text width, so two parts of 50 % only fit beside each other without it.

## Notes in the text (2026-12-26, Linux, Tectonic 0.17.0)

- **The PDF is the same with and without notes.** 30 notes in paragraphs, headings, a footnote, lists, equations, captions, tables,
  verbatim text and `align`, one with a line of 17,500 characters: `pdftotext -bbox` gives the same words at the same places, with
  LF and with CRLF.
- **In the PDF with notes, no word of the text moved** in an article with margins of 2.5 cm and one with two columns (29
  notes, two included files). `babel` with French, KOMA-Script, `fancyhdr` with landscape pages, beamer, IEEEtran, memoir
  and `siunitx` also had their notes beside the text. It took about 0.6 s for small documents.
- **`\pdfpagewidth` and `\pdfpageheight` are 0 if no package sets them**, and the page is then letter paper.
- **KOMA-Script and IEEEtran write the paper size on every page themselves**, so the new width has to be written on every page
  too.

## Numbers with units (2026-12-26, Linux, Tectonic 0.17.0)

The bundled `siunitx` is 3.0.49 (2022-02-15). Reda's text was compared with the text of real PDFs: about 290 commands with 8 different
settings, 2344 comparisons, no difference. `\pebi`, `\exbi`, `\zebi` and `\yobi` stay boxes.

- **Defaults:** `\metre\per\second` prints m s⁻¹. Digits are grouped from five digits on. `1,5` prints 1.5, `+5` prints 5,
  `.5` prints 0.5 and `4.27 +- 0.3` prints 4.27(30). Degrees Celsius have a space, `\ang` has none.
- **Units as plain text lose characters without an error:** `{N m}` prints "Nm", and `°`, `µ`, `Ω` and `²` disappear. `m^10` prints
  m¹0. The minus sign U+2212 in `\num` is an error.
- **With `per-mode=symbol`**, `\qty{5}{\per\second}` prints "5/s", but `\unit{\per\second}` prints "1/s".
- **`\kilo\watt\hour` prints "kW h", but `\kWh` prints "kWh".**
- **Quantities in headings, bold and italic text are printed upright and not bold**, unless `detect-weight` or `detect-all` is set.
- **`physics` takes away `\qty`.** With `babel`, the words in ranges follow the language ("bis", "à").
- **Speed:** reading the settings takes about 5 ms after a key in a file of 300 KB with 1.2 MB of other files, and the search for a typed
  quantity about 1 ms.
- **The bar above the editor** has 521 px in a window of 1280 px. All its buttons fit there as icons, but not
  with the menu for versions.

## Symbol list (2026-12-26, Linux, Tectonic 0.17.0)

- **A `longtable` without a caption still counts as a table.** The table after it became Table 3 instead of Table 2. With
  `\addtocounter{table}{-1}` in front of the list, the next one is Table 1, also with hyperref.
- **A list of 71 symbols, some with two lines, compiled without errors** in `article`, `report` with siunitx, `article` with
  two columns and IEEEtran. It continued on the next page or column. In two columns, LaTeX warns that a column is not full
  ("Underfull \vbox").
- **Reading the symbols of a text with 490,000 characters** and 10,000 formulas took about 0.1 s.

## Program code from a file (2026-12-26, Linux, Tectonic 0.17.0)

- **Characters from U+0100 on are printed before the letters around them**, and LaTeX says nothing. With `firstline`, those of the
  skipped lines are printed too, and move the line numbers. Characters below U+0100, such as `ü` and `µ`, are right.
- **A `literate` table alone is not enough.** The characters also have to be made active in `listings`. With both, U+0100 to
  U+2FFF are right, and 30 listings compiled in 1.3 s. Asian characters and emoji are still missing.
- **The typewriter font (`lmmono`) has no small Greek letters and few maths signs.** It has capital Greek letters, quotation marks,
  arrows, `€`, `∞` and `√`.
- **Languages:** all names that Reda writes compiled. JavaScript, TypeScript, Julia and Rust do not exist, and LaTeX stops.
  Lua and C# need a dialect: `[5.3]Lua` and `[Sharp]C`.
- **A listing without a caption has no number**, and `\ref` prints the number of the section. A `lstlisting` in the text with a
  caption counts together with the files.
- **A `]` in the caption** makes `listings` take the text before it as the short caption. Braces around the whole caption do not
  help, braces around the `]` do.
- **CRLF, a BOM and UTF-16 with a BOM print correctly.** In Windows-1252 files, letters such as `ü` are lost.
- **Long lines break at spaces.** A word of 400 letters runs into the margin.
- **5000 lines make 101 pages in 5 s.** An empty file prints an empty frame, and a missing file stops LaTeX.

## Checks of the 14 fixes and features on GitHub (2026-12-26, Windows Server 2025 and Ubuntu 24.04)

- **On Windows, Node.js reads the output of a program without a pause while there is more to read** (the loop in
  `uv__process_pipe_read_req` of libuv 1.52.1; on Linux it stops after some pieces). A document that prints forever
  blocked everything, also the time limit that should stop it. `tectonicAdapter.ts` now pauses after each piece.
- **A Windows drive cannot hold `Notes.txt` and `notes.txt` together**, so the test about such files only runs on Linux.
- **The screen of GitHub's Windows computers has only 1024 x 768 px.** Reda's window starts smaller there, so buttons move into the menu
  "More". The tests now give the window its normal size first.
- **In the smallest window, Windows leaves 784 px for the page**, because the borders count. The bar above the editor needed 11 px
  more and broke into two rows. The list of paragraph styles gets narrower there now.
- **Rarely, the first page does not load and Chromium shows its own error page.** Asking that page whether Reda is there can take
  10 s, so a load that failed is now repeated at once. Why it fails is not known.
