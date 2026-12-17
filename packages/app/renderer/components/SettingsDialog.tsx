/**
 * The settings window. For now it only connects AI apps to Reda.
 */

import { Check, Copy, FolderSearch, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from './ui/button.tsx';

interface SettingsDialogProps {
  onClose: () => void;
  onError: (error: unknown) => void;
}

/** Shows the settings above the rest of the window. */
export function SettingsDialog({ onClose, onError }: SettingsDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [config, setConfig] = useState('');
  const [copied, setCopied] = useState(false);
  const [bundleShown, setBundleShown] = useState(false);

  // The browser's own dialog keeps the keyboard focus inside and closes with Escape.
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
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
    <dialog
      ref={dialog}
      aria-labelledby="settings-title"
      onClose={onClose}
      className="m-auto w-[min(40rem,90vw)] rounded-md border bg-background p-5 text-foreground backdrop:bg-black/40"
    >
      <div className="flex items-start justify-between">
        <h2 id="settings-title" className="text-lg font-semibold">
          Connect an AI assistant
        </h2>
        <Button variant="ghost" size="icon" title="Close" onClick={() => dialog.current?.close()}>
          <X />
        </Button>
      </div>
      <p className="mt-1 text-muted-foreground">
        The assistant can read, change, create and compile LaTeX files in the folder that is open in
        Reda. What it reads is sent to the company behind it, unless the AI runs on your own
        computer.
      </p>

      <h3 className="mt-5 font-semibold">Claude Desktop</h3>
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

      <h3 className="mt-5 font-semibold">Other AI apps</h3>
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
    </dialog>
  );
}
