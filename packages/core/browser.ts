/**
 * The part of @reda/core that the interface may use, imported as "@reda/core/browser".
 *
 * The interface runs in a sandboxed page without Node.js, so nothing listed here may use
 * files, paths or programs.
 */

export type {
  CompileProgress,
  CompilerAdapter,
  CompileRequest,
  CompileResult,
} from './compiler/compilerAdapter.ts';
export type { Diagnostic, QuickFix, Severity } from './diagnostics/diagnostic.ts';
export { formatForClaude } from './explain/copyForClaude.ts';
export type { SaveResult } from './project/saveResult.ts';
export {
  AutoCompiler,
  DEFAULT_COMPILE_DELAY_MS,
  type AutoCompileOptions,
} from './scheduler/autoCompile.ts';
