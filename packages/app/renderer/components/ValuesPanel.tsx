/**
 * The values of the report: numbers with a name, which can be changed here for every place
 * that uses them.
 */

import { Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  nameProblem,
  showQuantity,
  valueCommand,
  type Quantity,
  type ReportValue,
  type ValueDraft,
} from '@reda/core/browser';
import { Button } from './ui/button.tsx';

/** What the panel starts with. */
export interface ShownValues {
  /** The selected number, which gets a name here. */
  draft: ValueDraft | null;
  /** The value that the user clicked in the text. */
  command: string | null;
}

interface ValuesPanelProps {
  shown: ShownValues;
  values: readonly ReportValue[];
  /** How often the document uses each command. */
  uses: ReadonlyMap<string, number>;
  /** All files of the document, to find names that are taken. */
  texts: () => string[];
  onAdd: (value: ReportValue, draft: ValueDraft | null) => void;
  onChange: (value: ReportValue) => void;
  onRemove: (command: string) => void;
  onInsert: (value: ReportValue) => void;
  onClose: () => void;
}

const CONTROL =
  'h-7 min-w-0 rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** The fields for a new value. */
function NewValue({
  draft,
  texts,
  onAdd,
}: Pick<ValuesPanelProps, 'texts' | 'onAdd'> & { draft: ValueDraft | null }) {
  const [name, setName] = useState('');
  const [number, setNumber] = useState(draft?.number ?? '');
  const [unit, setUnit] = useState(draft?.unit ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (draft) first.current?.focus();
  }, [draft]);

  return (
    <form
      className="mb-2 flex flex-wrap items-center gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        const wrong = nameProblem(name, texts());
        const isEmpty = number.trim() === '';
        setProblem(wrong ?? (isEmpty ? 'Write the number of the value.' : null));
        if (wrong || isEmpty) return;
        const quantity = { number: number.trim(), unit: unit.trim() };
        onAdd({ name: name.trim(), command: valueCommand(name), ...quantity }, draft);
        setName('');
        setNumber('');
        setUnit('');
      }}
    >
      <input
        ref={first}
        aria-label="Name of the new value"
        placeholder="Name, such as max deflection"
        value={name}
        onChange={({ target }) => setName(target.value)}
        className={`${CONTROL} flex-1 basis-40`}
      />
      <input
        aria-label="Number of the new value"
        placeholder="4.27"
        value={number}
        onChange={({ target }) => setNumber(target.value)}
        className={`${CONTROL} w-20`}
      />
      <input
        aria-label="Unit of the new value"
        placeholder="mm"
        value={unit}
        onChange={({ target }) => setUnit(target.value)}
        className={`${CONTROL} w-16`}
      />
      <Button type="submit" size="sm" className="h-7">
        {draft ? 'Make this a value' : 'Add'}
      </Button>
      {problem && (
        <p role="alert" className="basis-full text-xs text-destructive">
          {problem}
        </p>
      )}
    </form>
  );
}

/** One value with fields that are used when they are left or Enter is pressed. */
function ValueRow({
  value,
  uses,
  isActive,
  onChange,
  onRemove,
  onInsert,
}: { value: ReportValue; uses: number; isActive: boolean } & Pick<
  ValuesPanelProps,
  'onChange' | 'onRemove' | 'onInsert'
>) {
  const number = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (isActive) number.current?.select();
  }, [isActive]);
  const field = (key: keyof Quantity, className: string) => (
    <input
      // A change from elsewhere, such as a script, shows the new text.
      key={`${key}:${value[key]}`}
      ref={key === 'number' ? number : undefined}
      aria-label={`${key === 'number' ? 'Number' : 'Unit'} of ${value.name}`}
      defaultValue={value[key]}
      className={`${CONTROL} ${className}`}
      onBlur={({ target }) => {
        const typed = target.value.trim();
        if (typed === value[key]) return;
        // A value cannot be empty, but it can have no unit.
        if (key === 'number' && typed === '') target.value = value.number;
        else onChange({ ...value, [key]: typed });
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
    />
  );
  return (
    <li className="flex items-center gap-1.5 py-0.5">
      <span className="min-w-0 flex-1 truncate" title={`\\${value.command}`}>
        {value.name}
      </span>
      {field('number', 'w-20')}
      {field('unit', 'w-16')}
      <span className="w-20 shrink-0 text-xs text-muted-foreground">
        {uses === 0 ? 'not used' : uses === 1 ? 'used once' : `used ${uses} times`}
      </span>
      <Button
        variant="outline"
        size="sm"
        className="h-7"
        title={`Insert ${showQuantity(value)} at the cursor`}
        onClick={() => onInsert(value)}
      >
        Insert
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="size-7"
        disabled={uses > 0}
        title={uses > 0 ? 'The text still uses this value' : 'Remove this value'}
        aria-label={`Remove ${value.name}`}
        onClick={() => onRemove(value.command)}
      >
        <Trash2 />
      </Button>
    </li>
  );
}

/** Shows the panel. */
export function ValuesPanel({ shown, values, uses, texts, onAdd, ...actions }: ValuesPanelProps) {
  const { onClose, ...rowActions } = actions;
  return (
    <section
      aria-label="Values"
      className="max-h-[55%] shrink-0 overflow-y-auto border-b bg-muted/40 px-3 py-2"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <div className="mb-2 flex items-center gap-2">
        <h2 className="text-sm font-semibold">Values</h2>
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
      <NewValue
        // Another selected number starts again.
        key={shown.draft ? `${shown.draft.range.from}:${shown.draft.number}` : ''}
        draft={shown.draft}
        texts={texts}
        onAdd={onAdd}
      />
      {values.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          A value is a number with a name. Change it here, and every place in the text follows.
        </p>
      ) : (
        <ul>
          {values.map((value) => (
            <ValueRow
              key={value.command}
              value={value}
              uses={uses.get(value.command) ?? 0}
              isActive={value.command === shown.command}
              {...rowActions}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
