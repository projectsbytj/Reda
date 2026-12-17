# Reda

An open-source desktop LaTeX editor with the compiler built in, for Windows and Ubuntu.
The name is Swedish for "order, clarity".

**Status:** early development (v0.1). You can open a folder, edit LaTeX with a PDF preview beside
it, get errors explained in plain English, and let an AI assistant work on your documents. The
visual editor comes next.

## What it does

- Compiles 3 seconds after you stop typing, or at once with Ctrl+S. Both also save the file.
- Explains common LaTeX errors, jumps to the right line and fixes some of them with one click.
- Keeps the last good PDF on screen while there are errors.
- Downloads LaTeX packages the first time a document uses them. After that it works offline.

Your documents stay ordinary `.tex` files. Build files go in a hidden `.build` folder next to them.

## AI assistants

Reda includes an [MCP](https://modelcontextprotocol.io) server. MCP is an open standard, so any AI
app that can start a local MCP server can use it, not only Claude. The assistant can list, read,
edit, create and compile LaTeX files in the folder that is open in Reda, and look at the pages of the
PDF. You see its edits in the open window at once.

Click the gear at the top right of Reda and follow the steps for Claude Desktop, or copy the
settings into another AI app. What an assistant reads is sent to the company behind it, unless the
AI runs on your own computer.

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

If PowerShell says that running scripts is disabled on this system, type `npm.cmd` instead of `npm`,
for example `npm.cmd run dev`. Or allow scripts for your own account, once:
`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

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
| `packages/mcp`  | The MCP server that lets AI assistants work on documents                                    |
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
