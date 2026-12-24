/**
 * The window that turns a data file into a table or a plot.
 */

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { DataFile, PlotOptions } from '@reda/core/browser';
import { Button } from './ui/button.tsx';
import { PlotPreview } from './PlotPreview.tsx';

const FIELD = 'min-w-0 rounded-xs border border-input bg-background px-2 py-1';
/** A longer table does not fit on a page. */
const LONG_TABLE = 40;
const MAX_TABLE = 300;
const SHOWN_ROWS = 6;

/** What to insert. The path of the file is not known before it is in the project. */
export type DataChoice = { kind: 'table' } | { kind: 'plot'; options: Omit<PlotOptions, 'path'> };

interface DataDialogProps {
  name: string;
  data: DataFile;
  onInsert: (choice: DataChoice) => Promise<void>;
  onClose: () => void;
}

/** Shows the window. */
export function DataDialog({ name, data, onInsert, onClose }: DataDialogProps) {
  const { columns, cells, rowCount } = data;
  const canPlot = columns.length >= 2;
  const canBeTable = rowCount <= MAX_TABLE;
  const dialog = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<'table' | 'plot'>(canPlot ? 'plot' : 'table');
  const [x, setX] = useState(columns[0]?.index ?? 0);
  const [ys, setYs] = useState([columns[1]?.index ?? 0]);
  /** Null as long as the user has not typed one, so that they follow the columns. */
  const [xLabel, setXLabel] = useState<string | null>(null);
  const [yLabel, setYLabel] = useState<string | null>(null);
  const [style, setStyle] = useState<PlotOptions['style']>('line');
  const [caption, setCaption] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const xColumn = columns.find(({ index }) => index === x);
  const yColumns = columns.filter(({ index }) => ys.includes(index));
  const options = {
    x,
    ys: yColumns.map(({ index }) => index),
    xLabel: xLabel ?? xColumn?.name ?? '',
    yLabel: yLabel ?? (yColumns.length === 1 ? yColumns[0]!.name : ''),
    style,
    caption,
  };
  const isReady = kind === 'table' ? canBeTable : yColumns.length > 0;

  const insert = async () => {
    setIsBusy(true);
    setError(null);
    try {
      await onInsert(kind === 'table' ? { kind } : { kind, options });
      dialog.current?.close();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setIsBusy(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="data-title"
      onClose={onClose}
      className="m-auto max-h-[92vh] w-[min(40rem,92vw)] overflow-y-auto rounded-md border bg-background p-5 text-foreground backdrop:bg-black/40"
    >
      <div className="flex items-start justify-between">
        <h2 id="data-title" className="min-w-0 truncate text-lg font-semibold">
          {name}
        </h2>
        <Button variant="ghost" size="icon" title="Close" onClick={() => dialog.current?.close()}>
          <X />
        </Button>
      </div>
      <p className="text-muted-foreground">
        {rowCount} rows, {cells[0]!.length} columns
      </p>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!isBusy && isReady) void insert();
        }}
      >
        <div role="group" aria-label="Insert as" className="mt-3 flex">
          {(['table', 'plot'] as const).map((choice) => (
            <button
              key={choice}
              type="button"
              aria-pressed={kind === choice}
              disabled={choice === 'plot' && !canPlot}
              onClick={() => setKind(choice)}
              className="border border-input px-4 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            >
              {choice === 'table' ? 'Table' : 'Plot'}
            </button>
          ))}
        </div>
        {!canPlot && (
          <p className="mt-2 text-muted-foreground">
            A plot needs at least two columns that only have numbers.
          </p>
        )}

        {kind === 'table' ? (
          <>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full border-y text-left">
                <tbody>
                  {cells.slice(0, SHOWN_ROWS + 1).map((row, index) => (
                    <tr key={index} className={index === 0 && data.hasNames ? 'border-b' : ''}>
                      {row.map((cell, column) => (
                        <td key={column} className="px-2 py-0.5 whitespace-nowrap">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rowCount > LONG_TABLE && (
              <p className="mt-2 text-banner-foreground">
                {canBeTable
                  ? 'This table is probably longer than a page.'
                  : `A table can have at most ${MAX_TABLE} rows. Make a plot, or shorten the file.`}
              </p>
            )}
          </>
        ) : (
          xColumn && (
            <>
              <div className="mt-3 grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2">
                <label htmlFor="plot-x">Horizontal</label>
                <select
                  id="plot-x"
                  value={x}
                  onChange={({ target }) => setX(Number(target.value))}
                  className={FIELD}
                >
                  {columns.map(({ index, name: column }) => (
                    <option key={index} value={index}>
                      {column}
                    </option>
                  ))}
                </select>
                <span>Vertical</span>
                <div
                  role="group"
                  aria-label="Vertical"
                  className="flex max-h-24 flex-wrap gap-x-4 gap-y-1 overflow-y-auto"
                >
                  {columns.map(({ index, name: column }) => (
                    <label key={index} className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={ys.includes(index)}
                        onChange={({ target }) =>
                          setYs((chosen) =>
                            target.checked
                              ? [...chosen, index]
                              : chosen.filter((other) => other !== index),
                          )
                        }
                      />
                      {column}
                    </label>
                  ))}
                </div>
                <label htmlFor="plot-x-label">Horizontal label</label>
                <input
                  id="plot-x-label"
                  value={options.xLabel}
                  placeholder="Time (s)"
                  onChange={({ target }) => setXLabel(target.value)}
                  className={FIELD}
                />
                <label htmlFor="plot-y-label">Vertical label</label>
                <input
                  id="plot-y-label"
                  value={options.yLabel}
                  placeholder="Speed (m/s)"
                  onChange={({ target }) => setYLabel(target.value)}
                  className={FIELD}
                />
                <label htmlFor="plot-style">Show as</label>
                <select
                  id="plot-style"
                  value={style}
                  onChange={({ target }) => setStyle(target.value as PlotOptions['style'])}
                  className={FIELD}
                >
                  <option value="line">Line</option>
                  <option value="points">Points</option>
                  <option value="both">Line and points</option>
                </select>
                <label htmlFor="plot-caption">Caption</label>
                <input
                  id="plot-caption"
                  value={caption}
                  onChange={({ target }) => setCaption(target.value)}
                  className={FIELD}
                />
              </div>
              <div className="mt-3">
                {yColumns.length > 0 ? (
                  <PlotPreview x={xColumn} ys={yColumns} options={options} />
                ) : (
                  <p className="text-muted-foreground">Choose a column for the vertical axis.</p>
                )}
              </div>
            </>
          )
        )}

        <p className="mt-3 text-xs text-muted-foreground">
          A file from outside the project is copied to the folder data. Change the file in the
          project to change the {kind}.
        </p>
        {error && (
          <p role="alert" className="mt-3 text-destructive">
            {error}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" onClick={() => dialog.current?.close()}>
            Cancel
          </Button>
          <Button type="submit" disabled={!isReady || isBusy}>
            Insert
          </Button>
        </div>
      </form>
    </dialog>
  );
}
