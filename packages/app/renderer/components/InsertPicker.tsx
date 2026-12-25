/**
 * The window to choose what a reference points to, or which source to cite.
 */

import { useMemo, useState } from 'react';
import {
  findDoi,
  searchSources,
  searchTargets,
  targetLabel,
  targetTitle,
  type BibliographyEntry,
  type PlacedTarget,
} from '@reda/core/browser';
import { drawFormula } from '../editor/visual/mathRendering.ts';
import { SearchDialog, type SearchRow } from './ui/searchDialog.tsx';

/** What the window offers. */
export type PickerContents =
  | { kind: 'reference'; targets: PlacedTarget[] }
  | { kind: 'citation'; sources: readonly BibliographyEntry[]; canAdd: boolean };

export type Picked =
  | { kind: 'target'; target: PlacedTarget }
  | { kind: 'source'; key: string }
  | { kind: 'doi'; doi: string };

interface InsertPickerProps {
  contents: PickerContents;
  onPick: (picked: Picked) => void;
  onClose: () => void;
}

interface Row extends SearchRow {
  picked: Picked;
}

/** Drawing thousands of rows would make typing slow, and nobody reads that many. */
const MAX_ROWS = 100;

/** Draws the equation, or its code if that is not possible. */
function Equation({ latex }: { latex: string }) {
  const html = useMemo(() => drawFormula(latex, false, {}), [latex]);
  return html ? <span dangerouslySetInnerHTML={{ __html: html }} /> : <code>{latex}</code>;
}

function rowsOf(contents: PickerContents, query: string): Row[] {
  if (contents.kind === 'reference') {
    return searchTargets(contents.targets, query).map((target) => {
      const title = targetTitle(target);
      return {
        id: `${target.file}:${target.labelAt}`,
        name: target.kind === 'equation' ? <Equation latex={title} /> : title,
        details: targetLabel(target),
        picked: { kind: 'target', target },
      };
    });
  }
  const doi = findDoi(query);
  if (doi && contents.canAdd) {
    const picked: Picked = { kind: 'doi', doi };
    return [{ id: doi, name: 'Look up this source and cite it', details: doi, picked }];
  }
  return searchSources(contents.sources, query).map(({ key, title, author, year }) => ({
    id: key,
    name: title || key,
    details: [author, year].filter(Boolean).join(', '),
    picked: { kind: 'source', key },
  }));
}

/** Shows the window above the rest of Reda. */
export function InsertPicker({ contents, onPick, onClose }: InsertPickerProps) {
  const [query, setQuery] = useState('');
  const all = useMemo(() => rowsOf(contents, query), [contents, query]);
  const isReference = contents.kind === 'reference';
  const isEmpty = isReference ? contents.targets.length === 0 : contents.sources.length === 0;

  return (
    <SearchDialog
      label={isReference ? 'Insert a reference' : 'Insert a citation'}
      placeholder={
        isReference ? 'Search by number, caption or heading' : 'Search by author or title'
      }
      query={query}
      onQuery={setQuery}
      rows={all.slice(0, MAX_ROWS)}
      empty={
        !isEmpty
          ? 'Nothing found.'
          : isReference
            ? 'There is no figure, table, equation or section to refer to yet.'
            : 'This document has no sources yet.'
      }
      footer={() =>
        !isReference &&
        contents.canAdd && (
          <p className="border-t px-3 py-2 text-xs text-muted-foreground">
            For a new source, paste its DOI, such as 10.1038/171737a0.
          </p>
        )
      }
      onPick={(row) => onPick(row.picked)}
      onClose={onClose}
    />
  );
}
