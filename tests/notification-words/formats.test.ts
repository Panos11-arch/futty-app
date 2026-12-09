// N4c-FMT: the inbox shows a notification's game format through push.formats,
// as gameFormatLabel does on screens: «5x5» in Greek, English word for word as
// stored. The cases are the server's (supabase/functions/_shared/
// notification-formats.fixtures.ts), so the inbox and the pushes agree.
import path from 'node:path';

import { i18n } from '@/lib/i18n';
import { gameFormatLabel } from '@/lib/i18n/game-format';
import { notificationText } from '@/lib/notification-words';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const SHARED = path.resolve(__dirname, '..', '..', 'supabase', 'functions', '_shared');
type FormatCase = {
  key: string;
  type: string;
  name: 'format' | 'format_code';
  data: Record<string, unknown>;
  en: (format: string) => string;
  el: (format: string) => string;
};
type Fixture = {
  name: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  en: { title: string; body: string };
  el: { title: string; body: string };
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const formats = require(path.join(SHARED, 'notification-formats.fixtures.ts')) as {
  FORMAT_CASES: FormatCase[];
  FORMAT_WORDS: [string, string, string][];
  NOT_FORMATS: unknown[];
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { FIXTURES } = require(path.join(SHARED, 'notification-text.fixtures.ts')) as { FIXTURES: Fixture[] };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const server = require(path.join(SHARED, 'notification-text.ts')) as {
  notificationText: (n: { type: string; title: string; body: string; data: Record<string, unknown> | null }, language: unknown) => {
    title: string;
    body: string;
  };
};

const { FORMAT_CASES, FORMAT_WORDS, NOT_FORMATS } = formats;
const note = (c: FormatCase, value: unknown) => ({ type: c.type, title: 'x', body: 'y', data: { ...c.data, [c.name]: value } });

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe.each(FORMAT_CASES.map((c) => [c.key, c] as const))('%s', (_key, c) => {
  it.each(FORMAT_WORDS)('%s: English as stored, Greek «x», the same as the push', async (stored, en, el) => {
    await i18n.changeLanguage('en');
    expect(notificationText(note(c, stored)).body).toBe(c.en(en));
    expect(c.en(en)).toBe(c.en(stored));
    expect(server.notificationText(note(c, stored), 'en').body).toBe(c.en(en));
    await i18n.changeLanguage('el');
    expect(notificationText(note(c, stored)).body).toBe(c.el(el));
    expect(server.notificationText(note(c, stored), 'el').body).toBe(c.el(el));
  });

  it("'5' and 5 read as the same words, as gameFormatLabel", async () => {
    for (const value of ['5', 5]) {
      await i18n.changeLanguage('en');
      expect(notificationText(note(c, value)).body).toBe(c.en(gameFormatLabel(value)));
      await i18n.changeLanguage('el');
      expect(notificationText(note(c, value)).body).toBe(c.el(gameFormatLabel(value)));
      expect(notificationText(note(c, value)).body).toBe(c.el('5x5'));
    }
  });

  it("a value that isn't a game format shows exactly as stored, a null as nothing", async () => {
    for (const language of ['en', 'el'] as const) {
      await i18n.changeLanguage(language);
      for (const value of NOT_FORMATS) {
        expect(notificationText(note(c, value)).body).toBe(c[language](String(value)));
        expect(server.notificationText(note(c, value), language).body).toBe(c[language](String(value)));
      }
      expect(notificationText(note(c, null)).body).toBe(c[language](''));
    }
  });
});

it('a "format" value on any other type changes nothing', async () => {
  const formatTypes = new Set(FORMAT_CASES.map((c) => c.type));
  for (const language of ['en', 'el'] as const) {
    await i18n.changeLanguage(language);
    for (const f of FIXTURES.filter((x) => !formatTypes.has(x.type))) {
      for (const value of ['5', 5, '5-a-side', 'csv']) {
        const n = { type: f.type, title: f.title, body: f.body, data: { ...f.data, format: value, format_code: value } };
        expect(notificationText(n)).toEqual(f[language]);
      }
    }
  }
  const old = { type: 'squad_post', title: 'Looking for players', body: 'M needs players — 5-a-side at V, Sat 18:00', data: { format: '5' } };
  expect(notificationText(old)).toEqual({ title: old.title, body: old.body });
});

it('switches language live, with no reload', async () => {
  const c = FORMAT_CASES[1];
  await i18n.changeLanguage('el');
  expect(notificationText(note(c, '11-a-side')).body).toBe(c.el('11x11'));
  await i18n.changeLanguage('en');
  expect(notificationText(note(c, '11-a-side')).body).toBe(c.en('11-a-side'));
});
