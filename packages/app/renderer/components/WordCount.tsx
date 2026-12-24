/**
 * The number of words in the status bar.
 */

interface WordCountProps {
  words: number;
  /** Words in the selection; 0 without one. */
  selected: number;
}

const show = (value: number) => value.toLocaleString('en-US');

/** Draws the count. */
export function WordCount({ words, selected }: WordCountProps) {
  return (
    <span
      title="Words in the text, with headings and captions, but without equations, tables and citations."
      className="px-1 tabular-nums"
    >
      {selected > 0 && `${show(selected)} selected, `}
      {`${show(words)} word${words === 1 ? '' : 's'}`}
    </span>
  );
}
