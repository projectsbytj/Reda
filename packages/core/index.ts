/**
 * Public entry point of @reda/core.
 *
 * The app and the MCP server import everything from here, never from the files inside, so
 * those files can be reorganised without breaking either of them. Parts that also work in
 * a browser page are listed in browser.ts.
 */

export * from './browser.ts';
export {
  compileDocument,
  diagnose,
  type CompiledDocument,
  type DocumentRequest,
  type StopReason,
} from './compileDocument.ts';
export { AI_BUILD_FOLDER, BUILD_FOLDER, TectonicAdapter } from './compiler/tectonicAdapter.ts';
export {
  TECTONIC_VERSION,
  tectonicExecutablePath,
  tectonicPlatformKey,
} from './compiler/tectonicLocation.ts';
export {
  listProjectFiles,
  ProjectFileError,
  readTextFile,
  resolveInside,
} from './project/projectFiles.ts';
export {
  compileProjectFile,
  listDocuments,
  relativeToProject,
  type ProjectCompile,
} from './project/compileProjectFile.ts';
export { describeDocument } from './project/describeDocument.ts';
export { isChange, ReviewStore } from './review/reviewStore.ts';
export { changeValue } from './project/changeValue.ts';
export { createFile } from './project/createFile.ts';
export { addChapter, planChapter } from './project/addChapter.ts';
export { findFileUses, resolveOwnFile } from './project/fileUses.ts';
export { deleteFile, duplicateFile, renameFile, type ChangedFiles } from './project/manageFiles.ts';
export { replaceInFiles, searchFiles } from './project/searchFiles.ts';
export {
  addTemplate,
  createDocument,
  listTemplates,
  type TemplateSource,
} from './project/newDocument.ts';
export { replaceText } from './project/replaceText.ts';
export { addCitation } from './citation/addCitation.ts';
export type { Fetch } from './citation/lookUpDoi.ts';
export { readImage } from './project/readImage.ts';
export { addCodeFile, readCodeFile, resolveCodeFile } from './project/codeFiles.ts';
export { addDataFile, readDataFile } from './project/dataFiles.ts';
export { changeDocumentVersion, compileVersions } from './project/documentVersions.ts';
export { compileWithNotes, type NotesPdf } from './project/notesPdf.ts';
export {
  answerNoteInFile,
  listNotes,
  removeNoteInFile,
  type NoteInFile,
} from './project/noteFiles.ts';
export { saveImage } from './project/saveImage.ts';
export { TrackedFiles } from './project/trackedFiles.ts';
export { watchProject } from './project/watchProject.ts';
export {
  listCopies,
  restoreCopy,
  type CopyOnDisk,
  type RestoredCopy,
} from './backup/restoreCopy.ts';
export { SecondCopies } from './backup/secondCopies.ts';
export { History } from './history/history.ts';
export { VersionTimer } from './history/versionTimer.ts';
export type { AiProvider } from './ai/aiProvider.ts';
export {
  CONNECTION_FILE,
  defaultConnectionFile,
  readConnection,
  writeConnection,
  type AiConnection,
} from './ai/connection.ts';
export { sourceExcerpt } from './explain/copyForAi.ts';
export { readSyncTex, type SyncTex } from './synctex/synctex.ts';
