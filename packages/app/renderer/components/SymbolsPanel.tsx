/**
 * The list of symbols: every symbol of the equations with its meaning and its unit. The panel
 * writes each change into the table in the document at once.
 */

import { Plus, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  cellsOf,
  showCell,
  showUnit,
  symbolName,
  writeMeaning,
  writeSymbol,
  writeUnitCell,
  type DocumentSymbol,
  type SymbolCells,
  type SymbolChange,
  type SymbolOverview,
} from '@reda/core/browser';
import { drawFormula } from '../editor/visual/mathRendering.ts';
import type { SymbolDrawing } from '../state/useSymbols.ts';
import { Button } from './ui/button.tsx';

interface SymbolsPanelProps {
  overview: SymbolOverview;
  drawing: SymbolDrawing | null;
  /** Writes a new list into the document. */
  onCreate: () => void;
  onChange: (change: SymbolChange) => void;
  /** Goes to a place in the text. */
  onShow: (place: DocumentSymbol) => void;
  onClose: () => void;
}

const CONTROL =
  'h-7 min-w-0 rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

/** A symbol as in the PDF, or its code if that is not possible. */
function DrawnSymbol({ code, drawing }: { code: string; drawing: SymbolDrawing }) {
  const formula = code.replace(/^\$([^$]*)\$$/, '$1');
  const isFormula = formula !== code || /\\/.test(code);
  const html = useMemo(
    () => (isFormula ? drawFormula(formula, false, drawing.macros) : null),
    [drawing.macros, formula, isFormula],
  );
  return html ? <span dangerouslySetInnerHTML={{ __html: html }} /> : <span>{code}</span>;
}

interface FieldsProps {
  /** The symbol as plain text, for people who cannot see the drawing. */
  name: string;
  cells: SymbolCells;
  drawing: SymbolDrawing;
  hasUnits: boolean;
  onMeaning: (code: string) => void;
  onUnit: (code: string) => void;
}

/** The fields for the meaning and the unit. They are used when they are left. */
function Fields({ name, cells, drawing, hasUnits, onMeaning, onUnit }: FieldsProps) {
  const field = (
    label: string,
    value: string,
    className: string,
    onType: (typed: string) => void,
  ) => (
    <input
      // A change in the table shows the new text here.
      key={`${label}:${value}`}
      aria-label={`${label} of ${name}`}
      placeholder={label}
      defaultValue={value}
      disabled={label === 'Unit' && !hasUnits}
      data-empty={value === '' ? label : undefined}
      className={`${CONTROL} ${className}`}
      onBlur={({ target }) => {
        if (target.value.trim() !== value) onType(target.value);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
    />
  );
  return (
    <>
      {field('Meaning', showCell(cells.meaning), 'flex-1 basis-32', (typed) =>
        onMeaning(writeMeaning(typed, cells.meaning, drawing.fonts)),
      )}
      {field('Unit', showUnit(cells.unit), 'w-20', (typed) =>
        onUnit(writeUnitCell(typed, drawing.hasUnits, drawing.fonts)),
      )}
    </>
  );
}

/** The symbol in front of a row, which leads to its first use. */
function SymbolButton({
  code,
  name,
  use,
  drawing,
  onShow,
}: {
  code: string;
  name: string;
  use: DocumentSymbol | null;
  drawing: SymbolDrawing;
  onShow: SymbolsPanelProps['onShow'];
}) {
  return (
    <button
      type="button"
      disabled={use === null}
      title={use ? 'Go to its first use' : undefined}
      aria-label={use ? `Go to the first use of ${name}` : name}
      onClick={() => use && onShow(use)}
      className="flex min-h-7 w-16 shrink-0 items-center overflow-hidden px-1 text-left outline-none enabled:hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
    >
      <DrawnSymbol code={code} drawing={drawing} />
    </button>
  );
}

/** The fields for a symbol that is not in the equations, or that Reda did not find. */
function OwnSymbol({
  drawing,
  onAdd,
}: {
  drawing: SymbolDrawing;
  onAdd: (cells: SymbolCells) => void;
}) {
  const [symbol, setSymbol] = useState('');
  const [meaning, setMeaning] = useState('');
  const [unit, setUnit] = useState('');
  return (
    <form
      className="mt-2 flex items-center gap-1.5 border-t pt-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (symbol.trim() === '') return;
        onAdd({
          symbol: writeSymbol(symbol, drawing.fonts),
          meaning: writeMeaning(meaning, '', drawing.fonts),
          unit: writeUnitCell(unit, drawing.hasUnits, drawing.fonts),
        });
        setSymbol('');
        setMeaning('');
        setUnit('');
      }}
    >
      <input
        aria-label="Another symbol"
        placeholder="\alpha"
        title="Another symbol, as LaTeX code"
        value={symbol}
        onChange={({ target }) => setSymbol(target.value)}
        className={`${CONTROL} w-16 font-mono`}
      />
      <input
        aria-label="Meaning of the other symbol"
        placeholder="Another symbol"
        value={meaning}
        onChange={({ target }) => setMeaning(target.value)}
        className={`${CONTROL} flex-1 basis-32`}
      />
      <input
        aria-label="Unit of the other symbol"
        placeholder="N/mm^2"
        value={unit}
        onChange={({ target }) => setUnit(target.value)}
        className={`${CONTROL} w-20`}
      />
      <Button type="submit" size="sm" variant="outline" disabled={symbol.trim() === ''}>
        Add
      </Button>
    </form>
  );
}

/** Shows the panel. */
export function SymbolsPanel({ overview, drawing, onCreate, ...actions }: SymbolsPanelProps) {
  const { onChange, onShow, onClose } = actions;
  const { list, listed, missing, known } = overview;
  const panel = useRef<HTMLElement>(null);
  /** True from the click on the button until the new list is on screen. */
  const isCreating = useRef(false);
  const hasList = list !== null;
  useEffect(() => {
    if (!hasList || !isCreating.current) return;
    isCreating.current = false;
    panel.current?.querySelector<HTMLInputElement>('input[data-empty=Meaning]')?.focus();
  }, [hasList]);
  if (!drawing) return null;

  const isReadable = list !== null && list.tables.length > 0;
  const hasUnits = list?.hasUnits ?? true;
  const add = (rows: readonly SymbolCells[]) => onChange({ kind: 'add', rows });
  return (
    <section
      ref={panel}
      aria-label="Symbol list"
      className="max-h-[55%] shrink-0 overflow-y-auto border-b bg-muted/40 px-3 py-2"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <div className="mb-2 flex items-center gap-2">
        <h2 className="text-sm font-semibold">Symbol list</h2>
        <Button
          variant="ghost"
          size="icon"
          className="ml-auto h-6"
          title="Close (Escape)"
          aria-label="Close"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>

      {!list && (
        <>
          <p className="text-xs text-muted-foreground">
            {missing.length === 0
              ? 'The equations of this document have no symbols yet. You can also start with an empty list.'
              : `The equations have ${missing.length === 1 ? '1 symbol' : `${missing.length} symbols`}. Add the list to the document, then write what they mean.`}
          </p>
          {missing.length > 0 && (
            <ul aria-label="Symbols of the equations" className="my-2 flex flex-wrap gap-1.5">
              {missing.map((symbol) => (
                <li key={symbol.key} className="border bg-background px-1.5 py-0.5">
                  <DrawnSymbol code={`$${symbol.code}$`} drawing={drawing} />
                </li>
              ))}
            </ul>
          )}
          <Button
            size="sm"
            className="mt-2"
            onClick={() => {
              isCreating.current = true;
              onCreate();
            }}
          >
            Add the list to the document
          </Button>
        </>
      )}
      {list && !isReadable && (
        <p className="text-xs text-muted-foreground">
          The table of the symbol list in {list.file} has code that Reda cannot change here. Edit it
          in the text.
        </p>
      )}

      {isReadable && (
        <>
          <ul aria-label="Symbols in the list">
            {listed.map(({ row, use, isGone }) => {
              const name = row.keys.map(symbolName).join(', ') || row.symbol || 'a row';
              return (
                <li key={row.id} className="flex items-center gap-1.5 py-0.5">
                  <SymbolButton code={row.symbol} {...{ name, use, drawing, onShow }} />
                  <Fields
                    {...{ name, drawing, hasUnits }}
                    cells={row}
                    onMeaning={(meaning) => onChange({ kind: 'set', id: row.id, meaning })}
                    onUnit={(unit) => onChange({ kind: 'set', id: row.id, unit })}
                  />
                  {isGone && (
                    <span className="w-28 shrink-0 text-xs text-muted-foreground">
                      not in the document any more
                    </span>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    title={use ? 'Leave this symbol out of the list' : 'Remove this row'}
                    aria-label={use ? `Leave out ${name}` : `Remove ${name}`}
                    onClick={() =>
                      onChange({ kind: 'remove', id: row.id, isLeftOut: use !== null })
                    }
                  >
                    <X />
                  </Button>
                </li>
              );
            })}
          </ul>

          {missing.length > 0 && (
            <section aria-label="Not in the list yet" className="mt-2 border-t pt-2">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-semibold">Not in the list yet</h3>
                {missing.length > 1 && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="ml-auto h-6"
                    onClick={() => add(missing.map((symbol) => cellsOf(symbol, known)))}
                  >
                    Add all {missing.length}
                  </Button>
                )}
              </div>
              <ul>
                {missing.map((symbol) => {
                  const cells = cellsOf(symbol, known);
                  const name = symbolName(symbol.key);
                  return (
                    <li key={symbol.key} className="flex items-center gap-1.5 py-0.5">
                      <SymbolButton
                        code={cells.symbol}
                        use={symbol}
                        {...{ name, drawing, onShow }}
                      />
                      <Fields
                        {...{ name, drawing, hasUnits, cells }}
                        onMeaning={(meaning) => add([{ ...cells, meaning }])}
                        onUnit={(unit) => add([{ ...cells, unit }])}
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Add this symbol to the list"
                        aria-label={`Add ${name}`}
                        onClick={() => add([cells])}
                      >
                        <Plus />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Leave this symbol out of the list"
                        aria-label={`Leave out ${name}`}
                        onClick={() => onChange({ kind: 'leave-out', key: symbol.key })}
                      >
                        <X />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <OwnSymbol drawing={drawing} onAdd={(cells) => add([cells])} />

          {list.leftOut.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t pt-2 text-xs">
              <span className="text-muted-foreground">Left out:</span>
              {list.leftOut.map((key) => (
                <button
                  key={key}
                  type="button"
                  title="Add this symbol to the list again"
                  aria-label={`Add ${symbolName(key)} again`}
                  className="border bg-background px-1.5 py-0.5 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => add([cellsOf({ key, code: key }, known)])}
                >
                  <DrawnSymbol code={`$${key}$`} drawing={drawing} />
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
