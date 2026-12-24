/**
 * The questions of a merge: each passage that two branches have changed in different ways, with
 * the texts to choose from. The document changes only after all are answered.
 */

import { GitMerge } from 'lucide-react';
import { useId, useState } from 'react';
import {
  chooseText,
  compareWords,
  type MergeChoice,
  type MergePlan,
  type MergeQuestion,
} from '@reda/core/browser';
import { Button } from './ui/button.tsx';
import { ChangedWords } from './VersionChanges.tsx';

interface MergePanelProps {
  plan: MergePlan;
  busy: boolean;
  onMerge: (choices: MergeChoice[]) => void;
  onCancel: () => void;
}

/** Draws the questions. */
export function MergePanel({ plan, busy, onMerge, onCancel }: MergePanelProps) {
  const { from, into, files, questions } = plan;
  const [choices, setChoices] = useState<(MergeChoice | undefined)[]>(() =>
    questions.map(() => undefined),
  );
  const answered = choices.filter((choice) => choice !== undefined);
  const left = questions.length - answered.length;
  const certain = files.filter((file) => !questions.some((question) => question.file === file));

  return (
    <div
      role="group"
      aria-label={`Merge ${from.name} into ${into.name}`}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        // Only the merge is cancelled; the history stays open.
        event.stopPropagation();
        onCancel();
      }}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <p>
          {questions.length === 1
            ? 'Both branches have changed the same place. Choose what to keep.'
            : `Both branches have changed the same ${questions.length} places. Choose what to keep in each.`}{' '}
          Everything else is merged by itself.
        </p>
        <p className="mt-1 mb-3 text-xs text-muted-foreground">
          <ins className="diff-added">Added</ins> and <del className="diff-removed">removed</del>{' '}
          since the branches went separate ways.
        </p>
        {questions.map((question, index) => (
          <Question
            key={index}
            question={question}
            plan={plan}
            choice={choices[index]}
            onChoose={(choice) => setChoices(choices.with(index, choice))}
          />
        ))}
        {certain.length > 0 && (
          <p className="text-xs text-muted-foreground">
            Merged without a question: {certain.join(', ')}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2 border-t px-3 py-2">
        <span role="status" className="mr-auto text-xs text-muted-foreground">
          {left === 0 ? 'Everything is chosen.' : `${left} of ${questions.length} left to choose`}
        </span>
        <Button variant="outline" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" disabled={busy || left > 0} onClick={() => onMerge(answered)}>
          <GitMerge /> Merge
        </Button>
      </div>
    </div>
  );
}

/** One place with its choices. */
function Question({
  question: { file, passage },
  plan: { from, into },
  choice,
  onChoose,
}: {
  question: MergeQuestion;
  plan: MergePlan;
  choice: MergeChoice | undefined;
  onChoose: (choice: MergeChoice) => void;
}) {
  const group = useId();
  const options: { value: MergeChoice; label: string }[] = [
    { value: 'ours', label: `Keep ${into.name}` },
    { value: 'theirs', label: `Keep ${from.name}` },
  ];
  // With one side deleted, both together would be the same as the other side.
  if (passage && passage.ours !== '' && passage.theirs !== '') {
    options.push({ value: 'both', label: 'Keep both, one after the other' });
  }

  const textOf = (value: MergeChoice) => {
    if (!passage) return null;
    if (value === 'both') return chooseText(passage, 'both');
    const text = chooseText(passage, value);
    if (text === '' && passage.base === '') return 'Nothing is here.';
    return <ChangedWords parts={compareWords(passage.base, text)} />;
  };

  return (
    <fieldset className="mb-4 border">
      <legend className="ml-2 px-1 text-xs">
        <strong>{file}</strong>
        {passage ? `, line ${passage.line}` : ', the whole file'}
      </legend>
      {options.map(({ value, label }) => (
        <label
          key={value}
          className="flex cursor-pointer items-start gap-2 border-b px-3 py-2 last:border-b-0 hover:bg-accent has-checked:bg-accent"
        >
          <input
            type="radio"
            name={group}
            checked={choice === value}
            onChange={() => onChoose(value)}
            className="mt-0.5"
          />
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-semibold">{label}</span>
            {passage && (
              <span className="mt-1 block leading-relaxed wrap-anywhere whitespace-pre-wrap">
                {textOf(value)}
              </span>
            )}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
