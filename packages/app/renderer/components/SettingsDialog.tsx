/**
 * The settings window: colours, compiling, second copies, the list of shortcuts, updates and AI assistants.
 */

import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import type { Theme, UpdateState } from '../../shared/api.ts';
import { AiSettings } from './AiSettings.tsx';
import { DelaySelect } from './DelaySelect.tsx';
import { LimitSelect } from './LimitSelect.tsx';
import { UpdateSettings } from './UpdateSettings.tsx';
import { Button } from './ui/button.tsx';

const THEME_NAMES: Record<Theme, string> = {
  system: 'Same as the computer',
  light: 'Light',
  dark: 'Dark',
};

const SHORTCUTS = [
  ['Ctrl+K', 'Find a command, or how to do something'],
  ['Ctrl+S', 'Save and compile now'],
  ['Ctrl+N', 'New document'],
  ['Ctrl+O', 'Open a folder'],
  ['Ctrl+Shift+S', 'Save the PDF'],
  ['Ctrl+P', 'Print'],
  ['Ctrl+Shift+H', 'Version history'],
  ['Ctrl+Alt+V', 'Switch between Visual and Code'],
  ['Ctrl+Alt+J', 'Show the cursor in the PDF'],
  ['Ctrl+B', 'Bold'],
  ['Ctrl+I', 'Italic'],
  ['Ctrl+Shift+M', 'Centered equation'],
  ['Ctrl+Shift+E', 'Equation in the text'],
  ['Ctrl+Shift+V', 'Paste as plain text'],
  ['Ctrl+Shift+F', 'Find in all files'],
  ['Ctrl+Shift+N', 'Note on the selected words'],
  ['Ctrl+F', 'Find and replace; in the PDF, search the PDF'],
  ['Alt+Left', 'Back to where you were in the PDF, after a link'],
  ['Ctrl+Z', 'Undo'],
  ['Ctrl+comma', 'Settings'],
] as const;

interface SettingsDialogProps {
  theme: Theme;
  onChangeTheme: (theme: Theme) => void;
  compileDelayMs: number;
  onChangeDelay: (delayMs: number) => void;
  compileLimitMs: number;
  onChangeLimit: (limitMs: number) => void;
  update: UpdateState;
  automaticUpdates: boolean;
  onChangeUpdates: (automatic: boolean) => void;
  reviewAiEdits: boolean;
  onChangeReview: (isOn: boolean) => void;
  /** The part about second copies. */
  copies: ReactNode;
  onClose: () => void;
  onError: (error: unknown) => void;
}

/** Shows the settings above the rest of the window. */
export function SettingsDialog({
  theme,
  onChangeTheme,
  compileDelayMs,
  onChangeDelay,
  compileLimitMs,
  onChangeLimit,
  update,
  automaticUpdates,
  onChangeUpdates,
  reviewAiEdits,
  onChangeReview,
  copies,
  onClose,
  onError,
}: SettingsDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);

  // The browser's own dialog keeps the keyboard focus inside and closes with Escape.
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="settings-title"
      onClose={onClose}
      className="m-auto max-h-[85vh] w-[min(40rem,90vw)] overflow-y-auto rounded-md border bg-background p-5 text-foreground backdrop:bg-black/40"
    >
      <div className="flex items-start justify-between">
        <h2 id="settings-title" className="text-lg font-semibold">
          Settings
        </h2>
        <Button variant="ghost" size="icon" title="Close" onClick={() => dialog.current?.close()}>
          <X />
        </Button>
      </div>

      <div className="mt-3 grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-2">
        <label htmlFor="theme">Colors</label>
        <select
          id="theme"
          value={theme}
          onChange={({ target }) => onChangeTheme(target.value as Theme)}
          className="justify-self-start rounded-xs border border-input bg-background px-1"
        >
          {Object.entries(THEME_NAMES).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
        <label htmlFor="delay">Compile after a pause of</label>
        <div>
          <DelaySelect id="delay" value={compileDelayMs} onChange={onChangeDelay} />
        </div>
        <label htmlFor="limit">Stop a compile after</label>
        <div className="flex items-center gap-2">
          <LimitSelect id="limit" value={compileLimitMs} onChange={onChangeLimit} />
          <span className="text-xs text-muted-foreground">Downloads do not count.</span>
        </div>
      </div>

      {copies}

      <h3 className="mt-6 font-semibold">Keyboard shortcuts</h3>
      <dl className="mt-2 grid grid-cols-[auto_1fr_auto_1fr] gap-x-4 gap-y-1.5">
        {SHORTCUTS.map(([keys, action]) => (
          <div key={keys} className="contents">
            <dt>
              <kbd className="rounded-xs border bg-muted px-1.5 py-0.5 text-xs">{keys}</kbd>
            </dt>
            <dd className="text-muted-foreground">{action}</dd>
          </div>
        ))}
      </dl>

      <UpdateSettings
        state={update}
        automatic={automaticUpdates}
        onChangeAutomatic={onChangeUpdates}
        onError={onError}
      />

      <AiSettings reviewAiEdits={reviewAiEdits} onChangeReview={onChangeReview} onError={onError} />
    </dialog>
  );
}
