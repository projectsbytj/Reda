/**
 * Changes by an AI assistant that the user has not decided about yet.
 *
 * The text of a change is saved together with some text around it. So it is found again when
 * lines were added above it, also by a program that knows nothing about Reda. A change that
 * is not there anymore counts as decided.
 */

import { compareTexts, compareWords, type DiffPart } from '../history/compareTexts.ts';
import type { Range } from '../latex/scanLatex.ts';

export interface AiChange {
  id: string;
  /** Where the new text starts. */
  from: number;
  /** What was there before; empty if the assistant only added something. */
  oldText: string;
  /** What is there now; empty if the assistant only removed something. */
  newText: string;
  /** The text around it, to find it again. */
  before: string;
  after: string;
}

/** A file with changes to decide about. */
export interface ReviewedFile {
  /** Path relative to the project folder, with "/" on every system. */
  file: string;
  /** True if the assistant created it. That is one change, and `changes` is empty. */
  isNew: boolean;
  changes: AiChange[];
}

/** Enough to tell apart most places; the nearest one counts if there are several. */
const CONTEXT = 40;

export const endOf = (change: AiChange) => change.from + change.newText.length;

/** Fills in the text around a change, for its place of now. */
export function placeChange(text: string, change: Omit<AiChange, 'before' | 'after'>): AiChange {
  const end = change.from + change.newText.length;
  return {
    ...change,
    before: text.slice(Math.max(0, change.from - CONTEXT), change.from),
    after: text.slice(end, end + CONTEXT),
  };
}

/** Finds the place of a change that is nearest to the old one; null if it is gone. */
function findPlace(text: string, { from, newText, before, after }: AiChange): number | null {
  // At its old place, a few letters on one side are enough.
  const start = text.slice(0, from);
  const isBeside =
    (before !== '' && start.endsWith(before.slice(-10))) ||
    (after !== '' && text.startsWith(after.slice(0, 10), from + newText.length));
  if (from <= text.length && text.startsWith(newText, from) && isBeside) return from;
  const search = (code: string, offset: number) => {
    let best: number | null = null;
    if (code === '') return best;
    for (let at = text.indexOf(code); at !== -1; at = text.indexOf(code, at + 1)) {
      const place = at + offset;
      if (best === null || Math.abs(place - from) < Math.abs(best - from)) best = place;
    }
    return best;
  };
  // One side is enough, because the text on the other side can have been edited.
  return (
    search(before + newText + after, before.length) ??
    search(before.slice(-20) + newText, Math.min(before.length, 20)) ??
    search(newText + after.slice(0, 20), 0)
  );
}

/** Finds the changes in a text of now, in the order of the text. */
export function findChanges(text: string, changes: readonly AiChange[]): AiChange[] {
  const placed = changes
    .flatMap((change) => {
      const from = findPlace(text, change);
      return from === null ? [] : [placeChange(text, { ...change, from })];
    })
    .sort((a, b) => a.from - b.from);
  // Two changes at one place cannot be told apart, so only the first one stays.
  let end = -1;
  return placed.filter((change) => {
    if (change.from < end || (change.from === end && change.newText === '')) return false;
    end = endOf(change);
    return true;
  });
}

/** Returns a part of a text as it was before the changes in it. */
function withoutChanges(text: string, range: Range, changes: readonly AiChange[]): string {
  let result = '';
  let at = range.from;
  for (const change of changes) {
    result += text.slice(at, change.from) + change.oldText;
    at = endOf(change);
  }
  return result + text.slice(at, range.to);
}

/** Removes from both texts what is the same at their start and end, in whole words. */
function trim(before: string, now: string): { start: number; oldText: string; newText: string } {
  const parts = compareWords(before, now);
  const isSame = (part: DiffPart | undefined) => part?.kind === 'same';
  const start = isSame(parts[0]) ? parts[0]!.text.length : 0;
  const end = parts.length > 1 && isSame(parts.at(-1)) ? parts.at(-1)!.text.length : 0;
  return {
    start,
    oldText: before.slice(start, before.length - end),
    newText: now.slice(start, now.length - end),
  };
}

/**
 * Adds an edit by an assistant.
 *
 * An edit in a place that the assistant has changed before is joined with that change, so
 * that undoing it brings back the text of the user.
 *
 * @param text The text before the edit.
 * @param changes The changes in that text, as findChanges returns them.
 * @param createId Makes a new name for a change.
 * @returns All changes in the text after the edit.
 */
export function addEdit(
  text: string,
  changes: readonly AiChange[],
  edit: Range & { insert: string },
  createId: () => string,
): AiChange[] {
  const touched = changes.filter((change) => change.from <= edit.to && endOf(change) >= edit.from);
  const region = {
    from: Math.min(edit.from, ...touched.map(({ from }) => from)),
    to: Math.max(edit.to, ...touched.map(endOf)),
  };
  const before = withoutChanges(text, region, touched);
  const now = text.slice(region.from, edit.from) + edit.insert + text.slice(edit.to, region.to);
  const after = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);

  const added = compareTexts(before, now).map(({ from, oldText, newText }) => {
    const { start, ...texts } = trim(oldText, newText);
    return { id: createId(), from: region.from + from + start, ...texts };
  });
  const shift = edit.insert.length - (edit.to - edit.from);
  const others = changes
    .filter((change) => !touched.includes(change))
    .map((change) => (change.from >= edit.to ? { ...change, from: change.from + shift } : change));
  return [...others, ...added]
    .sort((a, b) => a.from - b.from)
    .map((change) => placeChange(after, change));
}

/**
 * Moves the changes along with an edit that is not one of them, such as an answer to a note.
 *
 * @param text The text before the edit.
 * @param changes The changes in that text, as findChanges returns them.
 */
export function followEdit(
  text: string,
  changes: readonly AiChange[],
  edit: Range & { insert: string },
): AiChange[] {
  const after = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
  const shift = edit.insert.length - (edit.to - edit.from);
  return changes.map((change) => {
    if (edit.to <= change.from) return placeChange(after, { ...change, from: change.from + shift });
    if (edit.from >= endOf(change)) return placeChange(after, change);
    const from = Math.min(change.from, edit.from);
    const to = Math.max(endOf(change), edit.to) + shift;
    return placeChange(after, { ...change, from, newText: after.slice(from, to) });
  });
}

/** Returns the text without any of the changes. */
export function undoChanges(text: string, changes: readonly AiChange[]): string {
  return withoutChanges(text, { from: 0, to: text.length }, changes);
}
