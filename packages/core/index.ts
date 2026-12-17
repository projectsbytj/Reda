/**
 * Public entry point of @reda/core.
 *
 * The app and the MCP server import everything from here, never from the files
 * inside, so those files can be reorganised without breaking either of them.
 */

export {
  TECTONIC_VERSION,
  tectonicExecutablePath,
  tectonicPlatformKey,
} from './compiler/tectonicLocation.ts';
export type { Diagnostic, QuickFix, Severity } from './diagnostics/diagnostic.ts';
