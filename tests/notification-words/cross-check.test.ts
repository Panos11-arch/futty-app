// N4c-1a: the inbox (lib/notification-words.ts) and the pushes
// (supabase/functions/_shared/notification-text.ts) build the same words from
// the same notification, in both languages, and old-style notifications show
// their stored text. The fixtures are the server's: each is a writer's stored
// English plus its values (supabase/functions/_shared/notification-text.fixtures.ts).
import path from 'node:path';

import { i18n } from '@/lib/i18n';
import { hasValueWords, notificationText } from '@/lib/notification-words';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

// Loaded by path: the Edge Functions are Deno files outside the app's tsconfig.
const SHARED = path.resolve(__dirname, '..', '..', 'supabase', 'functions', '_shared');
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
const { FIXTURES } = require(path.join(SHARED, 'notification-text.fixtures.ts')) as { FIXTURES: Fixture[] };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const server = require(path.join(SHARED, 'notification-text.ts')) as {
  notificationText: (n: Omit<Fixture, 'name' | 'en' | 'el'>, language: unknown) => { title: string; body: string };
};

const stored = (f: Fixture) => ({ type: f.type, title: f.title, body: f.body, data: f.data });

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe.each(FIXTURES.map((f) => [f.name, f] as const))('%s', (_name, f) => {
  it('English: word for word as today, the same as the push', async () => {
    await i18n.changeLanguage('en');
    expect(notificationText(stored(f))).toEqual(f.en);
    expect(server.notificationText(stored(f), 'en')).toEqual(f.en);
  });

  it('Greek: the same words as the push', async () => {
    await i18n.changeLanguage('el');
    expect(notificationText(stored(f))).toEqual(f.el);
    expect(server.notificationText(stored(f), 'el')).toEqual(f.el);
  });
});

describe('the inbox words', () => {
  const credit = FIXTURES.find((f) => f.name === 'credit_released')!;

  it('follow a live language switch (built when shown, never kept)', async () => {
    expect(notificationText(stored(credit))).toEqual(credit.en);
    await i18n.changeLanguage('el');
    expect(notificationText(stored(credit))).toEqual(credit.el);
    await i18n.changeLanguage('en');
    expect(notificationText(stored(credit))).toEqual(credit.en);
  });

  it('an old-style notification (no marker) shows its stored text, in either language', async () => {
    const old = { type: 'match_score_rejected', title: 'Stored title', body: 'Stored body.', data: { matchId: 'm1' } };
    await i18n.changeLanguage('el');
    expect(notificationText(old)).toEqual({ title: 'Stored title', body: 'Stored body.' });
    expect(notificationText({ ...old, data: null })).toEqual({ title: 'Stored title', body: 'Stored body.' });
  });

  it('a marker row with no words for its type or variant shows its stored English (decision 12)', async () => {
    await i18n.changeLanguage('el');
    const unknownType = { type: 'not_a_type_yet', title: 'Stored', body: 'English.', data: { words: 'values' } };
    expect(notificationText(unknownType)).toEqual({ title: 'Stored', body: 'English.' });
    const unknownVariant = { ...unknownType, type: 'competition_not_premium', data: { words: 'values', variant: 'double_loss' } };
    expect(notificationText(unknownVariant)).toEqual({ title: 'Stored', body: 'English.' });
  });

  it('a value that is not cents or a date is shown as it is', () => {
    const n = { type: 'credit_released', title: 'x', body: 'y', data: { words: 'values', amount_cents: 'lots', venue: null } };
    expect(notificationText(n).body).toBe('Your lots credit at  can be used again.');
    const day = { type: 'booking_invite_declined', title: 'x', body: 'y', data: { words: 'values', name: 'Maria', day: 'soon', time: '20:00' } };
    expect(notificationText(day).body).toBe('Maria declined your game invite for soon at 20:00.');
  });

  it('knows the marker', () => {
    expect(hasValueWords({ words: 'values' })).toBe(true);
    expect(hasValueWords({ words: 'other' })).toBe(false);
    expect(hasValueWords(null)).toBe(false);
  });
});
