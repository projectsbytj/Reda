# How to release a version

GitHub builds the installers, because one computer cannot build them for both systems. The result is
a draft that only you can see. Nothing reaches users until you publish it.

## Before the first release

- The repository must be public. Installed copies look for updates without signing in, which does not
  work with a private repository.

## Steps

1. Change `version` in the four `package.json` files (the main folder and `packages/*`), in the
   `@reda/core` entries of `packages/app` and `packages/mcp`, and in `packages/mcp/manifest.json`. Use
   `0.1.1` for fixes and `0.2.0` for new features. Then run `npm install`, which updates
   `package-lock.json`.
2. Write what is new in `docs/RELEASE_NOTES.md`, with the right file names. It becomes the text of the
   release. Then run `npm run check` and `npm run test:app`.
3. Commit and push. Wait until the "Check" run on the Actions page of the repository is green.
4. Tag the version and push the tag:

   ```sh
   git tag v0.1.0
   git push origin v0.1.0
   ```

5. The "Release" run tests everything again, builds the installers and creates a draft on the Releases
   page. It has the Windows installer, the `.deb`, and files that tell installed copies about the new
   version (`latest.yml`, `latest-linux.yml` and `.blockmap`). Keep all of them.
6. Download the installers from the draft and try them.
7. Read the text of the draft once more, and click **Publish release**. Installed copies find it at their
   next start.

A published version cannot be taken back from people who already have it. If something is wrong,
release a new version with a higher number.

## The Windows warning

Reda has no code signature, so Windows shows "Windows protected your PC" when someone runs the
downloaded installer. They have to click "More info" and "Run anyway".

A signature costs money. For one person in the USA or Canada, Azure Artifact Signing is the cheapest
way, for about $10 per month. The warning then disappears after enough people have installed Reda. To
add it, see "Azure Artifact Signing" in the electron-builder manual, remove `signExecutable: false` from
`packages/app/electron-builder.yml`, and store the keys as secrets of the repository, never in a file.
