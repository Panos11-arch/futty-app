// N4c-1a: supabase/functions/_shared/notification-words.ts is generated from
// the push group of lib/i18n/en.json and el.json. This fails when someone
// changes a push word and forgets to run the generator, so the pushes and the
// inbox can never say different things.
import fs from 'node:fs';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { render, readWords, OUT } = require('../../scripts/notification-words/generate.cjs');

const lf = (text: string) => text.replace(/\r\n/g, '\n');

describe('the server copy of the notification words', () => {
  it('is up to date: run `node scripts/notification-words/generate.cjs` after changing a push word', () => {
    expect(lf(fs.readFileSync(OUT, 'utf8'))).toBe(render(readWords()));
  });

  it('holds every push word, in both languages', () => {
    const text = render(readWords());
    expect(text).toContain('"premium_ended.title": "Premium ended"');
    expect(text).toContain('"premium_ended.title": "Το Premium σου έληξε"');
    expect(text).toContain('"competition_not_premium.league.body_one"');
    expect(text).toContain('"dates.months.sep": "Sep"');
  });

  it('refuses words files without a push group', () => {
    expect(() => render({ en: {}, el: {} })).toThrow('en.json has no push group');
  });
});
