// The native launch screen follows the phone's light or dark mode (Panos,
// 16 December): plain white in light mode, plain black in dark mode, with no
// logo. The animation (components/launch/kickoff-splash.tsx) then draws the
// logo on the same colour.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { lightPalette } from '@/constants/futty-theme';
import { decodePng } from '@/scripts/logo/logo';

const ROOT = join(__dirname, '..', '..');
const app = JSON.parse(readFileSync(join(ROOT, 'app.json'), 'utf8')).expo;

type Plugin = string | [string, Record<string, unknown>];
const splash = (app.plugins as Plugin[]).find((p) => Array.isArray(p) && p[0] === 'expo-splash-screen') as [
  string,
  { image?: string; backgroundColor?: string; dark?: { image?: string; backgroundColor?: string } },
];

describe('the native launch screen', () => {
  it('is pure white in light mode', () => {
    expect(splash[1].backgroundColor).toBe(lightPalette.logoWhite);
    expect(splash[1].backgroundColor).toBe('#FFFFFF');
  });

  it('is pure black in dark mode', () => {
    expect(splash[1].dark?.backgroundColor).toBe(lightPalette.logoBlack);
    expect(splash[1].dark?.backgroundColor).toBe('#000000');
  });

  // iOS shows the dark launch screen only when the app follows the phone.
  it('follows the phone: userInterfaceStyle is automatic', () => {
    expect(app.userInterfaceStyle).toBe('automatic');
  });

  // The plugin always points Android 12+ at a splash drawable, so it gets
  // an image: one with nothing in it.
  it.each([
    ['light', () => splash[1].image],
    ['dark', () => splash[1].dark?.image],
  ])('shows no logo in %s mode: its image is fully transparent', (_mode, image) => {
    const file = image();
    expect(file).toBeDefined();
    const png = decodePng(readFileSync(join(ROOT, file!)));
    for (let i = 3; i < png.data.length; i += 4) {
      if (png.data[i] !== 0) throw new Error(`pixel ${(i - 3) / 4} is not transparent`);
    }
  });
});
