/** Tests that waiting changes stay when an answer to a note arrives beside or inside them. */

import { expect, it } from 'vitest';
import { addEdit, findChanges, followEdit, undoChanges } from './aiChange.ts';

const NOTE = '% Note by You\n% | Shorter\n';
const ANSWER = '% Answer by AI assistant\n% | Done\n';

it.each([
  ['above the note', 'One.\n\n', 'Zero.\n\n'],
  ['below it', 'three four', 'three'],
  ['around it', `One.\n\n${NOTE}`, `New.\n\n${NOTE}`],
])('keeps a change %s', (_, oldText, newText) => {
  const text = `One.\n\n${NOTE}two three four\n`;
  const from = text.indexOf(oldText);
  const edit = { from, to: from + oldText.length, insert: newText };
  const edited = text.replace(oldText, newText);
  let count = 0;
  const changes = addEdit(text, [], edit, () => String(count++));
  const at = edited.indexOf(NOTE) + NOTE.length;
  const next = edited.slice(0, at) + ANSWER + edited.slice(at);
  const followed = followEdit(edited, changes, { from: at, to: at, insert: ANSWER });
  expect(findChanges(next, followed)).toEqual(followed);
  expect(followed).toHaveLength(changes.length);
  expect(undoChanges(next, followed).replace(ANSWER, '')).toBe(text);
});
