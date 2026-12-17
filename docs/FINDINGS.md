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
