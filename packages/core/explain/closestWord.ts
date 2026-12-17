/**
 * Finds the closest known word to a misspelled one, for "Did you mean ...?".
 */

/**
 * Counts the typing mistakes between two words: a missing, extra or wrong letter, or two
 * neighbouring letters swapped, each count as one.
 *
 * This is the "optimal string alignment" edit distance.
 */
export function editDistance(a: string, b: string): number {
  // rows[i][j] = mistakes between the first i letters of a and the first j letters of b.
  const rows: number[][] = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const wrongLetter = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(
        rows[i - 1]![j]! + 1,
        row[j - 1]! + 1,
        rows[i - 1]![j - 1]! + wrongLetter,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, rows[i - 2]![j - 2]! + 1);
      }
      row.push(best);
    }
    rows.push(row);
  }
  return rows[a.length]![b.length]!;
}

/**
 * Returns the candidate closest to `word`, or null when nothing is close enough.
 *
 * A wrong suggestion is worse than none, so short words allow fewer mistakes.
 */
export function closestWord(word: string, candidates: readonly string[]): string | null {
  const allowed = word.length <= 3 ? 1 : word.length <= 7 ? 2 : 3;
  let best: string | null = null;
  let bestScore = Infinity;
  for (const candidate of candidates) {
    if (Math.abs(candidate.length - word.length) > allowed) continue;
    const distance = editDistance(word, candidate);
    if (distance === 0 || distance > allowed || distance >= candidate.length) continue;
    // People rarely get the first letter wrong, so prefer words that share it.
    const score = distance + (candidate[0] === word[0] ? 0 : 0.5);
    if (score < bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}
