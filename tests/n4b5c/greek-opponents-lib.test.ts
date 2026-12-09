// N4b-5c: lib/match/opponent's words on a Greek phone: the server's refusal
// codes, the share lines (the server's amounts, only formatted), the level,
// "Answer within", the ways side B pays, day labels, the filter chip and the
// saved settings line. Each is read when shown, so a language change shows
// at once. English is pinned word for word by lib/match/opponent.test.ts.
import { i18n } from '@/lib/i18n';
import {
  answerWithinText,
  browseFiltersLabel,
  isoDayLabel,
  daysText,
  ISO_DAYS,
  levelText,
  lookingSummary,
  lookingTeamLine,
  OPPONENT_ERROR_CODES,
  opponentErrorLine,
  shareText,
  sideBAcceptLabel,
  sideBWays,
  type OpponentOffer,
} from '@/lib/match/opponent';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const NBSP = String.fromCharCode(160);
const GREEK = /[Ͱ-Ͽ]/;

const offer = (extra: Partial<OpponentOffer> = {}) =>
  ({
    losers_pay: false,
    your_share: { kind: 'per_player', amount_cents: 480 },
    your_share_all: { kind: 'captain_total', amount_cents: 2275 },
    ...extra,
  }) as OpponentOffer;

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('on a Greek phone', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('el');
  });

  it('says every refusal code in Greek, in one line', () => {
    for (const code of OPPONENT_ERROR_CODES) {
      const line = opponentErrorLine(code);
      expect({ code, greek: GREEK.test(line) }).toEqual({ code, greek: true });
    }
    expect(opponentErrorLine('offer_agreed')).toBe('Πολύ αργά: η άλλη ομάδα πληρώνει.');
    expect(opponentErrorLine('offer_closed')).toBe('Αυτή η πρόταση έκλεισε.');
  });

  it('writes the server’s amounts the Greek way, never computing them', () => {
    expect(shareText({ kind: 'per_player', amount_cents: 480 })).toBe(`4,80${NBSP}€ ανά παίκτη`);
    expect(shareText({ kind: 'losers_pay_hold', amount_cents: 960 })).toBe(`Δέσμευση 9,60${NBSP}€`);
    expect(shareText({ kind: 'captain_total', amount_cents: 123450 })).toBe(`1.234,50${NBSP}€`);
  });

  it('names the two ways to pay and the Losers pay button with the glossary’s Greek', () => {
    expect(sideBWays(offer()).map((w) => w.title)).toEqual(['Πληρωμή για όλους', 'Πληρωμή μόνο για μένα']);
    expect(sideBAcceptLabel(offer({ losers_pay: true }))).toBe('Αποδέξου: Πληρώνουν οι χαμένοι');
    expect(sideBAcceptLabel(offer())).toBe('Αποδοχή');
  });

  it('writes a level with a decimal comma and "provisional" in Greek', () => {
    expect(levelText(6.2, false)).toBe('6,2');
    expect(levelText(4, true)).toBe('4,0 προσωρινό');
    expect(levelText(null, false)).toBe('–');
  });

  it('counts the minutes left with Greek plurals', () => {
    const now = Date.parse('2026-12-01T17:00:00Z');
    expect(answerWithinText('2026-12-01T17:01:00Z', now)).toBe('Απάντησε μέσα σε 1 λεπτό');
    expect(answerWithinText('2026-12-01T18:00:00Z', now)).toBe('Απάντησε μέσα σε 60 λεπτά');
    expect(answerWithinText('2026-12-01T17:00:00Z', now)).toBeNull();
  });

  it('names the days in Greek, in week order', () => {
    expect(ISO_DAYS.map((d) => isoDayLabel(d.day))).toEqual(['Δευ', 'Τρί', 'Τετ', 'Πέμ', 'Παρ', 'Σάβ', 'Κυρ']);
    expect(daysText([5, 1])).toBe('Δευ, Παρ');
    expect(daysText([])).toBe('Όλες οι ημέρες');
  });

  it('writes the filter chip, the team line and the saved settings in Greek', () => {
    expect(browseFiltersLabel({})).toBe('Όλες οι ομάδες');
    expect(browseFiltersLabel({ format: '5-a-side', city: 'Limassol', day: 1, levelMin: 4, levelMax: 6 })).toBe(
      '5x5 | Λεμεσός | Δευ | Επίπεδο 4–6',
    );
    expect(browseFiltersLabel({ levelMin: 3 })).toBe('Επίπεδο 3–10');
    const row = {
      team_id: 't',
      name: 'Lions',
      city: 'Limassol',
      kit_colour: null,
      level: 5,
      provisional: true,
      rank: 3,
      formats: ['5-a-side', '7-a-side'],
      days: [1],
      time_from: '18:00:00',
      time_to: '22:00:00',
    };
    expect(lookingTeamLine(row)).toBe('Λεμεσός · Επίπεδο 5,0 προσωρινό · 5x5, 7x7');
    expect(lookingSummary({ formats: ['5-a-side'], days: [1, 3], time_from: '18:00:00', time_to: '24:00:00' })).toBe(
      '5x5 · Δευ, Τετ · 18:00–24:00',
    );
  });
});

it('follows a language change at once, and English stays word for word', async () => {
  expect(sideBAcceptLabel(offer({ losers_pay: true }))).toBe('Accept Losers pay');
  expect(browseFiltersLabel({ format: '5-a-side', day: 1 })).toBe('5-a-side | Mon');
  await i18n.changeLanguage('el');
  expect(sideBAcceptLabel(offer({ losers_pay: true }))).toBe('Αποδέξου: Πληρώνουν οι χαμένοι');
  expect(browseFiltersLabel({ format: '5-a-side', day: 1 })).toBe('5x5 | Δευ');
  await i18n.changeLanguage('en');
  expect(answerWithinText('2026-12-01T17:01:00Z', Date.parse('2026-12-01T17:00:00Z'))).toBe('Answer within 1 min');
  expect(shareText({ kind: 'per_player', amount_cents: 480 })).toBe('€4.80 per player');
});
