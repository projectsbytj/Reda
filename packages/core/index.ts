/**
 * Public entry point of @reda/core.
 *
 * The app and the MCP server import everything from here, never from the files inside, so
 * those files can be reorganised without breaking either of them. Parts that also work in
 * a browser page are listed in browser.ts.
 */

export * from './browser.ts';
export { compileDocument, diagnose, type CompiledDocument } from './compileDocument.ts';
export { BUILD_FOLDER, TectonicAdapter } from './compiler/tectonicAdapter.ts';
export {
  TECTONIC_VERSION,
  tectonicExecutablePath,
  tectonicPlatformKey,
} from './compiler/tectonicLocation.ts';
export { listProjectFiles, ProjectFileError, resolveInside } from './project/projectFiles.ts';
export { chooseStartFile, findRootDocument, isMainDocument } from './project/rootDocument.ts';
export { TrackedFiles } from './project/trackedFiles.ts';
export { watchProject } from './project/watchProject.ts';
