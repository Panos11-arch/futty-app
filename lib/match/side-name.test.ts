// Android bug hunt 12 Dec, bug 18: a pickup's sides are stored as "Bibs" and
// "Non-bibs" (create_match_for_booking). The stored words stay data; the app
// shows them in its language with the N4b-5a fallbacks (match.sides.a/b).
// Any other label (a team's name, a custom side) shows as stored.
import { i18n } from '@/lib/i18n';
import { sideName } from '@/lib/match/side-name';

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('sideName', () => {
  it('English: the stored defaults show as they are', () => {
    expect(sideName('Bibs')).toBe('Bibs');
    expect(sideName('Non-bibs')).toBe('Non-bibs');
  });

  it('Greek: the stored defaults show the N4b-5a words', async () => {
    await i18n.changeLanguage('el');
    expect(sideName('Bibs')).toBe('Σαλιάρες');
    expect(sideName('Non-bibs')).toBe('Χωρίς σαλιάρες');
  });

  it('a team name or a custom label is never translated', async () => {
    await i18n.changeLanguage('el');
    expect(sideName('E2E Android 1 FC')).toBe('E2E Android 1 FC');
    expect(sideName('bibs')).toBe('bibs');
    expect(sideName('Bibs FC')).toBe('Bibs FC');
    expect(sideName('')).toBe('');
  });

  it('follows a live language switch', async () => {
    expect(sideName('Bibs')).toBe('Bibs');
    await i18n.changeLanguage('el');
    expect(sideName('Bibs')).toBe('Σαλιάρες');
    await i18n.changeLanguage('en');
    expect(sideName('Non-bibs')).toBe('Non-bibs');
  });
});
