/**
 * Watches a project folder for changes made by any program.
 */

import path from 'node:path';
import { watch } from 'chokidar';

/** Files that can change the PDF: LaTeX files, images and data for plots and tables. */
const WATCHED = /\.(?:tex|bib|sty|cls|png|jpe?g|pdf|eps|csv|dat|txt)$/i;
/** Several files often change together, for example with Git; report them once. */
const COLLECT_MS = 200;

/**
 * Calls `onChange` with the full paths of files that were added, changed or deleted.
 *
 * @returns A function that stops watching.
 */
export function watchProject(root: string, onChange: (files: string[]) => void): () => void {
  const changed = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const watcher = watch(root, {
    ignoreInitial: true,
    // Skip the same folders as the file list. The build folder is the important one: it
    // changes on every compile, and reacting to that would compile forever.
    ignored: (file, stats) => {
      const name = path.basename(file);
      if (file !== root && (name.startsWith('.') || name === 'node_modules')) return true;
      return stats?.isFile() === true && !WATCHED.test(name);
    },
    depth: 8,
    // Many programs save by deleting the file and creating it again; report one change.
    atomic: true,
    // Wait until a large file is completely written.
    awaitWriteFinish: { stabilityThreshold: 150, pollInterval: 50 },
  });

  watcher.on('all', (event, file) => {
    if (event === 'addDir' || event === 'unlinkDir') return;
    changed.add(file);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const files = [...changed];
      changed.clear();
      onChange(files);
    }, COLLECT_MS);
  });
  // For example a folder without permission. Reda works without watching it.
  watcher.on('error', (error) => console.error('Watching the project folder', error));

  return () => {
    clearTimeout(timer);
    void watcher.close();
  };
}
