// FMT: a game format in the app's language. English stays "5-a-side"; Greek
// shows «5x5» (Dimitris). Stored values never change: the helper reads the
// three forms a format comes in (a '5-a-side' string, a "5" string and a
// DREAM_FORMATS number) and returns anything else as it was sent.
import { i18n } from '@/lib/i18n';
import { byFormatSize, formatSize, gameFormatLabel } from '@/lib/i18n/game-format';

afterEach(async () => {
  await i18n.changeLanguage('en');
});

const SIZES = [5, 6, 7, 9, 11] as const;

describe('gameFormatLabel', () => {
  it.each(SIZES)('%i: English "N-a-side" from every form', (n) => {
    expect(gameFormatLabel(`${n}-a-side`)).toBe(`${n}-a-side`);
    expect(gameFormatLabel(n)).toBe(`${n}-a-side`);
    expect(gameFormatLabel(String(n))).toBe(`${n}-a-side`);
  });

  it.each(SIZES)('%i: Greek «NxN» from every form', async (n) => {
    await i18n.changeLanguage('el');
    expect(gameFormatLabel(`${n}-a-side`)).toBe(`${n}x${n}`);
    expect(gameFormatLabel(n)).toBe(`${n}x${n}`);
    expect(gameFormatLabel(String(n))).toBe(`${n}x${n}`);
  });

  it('a format Futty has no words for shows as the server sent it, in both languages', async () => {
    for (const lang of ['en', 'el'] as const) {
      await i18n.changeLanguage(lang);
      expect(gameFormatLabel('8-a-side')).toBe('8-a-side');
      expect(gameFormatLabel('futsal')).toBe('futsal');
      expect(gameFormatLabel(8)).toBe('8');
      expect(gameFormatLabel('')).toBe('');
    }
  });

  it('follows a live language switch (no words fixed at import)', async () => {
    expect(gameFormatLabel('7-a-side')).toBe('7-a-side');
    await i18n.changeLanguage('el');
    expect(gameFormatLabel('7-a-side')).toBe('7x7');
    await i18n.changeLanguage('en');
    expect(gameFormatLabel('7-a-side')).toBe('7-a-side');
  });
});

describe('formatSize and byFormatSize (WORDS-GREEK-GAMES)', () => {
  it('reads the players per side from every form a format comes in', () => {
    expect(['5-a-side', '11-a-side', '7', 9, '5×5', '11x11', '6X6'].map(formatSize)).toEqual([5, 11, 7, 9, 5, 11, 6]);
    expect(formatSize('futsal')).toBeNull();
    expect(formatSize('')).toBeNull();
  });

  it('sorts by player count, never as text', () => {
    expect(['11×11', '5×5', '7×7'].sort(byFormatSize)).toEqual(['5×5', '7×7', '11×11']);
    expect(['11-a-side', '9-a-side', '5-a-side', '6-a-side', '7-a-side'].sort(byFormatSize)).toEqual([
      '5-a-side',
      '6-a-side',
      '7-a-side',
      '9-a-side',
      '11-a-side',
    ]);
  });

  it('puts a format without a size last, in text order', () => {
    expect(['walking', '11-a-side', 'futsal', '5-a-side'].sort(byFormatSize)).toEqual(['5-a-side', '11-a-side', 'futsal', 'walking']);
  });
});
