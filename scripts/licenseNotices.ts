/**
 * Collects the license texts of the libraries that a build puts into its output.
 *
 * The licenses require their text to travel with the code. The build knows exactly which
 * libraries ended up in the files, so the list cannot be forgotten when one is added.
 */

import fs from 'node:fs';
import path from 'node:path';

/** Libraries whose package has no license file. Their text is in THIRD_PARTY_NOTICES.md. */
const WRITTEN_BY_HAND = ['lazy-val', 'clean-git-ref', 'diff3', 'minimisted'];

/**
 * Finds the libraries that these source files belong to.
 *
 * @param moduleIds Paths of source files, as Vite reports them.
 * @returns The folder of each library, by name.
 */
export function librariesOf(moduleIds: Iterable<string>): Map<string, string> {
  const libraries = new Map<string, string>();
  for (const id of moduleIds) {
    const found = /^(?:\0)?(.*[\\/]node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+))[\\/]/.exec(id);
    if (found) libraries.set(found[2]!.replace('\\', '/'), found[1]!);
  }
  return new Map([...libraries].sort(([a], [b]) => a.localeCompare(b)));
}

/** Returns the license texts of these libraries, one after the other. */
export function licenseTexts(libraries: ReadonlyMap<string, string>): string {
  return [...libraries]
    .map(([name, folder]) => {
      const files = fs.readdirSync(folder).filter((file) => /^(licen[cs]e|.*notice)/i.test(file));
      if (files.length === 0 && WRITTEN_BY_HAND.includes(name)) {
        return `# ${name}\n\nSee THIRD_PARTY_NOTICES.md.`;
      }
      if (files.length === 0) throw new Error(`${name} has no license file; add its text by hand.`);
      const texts = files.map((file) => fs.readFileSync(path.join(folder, file), 'utf8').trim());
      return `# ${name}\n\n${texts.join('\n\n')}`;
    })
    .join('\n\n');
}
