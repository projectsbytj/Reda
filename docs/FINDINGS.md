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
