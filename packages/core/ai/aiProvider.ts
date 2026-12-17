/**
 * The interface for AI features inside Reda itself. Nothing uses it yet.
 *
 * Assistants currently work on documents from their own app, through the MCP server. If
 * Reda ever gets a built-in AI feature, it must go through this interface, so that no
 * feature depends on one company (design rule 6).
 */

/** A service or local model that answers questions. */
export interface AiProvider {
  /** Name shown to the user. */
  readonly name: string;
  /** Answers one question. Aborting the signal cancels it. */
  ask(question: string, signal?: AbortSignal): Promise<string>;
}
