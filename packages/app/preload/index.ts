/**
 * The only bridge between the interface and the system.
 *
 * It runs before the page loads and gives the page one object, window.reda, with a
 * short list of safe functions. ipcRenderer itself is never handed over, because
 * then any script in the page could send any message to the main process.
 */

import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import { IpcChannel, type IpcAnswer, type RedaApi } from '../shared/api.ts';

/** Sends a request to the main process and returns its answer, or throws its message. */
async function request<T>(channel: string, ...args: unknown[]): Promise<T> {
  const answer = (await ipcRenderer.invoke(channel, ...args)) as IpcAnswer<T>;
  if (!answer.ok) throw new Error(answer.message);
  return answer.value;
}

/** Listens for messages from the main process. Returns a function that stops listening. */
function listen<T>(channel: string, listener: (value: T) => void): () => void {
  // The event object gives access to ipcRenderer, so it is not passed on to the page.
  const handler = (_event: IpcRendererEvent, value: T) => listener(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.off(channel, handler);
}

const api: RedaApi = {
  chooseFolder: () => request(IpcChannel.chooseFolder),
  recentFolders: () => request(IpcChannel.recentFolders),
  openRecent: (id) => request(IpcChannel.openRecent, id),
  openSample: () => request(IpcChannel.openSample),
  reopenLastFolder: () => request(IpcChannel.reopenLastFolder),
  newDocumentOptions: () => request(IpcChannel.newDocumentOptions),
  chooseLocation: () => request(IpcChannel.chooseLocation),
  createDocument: (document) => request(IpcChannel.createDocument, document),
  addTemplate: () => request(IpcChannel.addTemplate),
  removeTemplate: (id) => request(IpcChannel.removeTemplate, id),
  openRequested: () => request(IpcChannel.openRequested),
  readFile: (file) => request(IpcChannel.readFile, file),
  saveFile: (file, text, overwrite) => request(IpcChannel.saveFile, file, text, overwrite),
  changedText: (file) => request(IpcChannel.changedText, file),
  acceptChange: (file, text) => request(IpcChannel.acceptChange, file, text),
  planChapter: (file) => request(IpcChannel.planChapter, file),
  addChapter: (file, title, place) => request(IpcChannel.addChapter, file, title, place),
  fileUses: (file) => request(IpcChannel.fileUses, file),
  renameFile: (file, name, seen) => request(IpcChannel.renameFile, file, name, seen),
  duplicateFile: (file) => request(IpcChannel.duplicateFile, file),
  showFile: (file) => request(IpcChannel.showFile, file),
  deleteFile: (file, seen, removesLines) =>
    request(IpcChannel.deleteFile, file, seen, removesLines),
  searchFiles: (search, open) => request(IpcChannel.searchFiles, search, open),
  replaceInFiles: (search, replacement, seen) =>
    request(IpcChannel.replaceInFiles, search, replacement, seen),
  addData: async (file, data) =>
    request(
      IpcChannel.addData,
      file,
      data.name,
      // Only the preload script can ask for the place of a file. The page never sees it.
      webUtils.getPathForFile(data),
      new Uint8Array(await data.arrayBuffer()),
    ),
  addCode: async (file, code) =>
    request(
      IpcChannel.addCode,
      file,
      code.name,
      webUtils.getPathForFile(code),
      new Uint8Array(await code.arrayBuffer()),
    ),
  readCode: (file, path, first, last) => request(IpcChannel.readCode, file, path, first, last),
  showCode: (file, path) => request(IpcChannel.showCode, file, path),
  readData: (file, path) => request(IpcChannel.readData, file, path),
  saveImage: (file, name, data) => request(IpcChannel.saveImage, file, name, data),
  readImage: (file, image) => request(IpcChannel.readImage, file, image),
  addCitation: (file, doi) => request(IpcChannel.addCitation, file, doi),
  listVersions: (limit) => request(IpcChannel.listVersions, limit),
  saveVersion: (name) => request(IpcChannel.saveVersion, name),
  compareVersion: (id) => request(IpcChannel.compareVersion, id),
  restoreVersion: (id, file) => request(IpcChannel.restoreVersion, id, file),
  restorePassage: (file, passage) => request(IpcChannel.restorePassage, file, passage),
  switchBranch: (branch) => request(IpcChannel.switchBranch, branch),
  startBranch: (name, id) => request(IpcChannel.startBranch, name, id),
  renameBranch: (branch, name) => request(IpcChannel.renameBranch, branch, name),
  prepareMerge: (branch) => request(IpcChannel.prepareMerge, branch),
  mergeBranch: ({ from, into }, choices) =>
    request(IpcChannel.mergeBranch, { from, into }, choices),
  describeDocument: (file) => request(IpcChannel.describeDocument, file),
  compile: (file) => request(IpcChannel.compile, file),
  stopCompile: () => request(IpcChannel.stopCompile),
  savePdf: (rootFile, chooseAgain) => request(IpcChannel.savePdf, rootFile, chooseAgain),
  saveAllVersions: (rootFile) => request(IpcChannel.saveAllVersions, rootFile),
  saveNotesPdf: (rootFile) => request(IpcChannel.saveNotesPdf, rootFile),
  changeVersion: (rootFile, change) => request(IpcChannel.changeVersion, rootFile, change),
  savedPdf: (rootFile) => request(IpcChannel.savedPdf, rootFile),
  showSavedPdf: (rootFile) => request(IpcChannel.showSavedPdf, rootFile),
  sourceAt: (rootFile, page, x, y) => request(IpcChannel.sourceAt, rootFile, page, x, y),
  pdfAreaOf: (rootFile, file, line) => request(IpcChannel.pdfAreaOf, rootFile, file, line),
  openWebLink: (address) => request(IpcChannel.openWebLink, address),
  changeValue: (file, change) => request(IpcChannel.changeValue, file, change),
  readReview: () => request(IpcChannel.readReview),
  decideReview: (file, known, changes) => request(IpcChannel.decideReview, file, known, changes),
  keepReview: (files) => request(IpcChannel.keepReview, files),
  undoReview: (files) => request(IpcChannel.undoReview, files),
  documentChoices: (rootFile) => request(IpcChannel.documentChoices, rootFile),
  saveDocumentChoices: (rootFile, choices) =>
    request(IpcChannel.saveDocumentChoices, rootFile, choices),
  getSecondCopy: () => request(IpcChannel.getSecondCopy),
  chooseCopyFolder: () => request(IpcChannel.chooseCopyFolder),
  setSecondCopy: (isOn) => request(IpcChannel.setSecondCopy, isOn),
  copyNow: () => request(IpcChannel.copyNow),
  findCopies: () => request(IpcChannel.findCopies),
  findCopiesElsewhere: () => request(IpcChannel.findCopiesElsewhere),
  openCopy: (id) => request(IpcChannel.openCopy, id),
  onSecondCopy: (listener) => listen(IpcChannel.secondCopyState, listener),
  getSettings: () => request(IpcChannel.getSettings),
  saveSettings: (settings) => request(IpcChannel.saveSettings, settings),
  getAiAppConfig: () => request(IpcChannel.getAiAppConfig),
  showClaudeBundle: () => request(IpcChannel.showClaudeBundle),
  getVersion: () => request(IpcChannel.getVersion),
  getUpdateState: () => request(IpcChannel.getUpdateState),
  checkForUpdates: () => request(IpcChannel.checkForUpdates),
  restartToUpdate: () => request(IpcChannel.restartToUpdate),
  onUpdateState: (listener) => listen(IpcChannel.updateState, listener),
  onOpenRequest: (listener) => listen(IpcChannel.openRequest, () => listener()),
  onCompileProgress: (listener) => listen(IpcChannel.compileProgress, listener),
  onProjectChange: (listener) => listen(IpcChannel.projectChange, listener),
  onBeforeClose: (finish) =>
    listen(IpcChannel.beforeClose, () => {
      finish().then(
        () => ipcRenderer.send(IpcChannel.readyToClose, true),
        () => ipcRenderer.send(IpcChannel.readyToClose, false),
      );
    }),
};

contextBridge.exposeInMainWorld('reda', api);
