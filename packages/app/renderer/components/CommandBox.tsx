/**
 * The command box: search for what you want to do in everyday words, see how it is done, and
 * press Enter to do it.
 */

import { useMemo, useState } from 'react';
import {
  searchQuickCommands,
  type QuickAction,
  type QuickCommand,
} from '../editor/quickCommands.ts';
import { SearchDialog, type SearchRow } from './ui/searchDialog.tsx';

interface CommandBoxProps {
  /** Why an action is not possible now, or null if it is. */
  problemWith: (action: QuickAction) => string | null;
  onRun: (action: QuickAction) => void;
  onClose: () => void;
}

interface Row extends SearchRow {
  command: QuickCommand;
  /** What Enter does with it. */
  effect: string;
}

/** Shows the window above the rest of Reda. */
export function CommandBox({ problemWith, onRun, onClose }: CommandBoxProps) {
  const [query, setQuery] = useState('');
  const rows = useMemo(
    () =>
      searchQuickCommands(query).map((command): Row => {
        const { label, how, shortcut, action } = command;
        const problem = action && problemWith(action);
        return {
          id: label,
          name: label,
          details: how,
          aside: shortcut,
          isOff: !action || problem !== null,
          command,
          effect: !action ? 'This one is done by hand.' : (problem ?? 'Press Enter to do it now.'),
        };
      }),
    [problemWith, query],
  );

  return (
    <SearchDialog
      label="Commands"
      placeholder="What do you want to do? For example: new paragraph"
      query={query}
      onQuery={setQuery}
      rows={rows}
      empty="Nothing found. Try another word, such as image, list or margins."
      footer={(row) =>
        row && (
          <div className="shrink-0 border-t px-3 py-2 text-xs">
            {row.command.code && (
              <pre
                aria-label="LaTeX code"
                className="mb-1.5 overflow-x-auto rounded-xs bg-muted px-2 py-1.5 font-mono"
              >
                {row.command.code}
              </pre>
            )}
            <p className="text-muted-foreground">{row.effect}</p>
          </div>
        )
      }
      onPick={({ command }) => command.action && onRun(command.action)}
      onClose={onClose}
    />
  );
}
