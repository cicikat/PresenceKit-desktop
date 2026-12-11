import { describe, expect, it } from 'vitest';
import packagedDark from '../../../public/themes/dark/theme.json';
import { DARK_THEME } from './builtinThemes';
import { REQUIRED_TOKENS } from './contract';

function luminance(hex: string): number {
  const rgb = hex.slice(1).match(/../g)!.map(value => {
    const channel = parseInt(value, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}

function contrast(a: string, b: string): number {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

describe('built-in night palette', () => {
  it('ships the same complete palette with and without native theme resources', () => {
    expect(packagedDark.tokens).toEqual(DARK_THEME.tokens);
    for (const token of REQUIRED_TOKENS) expect(packagedDark.tokens[token]).toBeTruthy();
  });
  it('keeps text readable on chat, sidebar, settings and tinted cards', () => {
    const tokens = DARK_THEME.tokens;
    for (const surface of ['--paper', '--paper-2', '--paper-3', '--green-soft', '--copper-soft', '--blue-soft']) {
      for (const ink of ['--ink', '--ink-2', '--ink-3']) {
        expect(contrast(tokens[ink], tokens[surface]), `${ink} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrast(tokens['--on-forest-2']!, tokens['--forest']!)).toBeGreaterThanOrEqual(4.5);
  });
});
