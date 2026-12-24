/** Tests the many shapes of data files. */

import { describe, expect, it } from 'vitest';
import { decodeData, readData } from './readData.ts';

const columnsOf = (text: string) =>
  readData(text)!.columns.map(({ index, name, values }) => [index, name, ...values]);

describe('readData', () => {
  it('reads commas with names', () => {
    const data = readData('Time (s),Force\n0,1.5\n1,2e3\n');
    expect(data).toMatchObject({ separator: ',', hasNames: true, linesBefore: 1, rowCount: 2 });
    expect(data!.cells).toEqual([
      ['Time (s)', 'Force'],
      ['0', '1.5'],
      ['1', '2e3'],
    ]);
    expect(columnsOf('Time (s),Force\n0,1.5\n1,2e3\n')).toEqual([
      [0, 'Time (s)', 0, 1],
      [1, 'Force', 1.5, 2000],
    ]);
  });

  it('reads semicolons with decimal commas', () => {
    const text = '\uFEFFZeit;"Kraft; kN"\r\n0,5;1\r\n1;-2,5\r\n\r\n';
    expect(readData(text)).toMatchObject({ separator: ';', hasDecimalComma: true });
    expect(columnsOf(text)).toEqual([
      [0, 'Zeit', 0.5, 1],
      [1, 'Kraft; kN', 1, -2.5],
    ]);
  });

  it('joins names with a line of units, and skips notes above them', () => {
    const text = 'Sensor 5\nMade by hand\nTime\tSpeed\n[s]\tm/s\n1\t2\n2\t3';
    expect(readData(text)).toMatchObject({ linesBefore: 4 });
    expect(columnsOf(text).map((column) => column[1])).toEqual(['Time (s)', 'Speed (m/s)']);
  });

  it('reads a file without names', () => {
    expect(readData('1,2\n3,4')).toMatchObject({ hasNames: false, linesBefore: 0, rowCount: 2 });
    expect(columnsOf('1,2\n3,4')[0]).toEqual([0, 'Column 1', 1, 3]);
  });

  it('leaves out columns with text, and keeps gaps', () => {
    expect(columnsOf('a,b,c,d\n1,x,,2\n2,y,5,\n')).toEqual([
      [0, 'a', 1, 2],
      [2, 'c', null, 5],
      [3, 'd', 2, null],
    ]);
  });

  it('has no columns for a plot when LaTeX would split a cell', () => {
    expect(readData('a,b,c\n"x, y",1,2\n"z",2,3')!.columns).toEqual([]);
  });

  it('refuses what is not a table', () => {
    expect(readData('Just some text.')).toBeNull();
    expect(readData('')).toBeNull();
    expect(readData('only\n1\n2')).toBeNull();
  });

  it('reads a table of words', () => {
    const data = readData('Name,City\nA,B\nC,D')!;
    expect(data).toMatchObject({ hasNames: true, columns: [], rowCount: 2 });
    expect(data.cells).toHaveLength(3);
  });

  it('decodes old Windows files', () => {
    expect(decodeData(Uint8Array.from([0xb0, 0x43]))).toBe('°C');
    expect(decodeData(new TextEncoder().encode('°C'))).toBe('°C');
  });
});
