/**
 * The layout of the window: toolbar, file list, editor, PDF, error panel and status bar.
 */

import { FolderOpen, Play, Settings, X } from 'lucide-react';
import { useCallback, useState } from 'react';
import { EditorPane } from './components/EditorPane.tsx';
import { EditorToolbar } from './components/EditorToolbar.tsx';
import { FileList } from './components/FileList.tsx';
import { PdfPane } from './components/PdfPane.tsx';
import { ProblemPanel } from './components/ProblemPanel.tsx';
import { SettingsDialog } from './components/SettingsDialog.tsx';
import { StatusBar } from './components/StatusBar.tsx';
import { Button } from './components/ui/button.tsx';
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from './components/ui/resizable.tsx';
import { useWorkspace } from './state/useWorkspace.ts';

/** The whole interface. */
export function App() {
  const workspace = useWorkspace();
  const { project, openFile, report, activity, notice } = workspace;
  const diagnostics = report?.diagnostics ?? [];
  const [showSettings, setShowSettings] = useState(false);
  const closeSettings = useCallback(() => setShowSettings(false), []);
  const errors = diagnostics.filter(({ severity }) => severity === 'error');

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b px-2">
        <Button variant="outline" size="sm" onClick={() => void workspace.chooseFolder()}>
          <FolderOpen /> Open folder
        </Button>
        <span className="truncate px-1">
          {project && <span className="text-muted-foreground">{project.name} / </span>}
          {openFile}
        </span>
        <Button
          size="sm"
          className="ml-auto"
          title="Save and compile (Ctrl+S)"
          disabled={!openFile}
          onClick={workspace.compileNow}
        >
          <Play /> Compile
        </Button>
        <Button
          variant="ghost"
          size="icon"
          title="Settings"
          aria-label="Settings"
          onClick={() => setShowSettings(true)}
        >
          <Settings />
        </Button>
      </header>
      {showSettings && <SettingsDialog onClose={closeSettings} onError={workspace.showError} />}

      {notice && (
        <div role="alert" className="flex items-center gap-2 border-b bg-banner px-3 py-1.5">
          <span className="flex-1 text-banner-foreground">{notice}</span>
          <Button variant="ghost" size="icon" title="Close" onClick={workspace.dismissNotice}>
            <X />
          </Button>
        </div>
      )}

      {workspace.conflict && (
        <div role="alert" className="flex items-center gap-2 border-b bg-banner px-3 py-1.5">
          <span className="flex-1 text-banner-foreground">
            {workspace.conflict.deleted
              ? `${openFile} was deleted by another program, but it is still open here.`
              : `Another program changed ${openFile}, and you have edits that are not saved. Which version do you want to keep?`}
          </span>
          <Button size="sm" onClick={() => void workspace.resolveConflict('mine')}>
            {workspace.conflict.deleted ? 'Save it again' : 'Keep my version'}
          </Button>
          {!workspace.conflict.deleted && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void workspace.resolveConflict('theirs')}
            >
              Use the other version
            </Button>
          )}
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        {/* The panels exist from the start, hidden under this page, so the editor is ready
            when a folder opens. */}
        {!project && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-background">
            <h1 className="text-2xl font-semibold">Reda</h1>
            <p className="text-muted-foreground">Open a folder with LaTeX documents to start.</p>
            <Button onClick={() => void workspace.chooseFolder()}>
              <FolderOpen /> Open folder
            </Button>
          </div>
        )}
        <ResizablePanelGroup orientation="horizontal" inert={!project}>
          <ResizablePanel defaultSize="16" minSize={120}>
            <FileList
              files={project?.files ?? []}
              openFile={openFile}
              filesWithErrors={new Set(errors.map(({ file }) => file))}
              onOpen={(file) => void workspace.open(file)}
            />
          </ResizablePanel>
          <ResizableHandle />
          <ResizablePanel defaultSize="42" minSize={240}>
            <ResizablePanelGroup orientation="vertical">
              <ResizablePanel defaultSize="70" minSize={120}>
                <div className="flex h-full flex-col">
                  <EditorToolbar
                    mode={workspace.mode}
                    canBeVisual={workspace.canBeVisual}
                    context={workspace.context}
                    onMode={workspace.changeMode}
                    onFormat={workspace.format}
                    onShowInPdf={workspace.pdf ? () => void workspace.showInPdf() : null}
                  />
                  <EditorPane attach={workspace.attachEditor} />
                </div>
              </ResizablePanel>
              <ResizableHandle />
              <ResizablePanel defaultSize="30" minSize={60}>
                <ProblemPanel
                  diagnostics={diagnostics}
                  files={project?.files ?? []}
                  onGoTo={(diagnostic) => void workspace.goTo(diagnostic)}
                  onFix={(diagnostic) => void workspace.applyFix(diagnostic)}
                  onCopy={workspace.copyForAi}
                />
              </ResizablePanel>
            </ResizablePanelGroup>
          </ResizablePanel>
          <ResizableHandle />
          <ResizablePanel defaultSize="42" minSize={240}>
            <PdfPane
              pdf={workspace.pdf}
              target={workspace.pdfTarget}
              onDoubleClick={workspace.showSource}
              outdated={report !== null && !report.success}
              placeholder={
                activity.phase !== 'idle'
                  ? 'Making the PDF...'
                  : report && !report.success
                    ? 'No PDF yet. Fix the errors in the list first.'
                    : 'The PDF appears here.'
              }
            />
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>

      <StatusBar
        activity={activity}
        report={report}
        unsaved={workspace.unsaved}
        compileDelayMs={workspace.compileDelayMs}
        onChangeDelay={workspace.changeCompileDelay}
      />
    </div>
  );
}
