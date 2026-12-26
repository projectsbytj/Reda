import { describe, expect, it } from 'vitest';
import { QUICK_COMMANDS, searchQuickCommands } from './quickCommands.ts';

const first = (query: string) => searchQuickCommands(query)[0]?.label;

describe('searchQuickCommands', () => {
  it.each([
    ['new paragraph', 'New paragraph'],
    ['how do I add a paragraph?', 'New paragraph'],
    ['paragrahp', 'New paragraph'],
    ['paragaph', 'New paragraph'],
    ['add table', 'Table'],
    ['tables', 'Table'],
    ['add a row', 'Table row or column'],
    ['insert picture', 'Figure'],
    ['image', 'Figure'],
    ['heading', 'Section'],
    ['bullet points', 'Bullet list'],
    ['numbered list', 'Numbered list'],
    ['make text bold', 'Bold'],
    ['new page', 'Page break'],
    ['new line', 'Line break'],
    ['new document', 'New document'],
    ['cite a source', 'Citation'],
    ['math', 'Equation'],
    ['inline equation', 'Equation in the text'],
    ['fraction', 'Fraction'],
    ['greek', 'Greek letter'],
    ['font size', 'Font size'],
    ['margin', 'Margins'],
    ['double spacing', 'Line spacing'],
    ['export pdf', 'Save PDF'],
    ['search', 'Find and replace'],
    ['search all files', 'Find in all files'],
    ['replace everywhere', 'Find in all files'],
    ['new chapter', 'New chapter'],
    ['rename file', 'Rename this file'],
    ['delete a chapter', 'Delete this file'],
    ['search in pdf', 'Find in the PDF'],
    ['clickable link', 'Links in the PDF'],
    ['dark mode', 'Settings of Reda'],
    ['%', 'Special characters'],
    ['picture beside something else', 'Side by side'],
    ['two images next to each other', 'Side by side'],
    ['subfigure', 'Side by side'],
    ['table of contents', 'Table of contents'],
    ['list of symbols', 'Symbol list'],
    ['nomenclature', 'Symbol list'],
    ['note', 'Note'],
    ['add a comment', 'Note'],
    ['footnote', 'Footnote'],
    ['all notes', 'All notes'],
    ['pdf with notes', 'Save PDF with notes'],
    ['quantity with unit', 'Quantity with unit'],
    ['newton metre', 'Quantity with unit'],
    ['offer quantities', 'Offer quantities while typing'],
    ['import from google docs', 'Paste text from Word'],
  ])('finds "%s"', (query, label) => {
    expect(first(query)).toBe(label);
  });

  it('shows everything before a search, and nothing for unknown words', () => {
    expect(searchQuickCommands('  ')).toEqual(QUICK_COMMANDS);
    expect(searchQuickCommands('zebra')).toEqual([]);
  });
});

it('gives every command its own name', () => {
  const labels = QUICK_COMMANDS.map(({ label }) => label);
  expect(new Set(labels).size).toBe(labels.length);
});
