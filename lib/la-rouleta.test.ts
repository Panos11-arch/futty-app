import { i18n } from '@/lib/i18n';
import {
  bookLaRouleta,
  captainLine,
  fetchLaRouletaDetail,
  fetchLaRouletaQuote,
  formatLabel,
  holdLine,
  inviteLaRouletaTeams,
  laRouletaErrorLine,
  laRouletaOffer,
  laRouletaPossible,
  makeLaRouletaPublic,
  perPlayerHint,
  perPlayerLine,
  pitchPairLabel,
  timeRangeLabel,
} from '@/lib/la-rouleta';
import { primeRules, SPEC_RULES } from '@/lib/rules.fixtures';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }));

// The server's quote for a €60-an-hour 5-a-side (spec 13 worked example).
const quote = {
  team_cents: 6000,
  format_players: 5,
  player_cents: 1200,
  start_time: '18:00:00',
  end_time: '20:00:00',
};

beforeEach(() => {
  mockRpc.mockReset();
});

afterEach(async () => {
  primeRules(null);
  await i18n.changeLanguage('en');
});

describe('words from the server\'s amounts', () => {
  it('the captain\'s line: €60.00 a team, split, more each with fewer than 5', () => {
    expect(captainLine(quote)).toBe(
      'Your team pays €60.00 for the La Rouleta, split between its players. With fewer than 5, each pays more after the match.',
    );
  });

  it('the same in Greek', async () => {
    await i18n.changeLanguage('el');
    expect(captainLine(quote)).toBe(
      'Η ομάδα σου πληρώνει 60,00 € για το La Rouleta, μοιρασμένα στα μέλη της. Αν είναι λιγότερα από 5 άτομα, κάθε άτομο πληρώνει περισσότερα μετά τον αγώνα.',
    );
    expect(formatLabel('5-a-side')).toBe('5x5');
  });

  it('€12.00 each with 5 players', () => {
    expect(perPlayerLine(quote)).toBe('€12.00 each');
    expect(perPlayerHint(quote)).toBe('With 5 players. Your team pays €60.00.');
  });

  it('the same in Greek: «άτομα», never «παίκτες» (Panos, 10 December)', async () => {
    await i18n.changeLanguage('el');
    expect(perPlayerHint(quote)).toBe('Με 5 άτομα. Η ομάδα σου πληρώνει 60,00 €.');
    expect(captainLine(quote)).not.toMatch(/παίκτ/);
  });

  it('the pitches, the format and the 2 hours', () => {
    expect(pitchPairLabel({ pitch_ids: ['p1', 'p2'], names: ['Pitch 1', 'Pitch 2'] })).toBe('Pitch 1 and Pitch 2');
    expect(formatLabel('5-a-side')).toBe('5 v 5');
    expect(formatLabel('7-a-side')).toBe('7 v 7');
    expect(timeRangeLabel(quote)).toBe('18:00–20:00');
  });

  it('refusals in plain words; an unknown one is the generic line', () => {
    expect(laRouletaErrorLine('premium_required')).toBe('Every La Rouleta player needs Premium.');
    expect(laRouletaErrorLine('la_rouleta_full')).toBe('This La Rouleta already has 4 teams.');
    expect(laRouletaErrorLine('something_new')).toBe('Something went wrong. Try again.');
    expect(laRouletaErrorLine(null)).toBe('Something went wrong. Try again.');
  });

  it('no two pitches of the format here, in English and Greek', async () => {
    expect(laRouletaErrorLine('invalid_format')).toBe('This venue has no two pitches for this format.');
    await i18n.changeLanguage('el');
    expect(laRouletaErrorLine('invalid_format')).toBe('Αυτό το γήπεδο δεν έχει δύο γήπεδα για αυτή τη μορφή.');
  });
});

describe('where a La Rouleta is possible (the server\'s quote)', () => {
  const offer = {
    available: true, error: null, venue_id: 'v1', day: '2026-12-19', start_time: '18:00:00', end_time: '20:00:00',
    format: '5-a-side', pairs: [{ pitch_ids: ['p1', 'p2'], names: ['Pitch 1', 'Pitch 2'] }], team_cents: 6000,
    total_cents: 24000, format_players: 5, player_cents: 1200, teams: 4, signups_close_at: '2026-12-18T16:00:00Z',
    signup_close_hours: 24, my_teams: [],
  };

  it('available: yes', () => {
    expect(laRouletaPossible(offer)).toBe(true);
  });

  it('a Basic player at a slot with a free pair: yes (the screen offers Go Premium)', () => {
    expect(laRouletaPossible({ ...offer, available: false, error: 'premium_required' })).toBe(true);
  });

  it('no free pair, no two pitches of the format, or any other refusal: no', () => {
    expect(laRouletaPossible({ ...offer, available: false, error: 'slot_full', pairs: [] })).toBe(false);
    expect(laRouletaPossible({ ...offer, available: false, error: 'premium_required', pairs: [] })).toBe(false);
    expect(laRouletaPossible({ available: false, error: 'invalid_format' })).toBe(false);
    expect(laRouletaPossible({ available: false, error: 'signups_closed' })).toBe(false);
  });
});

describe('the server calls send only ids and choices', () => {
  it('the quote', async () => {
    mockRpc.mockResolvedValue({ data: { available: true, ...quote, pairs: [], my_teams: [] }, error: null });
    const result = await fetchLaRouletaQuote('v1', '2026-12-19', '18:00', '5-a-side');
    expect(mockRpc).toHaveBeenCalledWith('la_rouleta_quote', {
      p_venue_id: 'v1', p_day: '2026-12-19', p_start: '18:00', p_format: '5-a-side',
    });
    expect(laRouletaOffer(result)?.team_cents).toBe(6000);
  });

  // Bug, 11 December: a venue whose only 7-a-side is a combination. The
  // server answers {available: false, error} and nothing else.
  it('a refusal without the slot\'s fields comes back as a refusal, never an offer', async () => {
    mockRpc.mockResolvedValue({ data: { available: false, error: 'invalid_format' }, error: null });
    const result = await fetchLaRouletaQuote('v1', '2026-12-19', '18:00', '7-a-side');
    expect(result).toEqual({ available: false, error: 'invalid_format' });
    expect(laRouletaOffer(result)).toBeNull();
    expect(laRouletaErrorLine(result.error)).toBe('This venue has no two pitches for this format.');
  });

  it('a quote refused is thrown in words', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_authenticated' } });
    await expect(fetchLaRouletaQuote('v1', '2026-12-19', '18:00', '5-a-side')).rejects.toThrow('Something went wrong. Try again.');
  });

  it('booking: the team and the two pitches, never a price', async () => {
    mockRpc.mockResolvedValue({ data: { booking_id: 'b1', share_id: 's1', slot: 1 }, error: null });
    const result = await bookLaRouleta({
      venueId: 'v1', day: '2026-12-19', start: '18:00', format: '5-a-side', teamId: 't1', pitchIds: ['p1', 'p2'],
    });
    expect(mockRpc).toHaveBeenCalledWith('book_la_rouleta', {
      p_venue_id: 'v1', p_day: '2026-12-19', p_start: '18:00', p_format: '5-a-side', p_team_id: 't1', p_pitch_ids: ['p1', 'p2'],
    });
    expect(result).toEqual({ booked: { booking_id: 'b1', share_id: 's1', slot: 1 } });
  });

  it('a Basic player is refused with premium_required (the screen offers Go Premium)', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'premium_required' } });
    const result = await bookLaRouleta({
      venueId: 'v1', day: '2026-12-19', start: '18:00', format: '5-a-side', teamId: 't1', pitchIds: ['p1', 'p2'],
    });
    expect(result).toEqual({ error: 'Every La Rouleta player needs Premium.', code: 'premium_required' });
  });

  it('make public and invite teams', async () => {
    mockRpc.mockResolvedValue({ data: 1, error: null });
    expect(await makeLaRouletaPublic('b1')).toBeNull();
    expect(mockRpc).toHaveBeenLastCalledWith('make_la_rouleta_public', { p_booking_id: 'b1' });
    expect(await inviteLaRouletaTeams('b1', ['t2', 't3'])).toBeNull();
    expect(mockRpc).toHaveBeenLastCalledWith('invite_la_rouleta_teams', { p_booking_id: 'b1', p_team_ids: ['t2', 't3'] });

    mockRpc.mockClear();
    expect(await inviteLaRouletaTeams('b1', [])).toBeNull();
    expect(mockRpc).not.toHaveBeenCalled();

    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_your_booking' } });
    expect(await makeLaRouletaPublic('b1')).toBe('Something went wrong. Try again.');
  });

  it('P4b\'s read', async () => {
    mockRpc.mockResolvedValue({ data: { booking_id: 'b1', status: 'confirmed', confirmed: true, pitches: [], teams: [] }, error: null });
    expect((await fetchLaRouletaDetail('b1')).confirmed).toBe(true);
    expect(mockRpc).toHaveBeenCalledWith('la_rouleta_detail', { p_booking_id: 'b1' });
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_found' } });
    await expect(fetchLaRouletaDetail('b1')).rejects.toThrow();
  });
});

// LR-FIX: the hold line follows app_rules.rouleta_hold_lead_days, the number
// the server holds the cards by; with no rules loaded it has no number.
describe('the hold line', () => {
  const withDays = (days: number) => primeRules({ ...SPEC_RULES, rouleta_hold_lead_days: days });

  it('7 days, word for word as before', () => {
    withDays(7);
    expect(holdLine()).toBe('Your card is saved now, held 7 days before kickoff.');
  });

  it('1 day and 3 days', () => {
    withDays(1);
    expect(holdLine()).toBe('Your card is saved now, held 1 day before kickoff.');
    withDays(3);
    expect(holdLine()).toBe('Your card is saved now, held 3 days before kickoff.');
  });

  it('in Greek: 7, 1 and 3', async () => {
    await i18n.changeLanguage('el');
    withDays(7);
    expect(holdLine()).toBe('Η κάρτα σου αποθηκεύεται τώρα, δεσμεύεται 7 μέρες πριν από την έναρξη.');
    withDays(1);
    expect(holdLine()).toBe('Η κάρτα σου αποθηκεύεται τώρα, δεσμεύεται 1 μέρα πριν από την έναρξη.');
    withDays(3);
    expect(holdLine()).toBe('Η κάρτα σου αποθηκεύεται τώρα, δεσμεύεται 3 μέρες πριν από την έναρξη.');
  });

  it('no rules loaded: the line without a number, never a guess', async () => {
    primeRules(null);
    expect(holdLine()).toBe('Your card is saved now, held before kickoff.');
    await i18n.changeLanguage('el');
    expect(holdLine()).toBe('Η κάρτα σου αποθηκεύεται τώρα, δεσμεύεται πριν από την έναρξη.');
    expect(holdLine()).not.toMatch(/\d/);
  });
});
