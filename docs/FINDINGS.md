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

- A file changed by another program while it is open in Reda is overwritten by the next save.
  Watching for such changes is part of Phase 2.
- Problems inside `.bib` files are not explained; only the citation is reported as unknown.
- Text in the PDF cannot be selected yet.
