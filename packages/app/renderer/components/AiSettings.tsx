/**
 * The part of the settings that connects AI apps to Reda.
 */

import { Check, Copy, FolderSearch } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from './ui/button.tsx';

interface AiSettingsProps {
  /** Whether the user decides about each change. */
  reviewAiEdits: boolean;
  onChangeReview: (isOn: boolean) => void;
  onError: (error: unknown) => void;
}

/** Explains the connection and offers what each kind of app needs. */
export function AiSettings({ reviewAiEdits, onChangeReview, onError }: AiSettingsProps) {
  const [config, setConfig] = useState('');
  const [copied, setCopied] = useState(false);
  const [bundleShown, setBundleShown] = useState(false);

  useEffect(() => {
    window.reda.getAiAppConfig().then(setConfig, onError);
  }, [onError]);

  const copy = async () => {
    await navigator.clipboard.writeText(config);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const showBundle = () => {
    window.reda.showClaudeBundle().then(() => setBundleShown(true), onError);
  };

  return (
    <section>
      <h3 className="mt-6 font-semibold">Connect an AI assistant</h3>
      <p className="mt-1 text-muted-foreground">
        The assistant can read, change, create and compile LaTeX files in the folder that is open in
        Reda. What it reads is sent to the company behind it, unless the AI runs on your own
        computer.
      </p>
      <label className="mt-2 flex items-center gap-2">
        <input
          type="checkbox"
          checked={reviewAiEdits}
          onChange={({ target }) => onChangeReview(target.checked)}
        />
        Let me keep or undo each change by the assistant
      </label>

      <h4 className="mt-4 font-medium">Claude Desktop</h4>
      <div className="mt-2 space-y-2">
        <Button size="sm" onClick={showBundle}>
          <FolderSearch /> Connect to Claude
        </Button>
        {bundleShown && (
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              The folder that just opened contains the file <strong>reda.mcpb</strong>.
            </li>
            <li>In Claude Desktop, open Settings, then Extensions.</li>
            <li>
              Drag the file onto that window, or choose Install Extension, which may be under
              Advanced settings.
            </li>
            <li>Confirm the installation. The two settings it shows can stay empty.</li>
          </ol>
        )}
      </div>

      <h4 className="mt-4 font-medium">Other AI apps</h4>
      <p className="mt-1 text-muted-foreground">
        Works with apps that can start a local MCP server. Add this to the app&apos;s MCP settings.
        If it has a form instead, fill in the same command, argument and variable.
      </p>
      <pre
        aria-label="MCP settings"
        className="mt-2 overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs"
      >
        {config}
      </pre>
      <Button
        size="sm"
        variant="outline"
        className="mt-2"
        disabled={!config}
        onClick={() => void copy().catch(onError)}
      >
        {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy these settings'}
      </Button>
    </section>
  );
}
