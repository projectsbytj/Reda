/**
 * The error panel: every problem in plain English, with a way to the line, a one-click
 * fix if there is one, and the original log text.
 */

import { cn } from 'cn';
import { Check, CircleX, Copy, MoveHorizontal, TriangleAlert, Wrench } from 'lucide-react';
import { useState } from 'react';
import type { Diagnostic, Severity } from '@reda/core/browser';
import { InlineCode } from './InlineCode.tsx';
import { Button } from './ui/button.tsx';

const ORDER: Record<Severity, number> = { error: 0, warning: 1, badbox: 2 };

interface ProblemPanelProps {
  diagnostics: Diagnostic[];
  /** Files that can be opened; LaTeX's own files cannot. */
  files: string[];
  onGoTo: (diagnostic: Diagnostic) => void;
  onFix: (diagnostic: Diagnostic) => void;
  onCopy: (diagnostic: Diagnostic) => Promise<void>;
}

/** Lists all problems, errors first. */
export function ProblemPanel({ diagnostics, files, ...actions }: ProblemPanelProps) {
  const sorted = diagnostics.toSorted((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  return (
    <section aria-label="Problems" className="h-full overflow-y-auto">
      {sorted.length === 0 && <p className="p-3 text-muted-foreground">No problems found.</p>}
      <ul className="divide-y">
        {sorted.map((diagnostic) => (
          <Problem
            // The text is part of the key, so a new problem starts with its log closed.
            key={`${diagnostic.file}:${diagnostic.line}:${diagnostic.raw}`}
            diagnostic={diagnostic}
            canOpen={files.includes(diagnostic.file)}
            {...actions}
          />
        ))}
      </ul>
    </section>
  );
}

interface ProblemProps extends Pick<ProblemPanelProps, 'onGoTo' | 'onFix' | 'onCopy'> {
  diagnostic: Diagnostic;
  canOpen: boolean;
}

/** One problem. */
function Problem({ diagnostic, canOpen, onGoTo, onFix, onCopy }: ProblemProps) {
  const [showRaw, setShowRaw] = useState(false);
  const [copied, setCopied] = useState(false);
  const { file, line, title, explanation, fix, raw, severity } = diagnostic;

  const copy = async () => {
    await onCopy(diagnostic);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <li className="flex gap-2.5 px-3 py-2">
      <SeverityIcon severity={severity} />
      <div className="min-w-0 flex-1 space-y-1">
        <button
          type="button"
          disabled={!canOpen}
          onClick={() => onGoTo(diagnostic)}
          className={cn(
            'block w-full rounded-xs text-left outline-none focus-visible:ring-2 focus-visible:ring-ring',
            canOpen && 'hover:underline',
          )}
        >
          <span className="font-medium">
            <InlineCode text={title} />
          </span>
          <span className="ml-2 text-xs text-muted-foreground">
            {file}
            {line !== null && `, line ${line}`}
          </span>
        </button>
        {explanation && (
          <p className="max-w-prose text-muted-foreground">
            <InlineCode text={explanation} />
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {fix && (
            <Button size="sm" onClick={() => onFix(diagnostic)}>
              <Wrench /> {fix.label}
            </Button>
          )}
          {!explanation && (
            <Button size="sm" variant="outline" onClick={() => void copy()}>
              {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy for Claude'}
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="first:-ml-2.5"
            aria-expanded={showRaw}
            onClick={() => setShowRaw(!showRaw)}
          >
            {showRaw ? 'Hide raw log' : 'Show raw log'}
          </Button>
        </div>
        {showRaw && (
          <pre className="overflow-x-auto rounded-md bg-muted p-2 font-mono text-xs">{raw}</pre>
        )}
      </div>
    </li>
  );
}

/** A red cross for errors, a yellow triangle for warnings, an arrow for text that is too wide. */
function SeverityIcon({ severity }: { severity: Severity }) {
  if (severity === 'error') {
    return <CircleX aria-label="Error" className="mt-0.5 size-4 shrink-0 text-destructive" />;
  }
  if (severity === 'warning') {
    return <TriangleAlert aria-label="Warning" className="mt-0.5 size-4 shrink-0 text-warning" />;
  }
  return (
    <MoveHorizontal aria-label="Layout" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
  );
}
