import { describe, expect, it } from 'vitest';
import { addEdit, findChanges, undoChanges, type AiChange } from './aiChange.ts';

let count = 0;
/** Replaces text as an assistant does. */
function edit(text: string, changes: AiChange[], oldText: string, newText: string) {
  const from = text.indexOf(oldText);
  const to = from + oldText.length;
  return {
    text: text.slice(0, from) + newText + text.slice(to),
    changes: addEdit(text, changes, { from, to, insert: newText }, () => `${++count}`),
  };
}
const shown = (changes: AiChange[]) => changes.map(({ oldText, newText }) => [oldText, newText]);

const TEXT = 'One two three.\n\nFour five six.\n\nSeven eight nine.\n';

describe('addEdit', () => {
  it('marks only the words that are different', () => {
    const { text, changes } = edit(TEXT, [], 'One two three.', 'One 2 three.');
    expect(shown(changes)).toEqual([['two', '2']]);
    expect(text.slice(changes[0]!.from)).toMatch(/^2 three/);
    expect(undoChanges(text, changes)).toBe(TEXT);
  });

  it('separates changes of different lines, and moves later ones', () => {
    let state = edit(TEXT, [], 'nine', 'ten');
    const all = 'One two three.\n\nFour five six.';
    state = edit(state.text, state.changes, all, 'One two and three.\n\nFour six.');
    expect(state.changes).toHaveLength(3);
    for (const { from, newText } of state.changes) {
      expect(state.text.startsWith(newText, from)).toBe(true);
    }
    expect(undoChanges(state.text, state.changes)).toBe(TEXT);
  });

  it('joins an edit with an earlier one at the same place', () => {
    let state = edit(TEXT, [], 'two', 'three words here');
    state = edit(state.text, state.changes, 'words', 'letters');
    expect(shown(state.changes)).toEqual([['two', 'three letters here']]);
    state = edit(state.text, state.changes, 'three letters here', 'two');
    expect(state.changes).toEqual([]);
  });

  it('marks text that was only added or removed', () => {
    let state = edit(TEXT, [], 'Four five six.\n\n', '');
    state = edit(state.text, state.changes, 'nine.', 'nine. Ten.');
    expect(state.changes).toHaveLength(2);
    expect(state.changes[0]).toMatchObject({ newText: '' });
    expect(state.changes[1]).toMatchObject({ oldText: '' });
    expect(undoChanges(state.text, state.changes)).toBe(TEXT);
  });
});

describe('findChanges', () => {
  const { text, changes } = edit(TEXT, [], 'five', '5');

  it('finds a change after text was added before it', () => {
    const [found] = findChanges(`New line.\n${text}`, changes);
    expect(found!.from).toBe(changes[0]!.from + 10);
  });

  it('finds the nearest place, also if the text beside it is different', () => {
    const twice = `${text}${text}`.replace('One', 'Uno');
    expect(findChanges(twice, changes)[0]!.from).toBe(changes[0]!.from);
    expect(findChanges(text.replace('six', '6'), changes)).toHaveLength(1);
  });

  it('leaves out what is gone', () => {
    expect(findChanges(TEXT, changes)).toEqual([]);
    expect(findChanges('', changes)).toEqual([]);
  });
});
