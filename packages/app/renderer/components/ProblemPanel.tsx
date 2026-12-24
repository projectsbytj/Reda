/**
 * The error panel, which also shows the check before handing in: every problem in plain English, with a way to the line, a one-click
 * fix if there is one, and the original log text.
 */

import { cn } from 'cn';
import {
  Check,
  CircleX,
  ClipboardCheck,
  Copy,
  MoveHorizontal,
  TriangleAlert,
  Wrench,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { Diagnostic, Finding, Severity } from '@reda/core/browser';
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
  /** False while no document is open. */
  canCheck: boolean;
  showsCheck: boolean;
  /** What the check has found; null while it runs. */
  findings: Finding[] | null;
  /** Ids of findings that are there on purpose. */
  ignored: string[];
  onIgnore: (ids: string[]) => void;
  onCheck: () => void;
  onCloseCheck: () => void;
  onSavePdf: () => void;
}

/** Lists all problems, errors first. */
export function ProblemPanel({
  diagnostics,
  files,
  canCheck,
  showsCheck,
  findings,
  ignored,
  onIgnore,
  onCheck,
  onCloseCheck,
  onSavePdf,
  ...actions
}: ProblemPanelProps) {
  if (showsCheck) {
    const shown = findings?.filter(({ id }) => !ignored.includes(id)) ?? [];
    const hidden = (findings?.length ?? 0) - shown.length;
    return (
      <section aria-label="Check before handing in" className="flex h-full flex-col">
        <PanelHeader>
          <h2 className="font-medium">
            {findings === null
              ? 'Checking the document...'
              : shown.length === 0
                ? 'Ready to hand in'
                : `${shown.length} ${shown.length === 1 ? 'thing' : 'things'} to look at`}
          </h2>
          {hidden > 0 && (
            <Button
              size="sm"
              variant="ghost"
              className="h-6"
              onClick={() => {
                const now = new Set(findings?.map(({ id }) => id));
                onIgnore(ignored.filter((id) => !now.has(id)));
              }}
            >
              Show {hidden} ignored
            </Button>
          )}
          <Button
            size="icon"
            variant="ghost"
            className="ml-auto size-6"
            title="Close the check"
            onClick={onCloseCheck}
          >
            <X />
          </Button>
        </PanelHeader>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {findings !== null && shown.length === 0 && (
            <div className="space-y-2 p-3">
              <p className="text-muted-foreground">
                References, captions, notes, repeated words, images and the length look fine.
              </p>
              <Button size="sm" onClick={onSavePdf}>
                Save PDF as
              </Button>
            </div>
          )}
          <ul className="divide-y">
            {shown.map((finding) => (
              <Problem
                key={finding.id}
                diagnostic={finding}
                canOpen={files.includes(finding.file)}
                onIgnore={finding.canIgnore ? () => onIgnore([...ignored, finding.id]) : undefined}
                {...actions}
              />
            ))}
          </ul>
        </div>
      </section>
    );
  }

  const sorted = diagnostics.toSorted((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  return (
    <section aria-label="Problems" className="flex h-full flex-col">
      <PanelHeader>
        <h2 className="font-medium">Problems</h2>
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto h-6"
          title="Look for missing captions, leftover notes, repeated words and more"
          disabled={!canCheck}
          onClick={onCheck}
        >
          <ClipboardCheck /> Check document
        </Button>
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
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
      </div>
    </section>
  );
}

/** The bar at the top of the panel. */
function PanelHeader({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-8 shrink-0 items-center gap-2 border-b pr-1.5 pl-3 text-xs">
      {children}
    </div>
  );
}

interface ProblemProps extends Pick<ProblemPanelProps, 'onGoTo' | 'onFix' | 'onCopy'> {
  diagnostic: Diagnostic;
  canOpen: boolean;
  /** Hides the problem from now on, if that is allowed. */
  onIgnore?: (() => void) | undefined;
}

/** One problem. */
function Problem({ diagnostic, canOpen, onGoTo, onFix, onCopy, onIgnore }: ProblemProps) {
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
          {onIgnore && (
            <Button size="sm" variant="outline" onClick={onIgnore}>
              Ignore
            </Button>
          )}
          {!explanation && !onIgnore && (
            <Button size="sm" variant="outline" onClick={() => void copy()}>
              {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy for AI'}
            </Button>
          )}
          {!onIgnore && (
            <Button
              size="sm"
              variant="ghost"
              className="first:-ml-2.5"
              aria-expanded={showRaw}
              onClick={() => setShowRaw(!showRaw)}
            >
              {showRaw ? 'Hide raw log' : 'Show raw log'}
            </Button>
          )}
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
