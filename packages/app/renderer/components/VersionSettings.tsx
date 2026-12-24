/** The part of the document settings with the versions, such as "Full" and "Short". */

import { X } from 'lucide-react';
import { useState } from 'react';
import {
  countPassages,
  problemWithVersion,
  readVersions,
  type VersionChange,
} from '@reda/core/browser';
import { Button } from './ui/button.tsx';

interface VersionSettingsProps {
  /** The text of the main document. */
  text: string;
  /** The texts of all other files of the document. */
  otherTexts: readonly string[];
  onChange: (change: VersionChange) => void;
}

/** Shows the versions. */
export function VersionSettings({ text, otherTexts, onChange }: VersionSettingsProps) {
  const [name, setName] = useState('');
  const versions = readVersions(text);
  const counts = countPassages([text, ...otherTexts]);
  const problem = name.trim() && problemWithVersion(name.trim(), versions);

  return (
    <div role="group" aria-label="Versions" className="mt-3 border-t pt-2">
      <h3 className="text-xs font-semibold">Versions</h3>
      <p className="text-xs text-muted-foreground">
        {versions
          ? 'Select text and choose "Only in" above the text. Choose the version to show above the PDF.'
          : 'Make a full and a short version from the same text. Add a name for each.'}
      </p>
      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
        {versions?.names.map((version) => {
          const count = counts.get(version) ?? 0;
          return (
            <span key={version} className="flex h-7 items-center border pl-2">
              {version}
              <Button
                variant="ghost"
                size="icon"
                className="h-6"
                aria-label={`Remove the version ${version}`}
                title={
                  count > 0
                    ? `Some text is only in ${version} (${count}). Put it in all versions first.`
                    : `Remove the version ${version}`
                }
                disabled={count > 0}
                onClick={() => onChange({ kind: 'remove', name: version })}
              >
                <X />
              </Button>
            </span>
          );
        })}
        <form
          className="flex items-center gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim() || problem) return;
            onChange({ kind: 'add', name: name.trim() });
            setName('');
          }}
        >
          <input
            aria-label="New version"
            placeholder={versions ? 'New version' : 'Full'}
            value={name}
            onChange={({ target }) => setName(target.value)}
            className="h-7 w-32 border border-input bg-background px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <Button type="submit" size="sm" variant="outline" className="h-7">
            Add
          </Button>
        </form>
      </div>
      {problem && (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}
