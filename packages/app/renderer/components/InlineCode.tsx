/**
 * Shows text in which `backticks` mark code, as the explanation rules write it.
 */

/** Renders the parts between backticks as code. */
export function InlineCode({ text }: { text: string }) {
  // Splitting at the backticks puts the code at every second position.
  return text.split('`').map((part, index) =>
    index % 2 === 1 ? (
      <code key={index} className="rounded-xs bg-muted px-1 font-mono text-[0.92em]">
        {part}
      </code>
    ) : (
      part
    ),
  );
}
