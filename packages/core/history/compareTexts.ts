/**
 * Finds the words that were added and removed between two versions of a text.
 *
 * Git compares whole lines, but a paragraph in LaTeX often is one long line. So the lines are
 * compared first, which is fast, and then the words inside the lines that differ.
 */

import { diffArrays } from 'diff';

/** A piece of text that both versions have, or only one of them. */
export interface DiffPart {
  kind: 'same' | 'added' | 'removed';
  text: string;
}

/** Neighbouring lines that differ. Each passage can be restored on its own. */
export interface Passage {
  /** The first line in the new text, counted from 1. */
  line: number;
  /** The place in the new text. */
  from: number;
  to: number;
  oldText: string;
  newText: string;
  /** The same lines, word by word. */
  parts: DiffPart[];
}

/**
 * Limits for the number of differences. Two completely different texts would take minutes to
 * compare; above the limit they count as replaced as a whole.
 */
const MAX_LINE_EDITS = 3000;
const MAX_WORD_EDITS = 1500;

/** A LaTeX command, a word or number, white space, or one other character. */
const TOKENS = /\\(?:[a-zA-Z@]+\*?|.)|[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}]+)*|\s+|./gsu;
/** A line with its line break; the last line may have none. */
const LINES = /[^\n]*\n|[^\n]+$/g;

/** Text that was replaced, or `same` text between two replacements. */
type Step = { same: string } | { old: string; new: string };

/** Compares two lists and joins what was removed and added at the same place. */
function compareLists(before: string[], now: string[], maxEditLength: number): Step[] {
  // The library returns nothing when there are too many differences.
  const changes = diffArrays(before, now, { maxEditLength });
  if (!changes) return [{ old: before.join(''), new: now.join('') }];

  const steps: Step[] = [];
  for (const { value, added, removed } of changes) {
    const text = value.join('');
    if (!added && !removed) {
      steps.push({ same: text });
      continue;
    }
    let step = steps.at(-1);
    if (!step || 'same' in step) steps.push((step = { old: '', new: '' }));
    if (added) step.new += text;
    else step.old += text;
  }
  return steps;
}

/** Compares the words of a passage. */
export function compareWords(before: string, now: string): DiffPart[] {
  const steps = compareLists(before.match(TOKENS) ?? [], now.match(TOKENS) ?? [], MAX_WORD_EDITS);
  // When several words in a row were replaced, only the spaces between them are the same.
  // Showing the words as one replacement is easier to read.
  const joined: Step[] = [];
  for (const [index, step] of steps.entries()) {
    const last = joined.at(-1);
    if (last && 'old' in last) {
      if ('old' in step) {
        last.old += step.old;
        last.new += step.new;
        continue;
      }
      if (index < steps.length - 1 && step.same.trim() === '') {
        last.old += step.same;
        last.new += step.same;
        continue;
      }
    }
    joined.push({ ...step });
  }
  return joined
    .flatMap((step): DiffPart[] =>
      'same' in step
        ? [{ kind: 'same', text: step.same }]
        : [
            { kind: 'removed', text: step.old },
            { kind: 'added', text: step.new },
          ],
    )
    .filter(({ text }) => text !== '');
}

/** Returns the passages that differ, from top to bottom. */
export function compareTexts(before: string, now: string): Passage[] {
  const passages: Passage[] = [];
  let position = 0;
  let line = 1;
  for (const step of compareLists(
    before.match(LINES) ?? [],
    now.match(LINES) ?? [],
    MAX_LINE_EDITS,
  )) {
    const text = 'same' in step ? step.same : step.new;
    if (!('same' in step)) {
      passages.push({
        line,
        from: position,
        to: position + text.length,
        oldText: step.old,
        newText: step.new,
        parts: compareWords(step.old, step.new),
      });
    }
    position += text.length;
    line += text.split('\n').length - 1;
  }
  return passages;
}
