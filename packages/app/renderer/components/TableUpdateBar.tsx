/** The bar that offers to update a table, because its data file has changed. */

import type { CellChange } from '@reda/core/browser';
import { Button } from './ui/button.tsx';

const SHOWN = 5;

/** A table with a newer file. */
export interface TableUpdate {
  path: string;
  /** Null if the columns of the file do not fit the table anymore. */
  cells: CellChange[] | null;
}

interface TableUpdateBarProps {
  update: TableUpdate;
  onDecide: (isUpdated: boolean) => void;
}

const describe = ({ row, column, before, after }: CellChange) => {
  if (before === null) return `New row ${row}: ${after}`;
  if (after === null) return `Row ${row} is gone: ${before}`;
  return `Row ${row}, ${column}: ${before || 'empty'} → ${after || 'empty'}`;
};

/** Shows the bar with the first cells that would change. */
export function TableUpdateBar({ update: { path, cells }, onDecide }: TableUpdateBarProps) {
  return (
    <div
      role="region"
      aria-label="Table update"
      className="flex shrink-0 flex-wrap items-start gap-2 border-b bg-banner px-3 py-1.5"
    >
      <div className="min-w-0 flex-1 text-banner-foreground">
        {cells
          ? `${path} has changed. This would change in the table:`
          : `${path} has other columns now, so its table cannot be updated. Insert it again.`}
        {cells && (
          <ul className="mt-1 text-xs">
            {cells.slice(0, SHOWN).map((cell, index) => (
              <li key={index} className="truncate">
                {describe(cell)}
              </li>
            ))}
            {cells.length > SHOWN && <li>and {cells.length - SHOWN} more</li>}
          </ul>
        )}
      </div>
      {cells && (
        <Button size="sm" onClick={() => onDecide(true)}>
          Update table
        </Button>
      )}
      <Button size="sm" variant="outline" onClick={() => onDecide(false)}>
        Keep as it is
      </Button>
    </div>
  );
}
