# Reda

An open-source desktop LaTeX editor with the compiler built in, for Windows and Ubuntu.
The name is Swedish for "order, clarity".

**Status:** early development (v0.1). You can open a folder, edit LaTeX with a PDF preview beside
it, and get errors explained in plain English. The connection to Claude and the visual editor come
next.

## What it does

- Compiles 3 seconds after you stop typing, or at once with Ctrl+S. Both also save the file.
- Explains common LaTeX errors, jumps to the right line and fixes some of them with one click.
- Keeps the last good PDF on screen while there are errors.
- Downloads LaTeX packages the first time a document uses them. After that it works offline.

Your documents stay ordinary `.tex` files. Build files go in a hidden `.build` folder next to them.

## What you need

- [Node.js](https://nodejs.org) 24 or newer (an LTS version)
- [Git](https://git-scm.com)

## Set up

Run these in the project folder. They work the same in PowerShell, Git Bash and a Linux shell.

```sh
npm ci                  # install the exact library versions from package-lock.json
npm run fetch-electron  # download Electron, the program that shows the window (about 160 MB)
npm run fetch-tectonic  # download Tectonic, the LaTeX compiler (10 to 21 MB)
```

## Everyday commands

| Command                                 | What it does                                                              |
| --------------------------------------- | ------------------------------------------------------------------------- |
| `npm run dev`                           | Opens the app; changes to the interface appear while it runs              |
| `npm test`                              | Runs the automated tests                                                  |
| `npm run test:app`                      | Opens the real app and tests it like a user would (about a minute)        |
| `npm run check`                         | Runs every check: formatting, lint, types and tests                       |
| `npm run format`                        | Fixes the formatting of all files                                         |
| `npm run tectonic -- samples/hello.tex` | Compiles a document without the app; the PDF goes in `.build/`            |
| `npm run capture-logs`                  | Records the compiler logs that the tests use; run after a Tectonic update |
| `npm run build`                         | Builds the app's code into `packages/app/out/`                            |
| `npm run package:dir`                   | Makes an unpacked test copy of the finished app in `packages/app/dist/`   |

## Where things are

| Folder          | Contents                                                                                    |
| --------------- | ------------------------------------------------------------------------------------------- |
| `packages/core` | All logic: compiling, log parsing, error explanations. No Electron or React                 |
| `packages/app`  | The desktop app: `main` (system access), `preload` (the bridge), `renderer` (the interface) |
| `packages/mcp`  | The server that will let Claude work on documents (Phase 2)                                 |
| `scripts`       | Helper programs for development                                                             |
| `samples`       | Sample documents                                                                            |
| `docs`          | [Decisions](docs/DECISIONS.md) and [findings](docs/FINDINGS.md)                             |

## Ubuntu 24: if the window does not open

Ubuntu 24 limits a kernel feature that Electron's sandbox uses. If `npm run dev` stops with
"The SUID sandbox helper binary was found, but is not configured correctly", do **not** start
the app with `--no-sandbox`: the sandbox is what keeps a malicious document away from your
files. Give the sandbox helper the permissions it asks for instead:

```sh
sudo chown root:root node_modules/electron/dist/chrome-sandbox
sudo chmod 4755 node_modules/electron/dist/chrome-sandbox
```

Repeat this whenever Electron is downloaded again.

## License

[MIT](LICENSE). Licenses of adapted code are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
