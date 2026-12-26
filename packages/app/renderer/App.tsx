/**
 * The layout of the window: toolbar, file list, editor, PDF, error panel and status bar.
 */

import { FilePlus, History, Play, Search, Settings, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { showQuantity } from '@reda/core/browser';
import { CommandBox } from './components/CommandBox.tsx';
import { CopySettings } from './components/CopySettings.tsx';
import { DocumentSettingsPanel } from './components/DocumentSettingsPanel.tsx';
import { EditorPane } from './components/EditorPane.tsx';
import { EditorToolbar } from './components/EditorToolbar.tsx';
import { DeleteDialog, NewChapterDialog, RenameDialog } from './components/FileDialogs.tsx';
import { FileList } from './components/FileList.tsx';
import { FolderMenu } from './components/FolderMenu.tsx';
import { HistoryPage } from './components/HistoryPage.tsx';
import { DataDialog } from './components/DataDialog.tsx';
import { TableUpdateBar } from './components/TableUpdateBar.tsx';
import { InsertPicker } from './components/InsertPicker.tsx';
import { NotesPanel } from './components/NotesPanel.tsx';
import { NewDocumentDialog } from './components/NewDocumentDialog.tsx';
import { OpenCopyDialog } from './components/OpenCopyDialog.tsx';
import { Outline } from './components/Outline.tsx';
import { PdfPane, type PdfPaneHandle } from './components/PdfPane.tsx';
import { ProblemPanel } from './components/ProblemPanel.tsx';
import { ReviewBar } from './components/ReviewBar.tsx';
import { SearchPanel } from './components/SearchPanel.tsx';
import { SettingsDialog } from './components/SettingsDialog.tsx';
import { StatusBar } from './components/StatusBar.tsx';
import { SymbolsPanel } from './components/SymbolsPanel.tsx';
import { ValuesPanel } from './components/ValuesPanel.tsx';
import { WelcomePage } from './components/WelcomePage.tsx';
import { WordCount } from './components/WordCount.tsx';
import { Button } from './components/ui/button.tsx';
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from './components/ui/resizable.tsx';
import type { AppAction, QuickAction } from './editor/quickCommands.ts';
import { useNotes } from './state/useNotes.ts';
import { useFiles } from './state/useFiles.ts';
import { useSecondCopy } from './state/useSecondCopy.ts';
import { useSymbols } from './state/useSymbols.ts';
import { useUpdates } from './state/useUpdates.ts';
import { useWorkspace } from './state/useWorkspace.ts';

/** A panel with its own border, which gets the accent colour while the user works in it. */
const TILE = 'h-full overflow-hidden border-2 bg-background focus-within:border-primary';

/** The whole interface. */
export function App() {
  const workspace = useWorkspace();
  const files = useFiles(workspace);
  const notes = useNotes(workspace);
  const symbols = useSymbols(workspace);
  const update = useUpdates();
  const secondCopy = useSecondCopy();
  const { project, openFile, report, activity, notice, showsHistory } = workspace;
  const diagnostics = report?.diagnostics ?? [];
  const [showSettings, setShowSettings] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showCopies, setShowCopies] = useState(false);
  const closeCopies = useCallback(() => setShowCopies(false), []);
  const [showCommands, setShowCommands] = useState(false);
  const closeCommands = useCallback(() => setShowCommands(false), []);
  const closeNew = useCallback(() => setShowNew(false), []);
  const closeSettings = useCallback(() => setShowSettings(false), []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      if (key !== ',' && key !== 'n' && key !== 'k') return;
      event.preventDefault();
      // One window at a time: a second one would hide the first.
      if (document.querySelector('dialog[open]')) return;
      if (key === 'n') setShowNew(true);
      else if (key === 'k') setShowCommands(true);
      else setShowSettings(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  const { openHistory, closeHistory } = workspace;
  const toggleHistory = useCallback(() => {
    if (showsHistory) closeHistory();
    else void openHistory();
  }, [closeHistory, openHistory, showsHistory]);
  const hasProject = project !== null;
  const { openSearch } = files;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const isShortcut = (event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey;
      const key = event.key.toLowerCase();
      if (!isShortcut || (key !== 'h' && key !== 'f') || !hasProject) return;
      event.preventDefault();
      if (event.repeat) return;
      if (key === 'h') toggleHistory();
      // The history covers the panel, and a window has its own fields.
      else if (!showsHistory && !document.querySelector('dialog[open]')) openSearch();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hasProject, openSearch, showsHistory, toggleHistory]);
  const folderActions = {
    onNew: () => setShowNew(true),
    onChoose: () => void workspace.chooseFolder(),
    onRecent: (id: string) => void workspace.openRecent(id),
    onSample: () => void workspace.openSample(),
    onOpenCopy: () => setShowCopies(true),
    onError: workspace.showError,
  };
  const { canBeVisual } = workspace;
  const pdfPane = useRef<PdfPaneHandle>(null);
  const hasPdf = workspace.pdf !== null;
  const isCompiling = activity.phase !== 'idle';
  /** Why the command box cannot do something now, or null. */
  const problemWith = useCallback(
    (action: QuickAction): string | null => {
      const isApp = action.kind === 'app';
      if (
        isApp &&
        ['new', 'open-folder', 'settings', 'second-copy', 'open-copy', 'offer-quantities'].includes(
          action.app,
        )
      )
        return null;
      if (!hasProject) return 'Open a folder or make a new document first.';
      if (isApp && action.app === 'stop-compile') {
        return isCompiling ? null : 'Nothing is being compiled now.';
      }
      if (isApp && action.app === 'history') return null;
      if (showsHistory) return 'Close the version history first.';
      const needsPdf =
        isApp &&
        ['save-pdf', 'save-notes-pdf', 'print', 'show-in-pdf', 'find-in-pdf'].includes(action.app);
      if (needsPdf && !hasPdf) return 'There is no PDF yet.';
      if (isApp && action.app === 'find-in-files') return null;
      if (isApp && action.app === 'find-in-pdf') return null;
      if (!openFile) return 'Open a file first.';
      const needsDocument =
        !isApp || ['document-settings', 'switch-view', 'show-in-pdf', 'notes'].includes(action.app);
      return needsDocument && !canBeVisual ? 'Open a .tex file first.' : null;
    },
    [canBeVisual, hasPdf, hasProject, isCompiling, openFile, showsHistory],
  );
  const appActions: Record<AppAction, () => void> = {
    compile: workspace.compileNow,
    'stop-compile': workspace.stopCompile,
    'save-pdf': () => void workspace.savePdf(false),
    'save-notes-pdf': () => void workspace.saveNotesPdf(),
    notes: notes.openNotes,
    print: () => void workspace.print(),
    new: () => setShowNew(true),
    'open-folder': () => void workspace.chooseFolder(),
    history: toggleHistory,
    check: () => void workspace.startCheck(),
    settings: () => setShowSettings(true),
    'second-copy': () => setShowSettings(true),
    'open-copy': () => setShowCopies(true),
    'document-settings': () => workspace.toggleDocumentSettings(true),
    'switch-view': () => workspace.changeMode(workspace.mode === 'code' ? 'visual' : 'code'),
    'show-in-pdf': () => void workspace.showInPdf(),
    find: workspace.find,
    'offer-quantities': workspace.toggleQuantityOffer,
    'find-in-files': files.openSearch,
    'new-chapter': () => openFile && files.showDialog('chapter', openFile),
    'rename-file': () => openFile && files.showDialog('rename', openFile),
    'duplicate-file': () => openFile && void files.duplicate(openFile),
    'show-file': () => openFile && files.showInFolder(openFile),
    'delete-file': () => openFile && files.showDialog('delete', openFile),
    'find-in-pdf': () => pdfPane.current?.openSearch(),
  };
  const runCommand = (action: QuickAction) => {
    if (action.kind === 'insert') workspace.insert(action.insert);
    else if (action.kind === 'format') workspace.format(action.format);
    else appActions[action.app]();
  };
  const { dialog } = files;
  const errors = diagnostics.filter(({ severity }) => severity === 'error');

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-11 shrink-0 items-center gap-2 px-2">
        <Button
          variant="outline"
          size="sm"
          title="New document (Ctrl+N)"
          onClick={() => setShowNew(true)}
        >
          <FilePlus /> New
        </Button>
        <FolderMenu {...folderActions} />
        <span className="truncate px-1">
          {project && <span className="text-muted-foreground">{project.name} / </span>}
          {openFile}
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto"
          title="Find a command, or how to do something (Ctrl+K)"
          onClick={() => setShowCommands(true)}
        >
          <Search /> Commands
        </Button>
        <Button
          variant="ghost"
          size="sm"
          title="Older versions of this project (Ctrl+Shift+H)"
          aria-pressed={showsHistory}
          disabled={!project}
          onClick={toggleHistory}
        >
          <History /> History
        </Button>
        <Button
          size="sm"
          title="Save and compile (Ctrl+S)"
          disabled={!openFile}
          onClick={workspace.compileNow}
        >
          <Play /> Compile
        </Button>
        <Button
          variant="ghost"
          size="icon"
          title="Settings (Ctrl+comma)"
          aria-label="Settings"
          onClick={() => setShowSettings(true)}
        >
          <Settings />
        </Button>
      </header>
      {showNew && (
        <NewDocumentDialog
          onCreate={workspace.createDocument}
          onCreated={workspace.startTyping}
          onClose={closeNew}
        />
      )}
      {showCommands && (
        <CommandBox problemWith={problemWith} onRun={runCommand} onClose={closeCommands} />
      )}
      {dialog?.kind === 'chapter' && (
        <NewChapterDialog
          plan={dialog.plan}
          onAdd={(title, place) => files.addChapter(dialog, title, place)}
          onDone={workspace.focusEditor}
          onClose={files.closeDialog}
        />
      )}
      {dialog?.kind === 'rename' && (
        <RenameDialog
          file={dialog.file}
          uses={dialog.uses}
          onRename={(name) => files.rename(dialog, name)}
          onClose={files.closeDialog}
        />
      )}
      {dialog?.kind === 'delete' && (
        <DeleteDialog
          file={dialog.file}
          uses={dialog.uses}
          onDelete={(removesLines) => files.remove(dialog, removesLines)}
          onClose={files.closeDialog}
        />
      )}
      {workspace.picker && (
        <InsertPicker
          contents={workspace.picker.contents}
          onPick={(picked) => workspace.pick(picked, workspace.picker?.replaced ?? null)}
          onClose={workspace.closePicker}
        />
      )}
      {workspace.dataFile && (
        <DataDialog
          name={workspace.dataFile.file.name}
          data={workspace.dataFile.data}
          onInsert={workspace.insertData}
          onClose={workspace.closeData}
        />
      )}
      {showSettings && (
        <SettingsDialog
          theme={workspace.theme}
          onChangeTheme={workspace.changeTheme}
          compileDelayMs={workspace.compileDelayMs}
          onChangeDelay={workspace.changeCompileDelay}
          compileLimitMs={workspace.compileLimitMs}
          onChangeLimit={workspace.changeCompileLimit}
          update={update}
          automaticUpdates={workspace.automaticUpdates}
          onChangeUpdates={workspace.changeAutomaticUpdates}
          reviewAiEdits={workspace.reviewAiEdits}
          onChangeReview={workspace.changeReviewAiEdits}
          copies={
            <CopySettings
              state={secondCopy.state}
              hasProject={hasProject}
              onSave={workspace.save}
              onOpenCopy={() => {
                // One window at a time: a second one would hide the first.
                closeSettings();
                setShowCopies(true);
              }}
            />
          }
          onClose={closeSettings}
          onError={workspace.showError}
        />
      )}

      {showCopies && <OpenCopyDialog onOpen={workspace.openCopy} onClose={closeCopies} />}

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

      <div className="relative min-h-0 flex-1 px-2">
        {/* The panels exist from the start, hidden under this page, so the editor is ready
            when a folder opens. */}
        {!project &&
          (workspace.isStarting ? (
            // The last folder is being opened, so the welcome page would only flash.
            <div className="absolute inset-0 z-10 bg-desk" />
          ) : (
            <WelcomePage {...folderActions} />
          ))}
        {project && showsHistory && (
          <HistoryPage
            onRestored={workspace.showRestored}
            onClose={closeHistory}
            onError={workspace.showError}
          />
        )}
        <ResizablePanelGroup orientation="horizontal" inert={!project || showsHistory}>
          <ResizablePanel defaultSize="16" minSize={120}>
            <div className={`flex flex-col ${TILE}`}>
              <div className="max-h-1/2 shrink-0 overflow-y-auto">
                <FileList
                  files={project?.files ?? null}
                  openFile={openFile}
                  filesWithErrors={new Set(errors.map(({ file }) => file))}
                  onOpen={(file) => void workspace.open(file)}
                  onNew={() => setShowNew(true)}
                  onNewChapter={() => openFile && files.showDialog('chapter', openFile)}
                  onSearch={files.openSearch}
                  onRename={(file) => files.showDialog('rename', file)}
                  onDuplicate={(file) => void files.duplicate(file)}
                  onShowInFolder={files.showInFolder}
                  onDelete={(file) => files.showDialog('delete', file)}
                />
              </div>
              {openFile && workspace.canBeVisual && (
                <div className="min-h-0 flex-1">
                  <Outline
                    headings={workspace.summary.headings}
                    onGoTo={(heading) => void workspace.goToTarget(heading)}
                  />
                </div>
              )}
            </div>
          </ResizablePanel>
          <ResizableHandle />
          <ResizablePanel defaultSize="42" minSize={240}>
            <ResizablePanelGroup orientation="vertical">
              <ResizablePanel defaultSize="70" minSize={120}>
                <div className={`flex flex-col ${TILE}`}>
                  <EditorToolbar
                    mode={workspace.mode}
                    canBeVisual={workspace.canBeVisual}
                    context={workspace.context}
                    onMode={workspace.changeMode}
                    onFormat={workspace.format}
                    onInsert={workspace.insert}
                    versions={workspace.summary.versions?.names ?? null}
                    onVersion={workspace.setVersion}
                    showsSettings={workspace.showsDocumentSettings}
                    onSettings={() =>
                      workspace.toggleDocumentSettings(!workspace.showsDocumentSettings)
                    }
                    onNote={workspace.addNote}
                    noteCount={notes.notes.length}
                    showsNotes={notes.showsNotes}
                    onNotes={notes.toggleNotes}
                    onShowInPdf={workspace.pdf ? () => void workspace.showInPdf() : null}
                  />
                  {workspace.showsDocumentSettings && openFile && workspace.canBeVisual && (
                    <DocumentSettingsPanel
                      text={workspace.documentText}
                      openFile={openFile}
                      rootFile={report?.rootFile ?? null}
                      otherTexts={workspace.otherTexts}
                      onChange={workspace.changeDocumentSetting}
                      onChangeVersion={(change) => void workspace.changeVersion(change)}
                      onOpenRoot={(file) => void workspace.open(file)}
                      onEditCode={workspace.showSettingsCode}
                      onClose={() => workspace.toggleDocumentSettings(false)}
                    />
                  )}
                  {workspace.shownValues && openFile && workspace.canBeVisual && (
                    <ValuesPanel
                      shown={workspace.shownValues}
                      values={workspace.summary.values}
                      uses={workspace.summary.uses}
                      texts={workspace.allTexts}
                      onAdd={(value, draft) => void workspace.addValue(value, draft)}
                      onChange={workspace.changeValue}
                      onRemove={workspace.removeValue}
                      onInsert={workspace.insertValue}
                      onClose={workspace.closeValues}
                    />
                  )}
                  {symbols.overview && workspace.canBeVisual && (
                    <SymbolsPanel
                      overview={symbols.overview}
                      drawing={symbols.drawing}
                      onCreate={symbols.create}
                      onChange={symbols.change}
                      onShow={symbols.show}
                      onClose={workspace.closeSymbols}
                    />
                  )}
                  {notes.showsNotes && openFile && workspace.canBeVisual && (
                    <NotesPanel
                      notes={notes.notes}
                      name={notes.name}
                      onName={workspace.changeNoteName}
                      onShow={notes.showNote}
                      onDone={notes.finishNote}
                      onClose={notes.closeNotes}
                    />
                  )}
                  {files.showsSearch && project && (
                    <SearchPanel
                      search={files.search}
                      onSearch={files.setSearch}
                      result={files.result}
                      focusCount={files.focusCount}
                      onOpen={files.showPlace}
                      onReplaceAll={files.replaceAll}
                      onClose={files.closeSearch}
                    />
                  )}
                  <ReviewBar
                    files={workspace.review}
                    place={workspace.reviewPlace}
                    onShow={(place) => void workspace.showChange(place)}
                    onDecide={workspace.decide}
                    onDecideAll={(isKept) => void workspace.decideAll(isKept)}
                  />
                  {workspace.tableUpdate && (
                    <TableUpdateBar
                      update={workspace.tableUpdate}
                      onDecide={(isUpdated) => void workspace.decideTable(isUpdated)}
                    />
                  )}
                  {workspace.sameNumber && (
                    <div
                      role="region"
                      aria-label="The same number"
                      className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-banner px-3 py-1.5"
                    >
                      <span className="flex-1 text-banner-foreground">
                        {showQuantity(workspace.sameNumber.quantity)} is here too. Use{' '}
                        {workspace.sameNumber.value.name}?
                      </span>
                      <Button size="sm" onClick={() => void workspace.decideSame(true)}>
                        Replace
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void workspace.decideSame(false)}
                      >
                        Skip
                      </Button>
                      <Button size="sm" variant="ghost" onClick={workspace.stopSame}>
                        Stop
                      </Button>
                    </div>
                  )}
                  <EditorPane attach={workspace.attachEditor} />
                </div>
              </ResizablePanel>
              <ResizableHandle />
              <ResizablePanel defaultSize="30" minSize={60}>
                <div className={TILE}>
                  <ProblemPanel
                    diagnostics={diagnostics}
                    files={project?.files ?? []}
                    onGoTo={(diagnostic) => void workspace.goTo(diagnostic)}
                    onFix={(diagnostic) => void workspace.applyFix(diagnostic)}
                    onCopy={workspace.copyForAi}
                    canCheck={openFile !== null}
                    showsCheck={workspace.showsCheck}
                    findings={workspace.findings}
                    ignored={workspace.ignored}
                    onIgnore={workspace.ignoreFindings}
                    onCheck={() => void workspace.startCheck()}
                    onCloseCheck={workspace.closeCheck}
                    onSavePdf={() => void workspace.savePdf(true)}
                  />
                </div>
              </ResizablePanel>
            </ResizablePanelGroup>
          </ResizablePanel>
          <ResizableHandle />
          <ResizablePanel defaultSize="42" minSize={240}>
            <div className={TILE}>
              <PdfPane
                ref={pdfPane}
                pdf={workspace.pdf}
                target={workspace.pdfTarget}
                onDoubleClick={workspace.showSource}
                onSave={(chooseAgain) => void workspace.savePdf(chooseAgain)}
                versions={workspace.summary.versions}
                onShowVersion={(name) => void workspace.changeVersion({ kind: 'show', name })}
                onSaveVersions={() => void workspace.saveVersions()}
                noteCount={notes.notes.length}
                onSaveNotes={() => void workspace.saveNotesPdf()}
                onPrint={() => void workspace.print()}
                onShowSaved={workspace.showSavedPdf}
                onError={workspace.showError}
                outdated={report !== null && !report.success}
                stopped={report?.isStopped ?? false}
                placeholder={
                  activity.phase !== 'idle'
                    ? 'Making the PDF...'
                    : report?.isStopped
                      ? 'No PDF yet. The compile was stopped before it was ready.'
                      : report && !report.success
                        ? 'No PDF yet. Fix the errors in the list first.'
                        : 'The PDF appears here.'
                }
              />
            </div>
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>

      <StatusBar
        activity={activity}
        report={report}
        unsaved={workspace.unsaved}
        count={
          openFile &&
          workspace.canBeVisual && (
            <WordCount words={workspace.summary.words} selected={workspace.summary.selected} />
          )
        }
        copyWarning={secondCopy.warning}
        onCopyWarning={() => setShowSettings(true)}
        update={update}
        onUpdate={() => window.reda.restartToUpdate().catch(workspace.showError)}
        compileDelayMs={workspace.compileDelayMs}
        onChangeDelay={workspace.changeCompileDelay}
        onStop={workspace.stopCompile}
      />
    </div>
  );
}
