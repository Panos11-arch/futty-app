// The app icons follow the phone's light or dark mode (Panos, 16 December):
// black and white for Basic, mint (logoMint) for Premium. The artwork is in
// assets/images (assets/images/BRAND-PLACEHOLDERS.md).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { lightPalette } from '@/constants/futty-theme';
import { decodePng } from '@/scripts/logo/logo';

const ROOT = join(__dirname, '..', '..');
const app = JSON.parse(readFileSync(join(ROOT, 'app.json'), 'utf8')).expo;

type AlternateIcon = {
  name: string;
  ios: { light: string; dark: string; tinted: string };
  android: { foregroundImage: string; backgroundColor: string };
};
type Plugin = string | [string, unknown];
const alternate = (app.plugins as Plugin[]).find((p) => Array.isArray(p) && p[0] === 'expo-alternate-app-icons') as [
  string,
  AlternateIcon[],
];
const premium = alternate[1].find((icon) => icon.name === 'Premium')!;

const png = (file: string) => decodePng(readFileSync(join(ROOT, file)));
const hex = (r: number, g: number, b: number) =>
  `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`.toUpperCase();

/** The colour at the top-left corner (the background) and the colours of every opaque pixel. */
function colours(file: string) {
  const { data } = png(file);
  const seen = new Set<string>();
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] === 255) seen.add(hex(data[i], data[i + 1], data[i + 2]));
  return { corner: hex(data[0], data[1], data[2]), seen };
}

describe('Basic (iOS)', () => {
  it('is icon-light.png in light mode and icon-dark.png in dark mode', () => {
    expect(app.ios.icon).toEqual({
      light: './assets/images/icon-light.png',
      dark: './assets/images/icon-dark.png',
    });
  });

  it('keeps one top-level icon (icon-light.png) for anything that needs one file', () => {
    expect(app.icon).toBe('./assets/images/icon-light.png');
  });
});

describe('Premium (iOS alternate icon)', () => {
  // expo-alternate-app-icons 11.0.0 takes the variants only with all three keys.
  it('is icon-premium-light.png in light mode and icon-premium-dark.png in dark (and tinted) mode', () => {
    expect(premium.ios).toEqual({
      light: './assets/images/icon-premium-light.png',
      dark: './assets/images/icon-premium-dark.png',
      tinted: './assets/images/icon-premium-dark.png',
    });
  });
});

describe('Android', () => {
  it('Basic: the black F on white', () => {
    expect(app.android.adaptiveIcon.backgroundColor).toBe(lightPalette.logoWhite);
    const { data } = png(app.android.adaptiveIcon.foregroundImage);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] !== 0 || data[i + 1] !== 0 || data[i + 2] !== 0) throw new Error(`pixel ${i / 4} is not black`);
    }
  });

  it('Premium: the mint F on black', () => {
    expect(premium.android.backgroundColor).toBe(lightPalette.logoBlack);
    const { data } = png(premium.android.foregroundImage);
    let mint = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 255) {
        expect(hex(data[i], data[i + 1], data[i + 2])).toBe(lightPalette.logoMint);
        mint++;
      }
    }
    expect(mint).toBeGreaterThan(0);
  });
});

describe('the artwork', () => {
  it.each([
    ['icon-light.png', '#FFFFFF', '#000000'],
    ['icon-dark.png', '#000000', '#FFFFFF'],
    ['icon-premium-light.png', '#FFFFFF', '#00FF9C'],
    ['icon-premium-dark.png', '#000000', '#00FF9C'],
  ])('%s is opaque, with the F in its colour on its background', (file, background, f) => {
    const image = png(`assets/images/${file}`);
    for (let i = 3; i < image.data.length; i += 4) {
      if (image.data[i] !== 255) throw new Error(`pixel ${(i - 3) / 4} is not opaque`);
    }
    const { corner, seen } = colours(`assets/images/${file}`);
    expect(corner).toBe(background);
    expect(seen.has(f)).toBe(true);
  });

  it('the old Premium icon is gone', () => {
    expect(existsSync(join(ROOT, 'assets/images/icon-premium.png'))).toBe(false);
  });
});
