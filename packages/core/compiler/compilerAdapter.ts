/**
 * The interface that every LaTeX compiler in Reda must offer.
 *
 * The app and the MCP server only know this interface, never Tectonic itself, so an
 * installed MiKTeX or TeX Live can be added later without changing them (design rule 3).
 */

/** What the compiler is doing right now, for the status bar. */
export type CompileProgress =
  | { phase: 'compiling' }
  /** It takes long, so the user can stop it. compileDocument.ts reports this, not the compiler. */
  | { phase: 'still-compiling' }
  | { phase: 'downloading'; /** File being downloaded. */ file: string };

/** Instructions for one compile. */
export interface CompileRequest {
  /** Full path of the main document, the one with \documentclass. */
  texFile: string;
  /** Compiles this text in place of the content of texFile. */
  text?: string;
  /**
   * Folder for the results, relative to the document. Two programs that compile the same
   * document at the same time need different folders. The default is BUILD_FOLDER.
   */
  outputFolder?: string;
  /** Called whenever the phase changes, and for every file that is downloaded. */
  onProgress?: (progress: CompileProgress) => void;
  /** Aborting this signal ends the compiler program at once, e.g. when the app closes. */
  signal?: AbortSignal;
}

/** What came out of one compile. */
export interface CompileResult {
  /** True when the compiler produced a new PDF. */
  success: boolean;
  /** Where the PDF is (or would be, if the compile failed). */
  pdfPath: string;
  /** The LaTeX log file, or an empty string if the compiler stopped before writing one. */
  log: string;
  /** Everything the compiler printed, for problems that never reach the log. */
  output: string;
  /** Exit status of the program; null if it could not start or was stopped. */
  exitCode: number | null;
  durationMs: number;
  /** True when the download server could not be reached and only stored packages were used. */
  offline: boolean;
  /** Package files that are needed but were never downloaded (only when offline). */
  notDownloaded: string[];
  /** Plain-English reason when the compiler itself could not do its work. */
  problem?: string;
  /**
   * Full path of the user's file that the compiler was reading when it was stopped. Left out
   * when that is not certain.
   */
  readingFile?: string;
}

/** A LaTeX compiler that Reda can use. */
export interface CompilerAdapter {
  /** Name shown to the user, e.g. "Tectonic". */
  readonly name: string;
  /** Compiles one document. Problems in the document are reported, never thrown. */
  compile(request: CompileRequest): Promise<CompileResult>;
}
