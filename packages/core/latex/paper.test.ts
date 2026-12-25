/**
 * Tests which paper a new document gets.
 */

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readSettingsOf } from './documentSettings.ts';
import { isPaper, PAPERS, paperForRegion, withPaper } from './paper.ts';

describe('paperForRegion', () => {
  it.each([
    ['US', 'de-DE', 'letterpaper'],
    ['CA', 'fr-CA', 'letterpaper'],
    ['ph', '', 'letterpaper'],
    ['SE', 'en-US', 'a4paper'],
    ['', 'en-US', 'letterpaper'],
    ['', 'es_MX.UTF-8', 'letterpaper'],
    ['', 'sr-Latn-RS', 'a4paper'],
    ['', 'en', 'a4paper'],
    ['', 'C', 'a4paper'],
  ])('country "%s", locale "%s": %s', (country, locale, paper) => {
    expect(paperForRegion(country, locale)).toBe(paper);
  });
});

describe('isPaper', () => {
  it('accepts only the two sizes', () => {
    expect([...PAPERS, 'legalpaper', null].map(isPaper)).toEqual([true, true, false, false]);
  });
});

describe('withPaper', () => {
  const templates = path.join(import.meta.dirname, '../../app/templates');

  it.each(fs.readdirSync(templates))('sets the paper of the template %s', (name) => {
    const text = fs.readFileSync(path.join(templates, name, 'main.tex'), 'utf8');
    expect(withPaper(text, 'a4paper')).toBe(text);
    const letter = withPaper(text, 'letterpaper');
    // The settings panel must show the same paper.
    expect(readSettingsOf(letter)?.paper).toEqual({ value: 'letterpaper', isCustom: false });
    expect(letter).not.toContain('a4paper');
  });

  it('adds the paper if there is none', () => {
    const text = '\\documentclass{article}\n\\begin{document}\n\\end{document}\n';
    expect(withPaper(text, 'a4paper')).toBe(text.replace('ss{', 'ss[a4paper]{'));
  });
});
