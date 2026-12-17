/**
 * Tests for tectonicLocation.ts: both operating systems get the right path,
 * no matter which one the tests run on.
 */

import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { tectonicExecutablePath, tectonicPlatformKey } from './tectonicLocation.ts';

describe('tectonicPlatformKey', () => {
  it('joins the Node.js platform and processor names', () => {
    expect(tectonicPlatformKey('linux', 'x64')).toBe('linux-x64');
  });
});

describe('tectonicExecutablePath', () => {
  // path.join in the expected values keeps the slashes right on both systems.
  it('adds .exe on Windows', () => {
    expect(tectonicExecutablePath('vendor', 'win32', 'x64')).toBe(
      path.join('vendor', 'win32-x64', 'tectonic.exe'),
    );
  });

  it('has no file extension on Linux', () => {
    expect(tectonicExecutablePath('vendor', 'linux', 'x64')).toBe(
      path.join('vendor', 'linux-x64', 'tectonic'),
    );
  });
});
