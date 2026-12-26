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
export * from './compiler/compileLimit.ts';
export type { Diagnostic, FixEdit, QuickFix, Severity } from './diagnostics/diagnostic.ts';
export { formatForAi } from './explain/copyForAi.ts';
export { locateFix } from './explain/fixes.ts';
export type { BibliographyEntry, DocumentInfo } from './project/documentInfo.ts';
export { SHOWN_LINES, type AddedCode, type CodeResult } from './project/codeResult.ts';
export type { ImageResult } from './project/imageResult.ts';
export * from './backup/secondCopy.ts';
export type { SaveResult } from './project/saveResult.ts';
export * from './review/aiChange.ts';
export { layoutTree, type TreeLayout, type TreeLink } from './history/layoutTree.ts';
export { compareTexts, compareWords, type DiffPart, type Passage } from './history/compareTexts.ts';
export {
  chooseText,
  MERGE_CHOICES,
  type MergeChoice,
  type PassageConflict,
} from './history/mergeTexts.ts';
export type {
  Branch,
  FileChange,
  MergeEnds,
  MergePlan,
  MergeQuestion,
  Version,
  VersionKind,
  VersionList,
} from './history/version.ts';
export {
  AutoCompiler,
  DEFAULT_COMPILE_DELAY_MS,
  type AutoCompileOptions,
} from './scheduler/autoCompile.ts';
export * from './latex/scanLatex.ts';
export * from './latex/visualEdits.ts';
export type { AddedCitation, Bibliography } from './citation/addedCitation.ts';
export { findDoi } from './citation/doi.ts';
export * from './latex/chapters.ts';
export * from './latex/characters.ts';
export * from './latex/citation.ts';
export * from './latex/codeListing.ts';
export * from './latex/commands.ts';
export * from './latex/documentSettings.ts';
export * from './latex/documentTitle.ts';
export * from './latex/figure.ts';
export * from './latex/figureParts.ts';
export { partRows, type FigureRow } from './latex/figureRows.ts';
export type { FileUse, FileUses } from './latex/fileLinks.ts';
export * from './latex/formula.ts';
export * from './latex/listing.ts';
export * from './latex/noteFormat.ts';
export * from './latex/notes.ts';
export * from './latex/paper.ts';
export * from './latex/table.ts';
export * from './latex/tableGrid.ts';
export * from './latex/plot.ts';
export * from './latex/pastedTree.ts';
export { readPasted, type Pasted } from './latex/readPasted.ts';
export * from './latex/pasteFormatted.ts';
export * from './latex/versions.ts';
export * from './latex/linkedTable.ts';
export * from './latex/symbols.ts';
export * from './latex/symbolList.ts';
export * from './data/readData.ts';
export * from './search/findText.ts';
export * from './check/checkDocument.ts';
export * from './check/images.ts';
export { insertFloat } from './latex/insertFloat.ts';
export * from './latex/references.ts';
export * from './latex/targets.ts';
export * from './latex/quantities.ts';
export * from './latex/units.ts';
export * from './latex/unitSettings.ts';
export * from './latex/values.ts';
export * from './latex/visibleText.ts';
export * from './pdf/nearestLine.ts';
export * from './pdf/pdfLinks.ts';
export * from './pdf/pdfText.ts';
export * from './synctex/pdfPlace.ts';
