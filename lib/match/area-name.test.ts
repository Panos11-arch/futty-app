// WORDS-GREEK-GAMES (Anghelo, 11 December): the Team of the Week area in the
// language shown. The server stores English names; codes come with CLEAN-NAMES.
import { i18n } from '@/lib/i18n';
import { totwAreaText } from '@/lib/match/area-name';
import type { TeamOfTheWeek } from '@/lib/match/stats-api';

const row = (area: TeamOfTheWeek['area'], area_name: string, area_key = ''): Pick<TeamOfTheWeek, 'area' | 'area_key' | 'area_name'> => ({
  area,
  area_key,
  area_name,
});

afterEach(() => i18n.changeLanguage('en'));

describe('totwAreaText', () => {
  it('English: word for word as the server sends it', () => {
    expect(totwAreaText(row('all', 'All Cyprus'))).toBe('All Cyprus');
    expect(totwAreaText(row('league', 'Season 1', 'l1'))).toBe('Season 1');
    expect(totwAreaText(row('league', 'Division 2', 'l2'))).toBe('Division 2');
    expect(totwAreaText(row('city', 'Limassol', 'limassol'))).toBe('Limassol');
  });

  it('Greek: All Cyprus, seasons, divisions and cities', async () => {
    await i18n.changeLanguage('el');
    expect(totwAreaText(row('all', 'All Cyprus'))).toBe('Όλη η Κύπρος');
    expect(totwAreaText(row('league', 'Season 1', 'l1'))).toBe('Σεζόν 1');
    expect(totwAreaText(row('league', 'Season 12', 'l1'))).toBe('Σεζόν 12');
    expect(totwAreaText(row('league', 'Division 1', 'l2'))).toBe('Κατηγορία 1');
    expect(totwAreaText(row('league', 'Division 2', 'l2'))).toBe('Κατηγορία 2');
    expect(totwAreaText(row('city', 'Limassol', 'limassol'))).toBe('Λεμεσός');
    expect(totwAreaText(row('city', 'Nicosia', 'nicosia'))).toBe('Λευκωσία');
  });

  it('Greek: names someone typed, venues and unknown cities stay as data', async () => {
    await i18n.changeLanguage('el');
    expect(totwAreaText(row('league', 'Kamares Winter League', 'l3'))).toBe('Kamares Winter League');
    expect(totwAreaText(row('league', 'Season one', 'l3'))).toBe('Season one');
    // Review on PR 543: every division the server makes, not only 1 and 2.
    expect(totwAreaText(row('league', 'Division 3', 'l3'))).toBe('Κατηγορία 3');
    expect(totwAreaText(row('league', 'Division one', 'l3'))).toBe('Division one');
    expect(totwAreaText(row('venue', 'Kamares Sports Centre', 'v1'))).toBe('Kamares Sports Centre');
    expect(totwAreaText(row('city', 'Ayia Napa', 'ayia napa'))).toBe('Ayia Napa');
  });
});
