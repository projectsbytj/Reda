/**
 * The settings of the open document: its title, the page and the text. It is a panel and not a
 * window, so that the PDF beside it shows the effect of every choice.
 */

import { Code, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  NO_DATE,
  readLength,
  readSettingsOf,
  TODAY,
  type Setting,
  type SettingName,
  type VersionChange,
} from '@reda/core/browser';
import { Button } from './ui/button.tsx';
import { VersionSettings } from './VersionSettings.tsx';

interface DocumentSettingsPanelProps {
  /** The text of the open file. */
  text: string;
  openFile: string;
  /** The main document, whose settings count for an included file; null if it is not known. */
  rootFile: string | null;
  /** The texts of the other files of the document. */
  otherTexts: readonly string[];
  onChange: (name: SettingName, value: string) => void;
  onChangeVersion: (change: VersionChange) => void;
  onOpenRoot: (file: string) => void;
  onEditCode: () => void;
  onClose: () => void;
}

type Options = readonly (readonly [value: string, label: string])[];

const FONT_SIZES: Options = [
  ['', '10 pt'],
  ['11pt', '11 pt'],
  ['12pt', '12 pt'],
];
const PAPERS: Options = [
  ['a4paper', 'A4'],
  ['letterpaper', 'US Letter'],
];
const MARGINS: Options = [
  ['', 'Standard (wide)'],
  ['1.5cm', 'Narrow (1.5 cm)'],
  ['2.5cm', 'Normal (2.5 cm)'],
  ['1in', '1 inch'],
];
const SPACINGS: Options = [
  ['', 'Single'],
  ['1.15', '1.15'],
  ['1.5', 'One and a half'],
  ['2', 'Double'],
];
const COLUMNS: Options = [
  ['1', 'One'],
  ['2', 'Two'],
];
const PAGE_NUMBERS: Options = [
  ['', 'Shown'],
  ['none', 'None'],
];
const DATES: Options = [
  [TODAY, 'Today'],
  [NO_DATE, 'No date'],
];
const CITATION_STYLES: Options = [
  ['unsrt', '[1], in the order of the text'],
  ['plain', '[1], sorted by author'],
  ['ieeetr', '[1], IEEE'],
  ['alpha', '[WC53], letters and year'],
  ['apalike', '[Watson, 1953], author and year'],
];

const CONTROL =
  'h-7 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 [input&]:read-only:opacity-60';

/** One labelled setting. */
function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-0.5 block text-xs text-muted-foreground">
        {label}
      </label>
      {children(id)}
    </div>
  );
}

/** A text that is used when the field is left or Enter is pressed. */
function TextField({
  label,
  setting: { value, isCustom },
  onChange,
}: {
  label: string;
  setting: Setting;
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label}>
      {(id) => (
        <input
          // A change from elsewhere, such as undo, shows the new text.
          key={value}
          id={id}
          type="text"
          defaultValue={value}
          readOnly={isCustom}
          title={isCustom ? 'This has formatting. Change it with "Edit code".' : undefined}
          className={CONTROL}
          onBlur={({ target }) => {
            if (!isCustom && target.value.trim() !== value) onChange(target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />
      )}
    </Field>
  );
}

/** A list of choices, which can end with "Other" for a value that the user types. */
function ChoiceField({
  label,
  setting: { value, isCustom },
  options,
  other,
  disabled,
  title,
  onChange,
}: {
  label: string;
  setting: Setting;
  options: Options;
  /** Checks a typed value. Returns null if LaTeX could not use it. */
  other?: { placeholder: string; read: (typed: string) => string | null };
  disabled?: boolean;
  title?: string;
  onChange: (value: string) => void;
}) {
  const [isTyping, setIsTyping] = useState(false);
  const [isWrong, setIsWrong] = useState(false);
  const isListed = !isCustom && options.some(([option]) => option === value);
  const isOther = other !== undefined && (isTyping || (!isListed && !isCustom));
  const use = (input: HTMLInputElement) => {
    if (input.value.trim() === '' || input.value === value) {
      setIsTyping(false);
      setIsWrong(false);
      return;
    }
    const read = other?.read(input.value) ?? null;
    setIsWrong(read === null);
    if (read === null) return;
    setIsTyping(false);
    onChange(read);
  };
  return (
    <Field label={label}>
      {(id) => (
        <>
          <select
            id={id}
            value={isOther ? 'other' : isListed ? value : 'custom'}
            disabled={disabled}
            title={title}
            className={CONTROL}
            onChange={({ target }) => {
              setIsWrong(false);
              setIsTyping(target.value === 'other');
              if (target.value !== 'other') onChange(target.value);
            }}
          >
            {!isListed && !isOther && (
              <option value="custom" disabled>
                {value ? `Custom: ${value}` : 'Not set'}
              </option>
            )}
            {options.map(([option, name]) => (
              <option key={option} value={option}>
                {name}
              </option>
            ))}
            {other && <option value="other">Other…</option>}
          </select>
          {isOther && (
            <input
              key={value}
              type="text"
              autoFocus={isTyping}
              aria-label={`${label}, other`}
              aria-invalid={isWrong}
              defaultValue={isListed ? '' : value}
              placeholder={other.placeholder}
              className={`mt-1 ${CONTROL} aria-invalid:border-destructive`}
              onBlur={({ target }) => use(target)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') use(event.currentTarget);
              }}
            />
          )}
        </>
      )}
    </Field>
  );
}

/** Shows the panel. */
export function DocumentSettingsPanel({
  text,
  openFile,
  rootFile,
  otherTexts,
  onChange,
  onChangeVersion,
  onOpenRoot,
  onEditCode,
  onClose,
}: DocumentSettingsPanelProps) {
  const settings = useMemo(() => readSettingsOf(text), [text]);
  const section = useRef<HTMLElement>(null);
  // So that the keyboard works at once, and Escape closes the panel.
  useEffect(() => section.current?.querySelector<HTMLElement>('input, button')?.focus(), []);
  const set = (name: SettingName) => (value: string) => onChange(name, value);
  // LaTeX makes no difference between these, so the lists do not either.
  const plain = (setting: Setting, standard: string) =>
    setting.value === standard && !setting.isCustom ? { ...setting, value: '' } : setting;

  return (
    <section
      ref={section}
      aria-label="Document settings"
      className="max-h-[55%] shrink-0 overflow-y-auto border-b bg-muted/40 px-3 py-2"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <div className="mb-2 flex items-center gap-2">
        <h2 className="text-sm font-semibold">Document settings</h2>
        {settings && (
          <Button variant="ghost" size="sm" className="ml-auto h-6" onClick={onEditCode}>
            <Code /> Edit code
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          className={settings ? 'h-6' : 'ml-auto h-6'}
          title="Close (Escape)"
          aria-label="Close"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      {!settings && rootFile && rootFile !== openFile && (
        <p className="pb-1">
          This file is a part of {rootFile}, which has the settings.{' '}
          <Button variant="outline" size="sm" className="h-6" onClick={() => onOpenRoot(rootFile)}>
            Open {rootFile}
          </Button>
        </p>
      )}
      {!settings && (!rootFile || rootFile === openFile) && (
        <p className="pb-1">
          This file has no settings, because it has no <code>\begin{'{document}'}</code>.
        </p>
      )}
      {settings && (
        <>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] items-start gap-x-3 gap-y-2">
            <TextField label="Title" setting={settings.title} onChange={set('title')} />
            <TextField label="Author" setting={settings.author} onChange={set('author')} />
            <ChoiceField
              label="Date"
              setting={settings.date.value ? settings.date : { value: TODAY, isCustom: false }}
              options={DATES}
              other={{
                placeholder: 'For example 1 May 2027',
                read: (typed) => typed.trim() || null,
              }}
              onChange={set('date')}
            />
            <ChoiceField
              label="Paper"
              setting={settings.paper}
              options={settings.paper.value ? PAPERS : [['', 'US Letter (standard)'], ...PAPERS]}
              onChange={set('paper')}
            />
            <ChoiceField
              label="Margins"
              setting={settings.margin}
              options={MARGINS}
              other={{ placeholder: 'For example 2 cm', read: readLength }}
              onChange={set('margin')}
            />
            <ChoiceField
              label="Font size"
              setting={plain(settings.fontSize, '10pt')}
              options={FONT_SIZES}
              onChange={set('fontSize')}
            />
            <ChoiceField
              label="Line spacing"
              setting={plain(settings.lineSpacing, '1')}
              options={SPACINGS}
              onChange={set('lineSpacing')}
            />
            <ChoiceField
              label="Columns"
              setting={settings.columns}
              options={COLUMNS}
              onChange={set('columns')}
            />
            <ChoiceField
              label="Page numbers"
              setting={settings.pageNumbers}
              options={PAGE_NUMBERS}
              onChange={set('pageNumbers')}
            />
            <ChoiceField
              label="Citations"
              setting={settings.citationStyle}
              options={CITATION_STYLES}
              disabled={!settings.hasReferences || settings.citationStyle.isCustom}
              title={
                settings.hasReferences
                  ? undefined
                  : 'This document has no list of references yet. Paste a DOI to start one.'
              }
              onChange={set('citationStyle')}
            />
          </div>
          <VersionSettings text={text} otherTexts={otherTexts} onChange={onChangeVersion} />
          {settings.custom.length > 0 && (
            <details className="mt-2 text-xs">
              <summary className="cursor-pointer text-muted-foreground">
                Custom ({settings.custom.length}), changed with &quot;Edit code&quot;
              </summary>
              <ul className="mt-1 space-y-0.5">
                {settings.custom.map((code, index) => (
                  <li key={index} className="truncate font-mono" title={code}>
                    {code}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
