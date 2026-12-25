import { expect, it } from 'vitest';
import { readDestination, webAddress } from './pdfLinks.ts';

const page = { num: 3, gen: 0 };

it.each([
  [[page, { name: 'XYZ' }, 72, 598.4, null], { page, left: 72, top: 598.4 }],
  [[page, { name: 'XYZ' }, null, null, 0], { page, left: null, top: null }],
  [[page, { name: 'FitH' }, 598.4], { page, left: null, top: 598.4 }],
  [[page, { name: 'FitV' }, 72], { page, left: 72, top: null }],
  [[page, { name: 'FitR' }, 1, 2, 3, 4], { page, left: 1, top: 4 }],
  [[0, { name: 'Fit' }], { page: 0, left: null, top: null }],
  [[page, { name: 'toString' }], null],
  [[null, { name: 'Fit' }], null],
  [[page], null],
  ['section.1', null],
  [null, null],
])('reads the destination %j', (destination, place) => {
  expect(readDestination(destination)).toEqual(place);
});

it.each([
  ['https://example.com/a_b?x=1&y=2#z', 'https://example.com/a_b?x=1&y=2#z'],
  ['HTTP://Example.com', 'http://example.com/'],
  ['mailto:me@example.com?subject=Hi', 'mailto:me@example.com?subject=Hi'],
  // The address that is shown must be the real one, also with letters that look alike.
  ['https://еxample.com/', 'https://xn--xample-2of.com/'],
  ['mailto:me@example.com?attach=/etc/passwd', null],
  ['mailto:me@example.com?subject=a&%61ttachment=/etc/passwd', null],
  ['file:///etc/passwd', null],
  ['javascript:alert(1)', null],
  ['ftp://example.com', null],
  ['ms-settings:privacy', null],
  ['//example.com', null],
  ['calc.exe', null],
  ['', null],
])('checks the address %s', (address, allowed) => {
  expect(webAddress(address)).toBe(allowed);
});
