/**
 * Marks the passages that are in only one version of the document: a line at the side for whole
 * lines, and a line below for a part of a sentence. Text that the PDF does not show now is pale.
 */

import { RangeSetBuilder, StateField, type EditorState } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { findPassages } from '@reda/core/browser';
import { factsOf, setKnowledge } from './documentFacts.ts';

function drawVersions(state: EditorState): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const current = factsOf(state).versions?.current;
  for (const { version, from, to, isBlock } of findPassages(state.doc.toString())) {
    const attributes = {
      class: `${isBlock ? 'version-lines' : 'version-text'}${version === current ? '' : ' version-off'}`,
      title: `Only in ${version}`,
    };
    if (!isBlock) {
      builder.add(from, to, Decoration.mark({ attributes }));
      continue;
    }
    for (let line = state.doc.lineAt(from); ; line = state.doc.line(line.number + 1)) {
      builder.add(line.from, line.from, Decoration.line({ attributes }));
      if (line.to >= to) break;
    }
  }
  return builder.finish();
}

/** Draws the marks. */
export const versionMarks = StateField.define<DecorationSet>({
  create: drawVersions,
  update: (value, { docChanged, effects, state }) =>
    docChanged || effects.some((effect) => effect.is(setKnowledge)) ? drawVersions(state) : value,
  provide: (field) => EditorView.decorations.from(field),
});
