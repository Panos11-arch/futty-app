// N4c-3 (Decision 6): get_competition_standings and get_tournament_standings
// return a code for their Rules line; the app shows its own words for it.
import { i18n } from '@/lib/i18n';
import { standingsRulesText } from '@/lib/match/standings-rules';

const LEAGUE_EN = 'Teams level on points: goal difference, then goals scored, then head-to-head points, then team name.';
const TOURNAMENT_EN = "Teams level on points: goal difference, then goals scored, then head-to-head, then the organiser's draw.";

afterEach(() => i18n.changeLanguage('en'));

describe('standingsRulesText', () => {
  it('the league code: today’s English word for word, and the Greek', async () => {
    expect(standingsRulesText({ rules: 'server text', rulesCode: 'league_tiebreaks' })).toBe(LEAGUE_EN);
    await i18n.changeLanguage('el');
    expect(standingsRulesText({ rules: 'server text', rulesCode: 'league_tiebreaks' })).toBe(
      'Ομάδες ισόβαθμες: διαφορά τερμάτων, μετά γκολ υπέρ, μετά βαθμοί στους μεταξύ τους αγώνες, μετά όνομα ομάδας.'
    );
  });

  it('the tournament code: today’s English word for word, and the Greek', async () => {
    expect(standingsRulesText({ rules: 'server text', rulesCode: 'tournament_tiebreaks' })).toBe(TOURNAMENT_EN);
    await i18n.changeLanguage('el');
    expect(standingsRulesText({ rules: 'server text', rulesCode: 'tournament_tiebreaks' })).toBe(
      'Ομάδες ισόβαθμες: διαφορά τερμάτων, μετά γκολ υπέρ, μετά τα μεταξύ τους αποτελέσματα, μετά κλήρωση της διοργάνωσης.'
    );
  });

  it('no code (a database not yet migrated): the server text, as before', async () => {
    await i18n.changeLanguage('el');
    expect(standingsRulesText({ rules: LEAGUE_EN })).toBe(LEAGUE_EN);
    expect(standingsRulesText({ rules: LEAGUE_EN, rulesCode: null })).toBe(LEAGUE_EN);
  });

  it('an unknown code: the server text, never a blank or a general error line', () => {
    expect(standingsRulesText({ rules: 'Some new rule.', rulesCode: 'something_new' })).toBe('Some new rule.');
  });

  it('no rules at all stays empty (the Rules card hides itself)', () => {
    expect(standingsRulesText({ rules: '' })).toBe('');
  });
});
