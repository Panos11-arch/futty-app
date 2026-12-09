// N4c-1a: supabase/functions/_shared/notification-words.ts is generated from
// the push group of lib/i18n/en.json and el.json. This fails when someone
// changes a push word and forgets to run the generator, so the pushes and the
// inbox can never say different things. N4c-2a: the same for the email group
// and supabase/functions/_shared/email-words.ts (the Monday venue email).
import fs from 'node:fs';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { render, renderEmail, readWords, OUT, EMAIL_OUT } = require('../../scripts/notification-words/generate.cjs');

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

describe('the server copy of the email words (N4c-2a)', () => {
  it('is up to date: run `node scripts/notification-words/generate.cjs` after changing an email word', () => {
    expect(lf(fs.readFileSync(EMAIL_OUT, 'utf8'))).toBe(renderEmail(readWords()));
  });

  it('holds every email word, in both languages, and no push word', () => {
    const text = renderEmail(readWords());
    expect(text).toContain('export const EMAIL_WORDS');
    expect(text).toContain('"venueWeekly.title": "Your week at {venue}"');
    expect(text).toContain('"venueWeekly.title": "{venue}: η εβδομάδα σου"');
    expect(text).toContain('"venueWeekly.subject_one"');
    expect(text).not.toContain('premium_ended');
  });

  it('refuses words files without an email group', () => {
    expect(() => renderEmail({ en: { email: {} }, el: {} })).toThrow('el.json has no email group');
  });
});
