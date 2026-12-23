/**
 * Tests reading and filling in the title and the author of a document.
 */

import { describe, expect, it } from 'vitest';
import { documentTitle, fileNameFor, fillTemplate } from './documentTitle.ts';

describe('fillTemplate', () => {
  const template = '% \\title{no}\n\\title{Document Title}\n\\author{Your Name}\nby Your Name';

  it('writes the title and the author, with special characters', () => {
    expect(fillTemplate(template, { title: 'Cost & 50% $', author: 'A. B.' })).toBe(
      '% \\title{no}\n\\title{Cost \\& 50\\% \\$}\n\\author{A. B.}\nby A. B.',
    );
  });

  it('keeps the example text when nothing was typed', () => {
    expect(fillTemplate(template, { title: ' ', author: '' })).toBe(template);
  });

  it("replaces the example text of the user's own template", () => {
    const own = '\\title[Short]{\\textbf{Course} 101}\n\\author{Nobody}';
    expect(fillTemplate(own, { title: 'Beams', author: 'Me' })).toBe(
      '\\title[Short]{Beams}\n\\author{Me}',
    );
  });

  it('writes $ and & literally, not as a pattern', () => {
    expect(fillTemplate('Your Name', { title: '', author: "$& $'" })).toBe("\\$\\& \\$'");
  });
});

describe('documentTitle', () => {
  it.each([
    ['\\title{Beams}', 'Beams'],
    ['\\title{\\textbf{Beams} \\\\ \\large and 50\\% more}', 'Beams and 50% more'],
    ['\\title{A {nested} title}', 'A nested title'],
    ['% \\title{Old}\n\\title{New}', 'New'],
    ['\\title{}', null],
    ['\\title{never closed', null],
    ['No title', null],
  ])('reads %j', (text, title) => expect(documentTitle(text)).toBe(title));
});

describe('fileNameFor', () => {
  it.each([
    ['Lab 3: Beams / Bars?', 'Lab 3 Beams Bars'],
    ['..hidden.', 'hidden'],
    ['CON', 'Document'],
    ['???', 'Document'],
    ['Brücke', 'Brücke'],
  ])('turns %j into %j', (title, name) => expect(fileNameFor(title, 'Document')).toBe(name));
});
