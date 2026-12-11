// N4b-2: Home's and the inbox's lib words in both languages. The calendar
// event the app adds to the phone is in the app's language at the moment it's
// added (lib/calendar/event.ts); the inbox's counts are i18next plurals, its
// short times Greek abbreviations; the invite pop-up's lines and the spots
// left follow the language. English stays word for word (each file's own
// tests pin it too).
import { act } from '@testing-library/react-native';

import { featuredEventFacts } from '@/components/home/featured-event';
import { spotsLeftText } from '@/components/home/games-needing-players';
import { inviteHeading, inviteLine, type CardInvite } from '@/components/home/invite-popup';
import { buildCalendarEvent, type CalendarBooking } from '@/lib/calendar/event';
import { i18n } from '@/lib/i18n';
import { groupInbox, groupLine, groupOpenLine, inboxTimeLabel } from '@/lib/notification-inbox';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-linking', () => ({ createURL: (path: string, { queryParams }: { queryParams: { booking: string } }) => `futty://${path}?booking=${queryParams.booking}` }));
jest.mock('@/components/ui/icon-symbol', () => ({ IconSymbol: () => null }));

const booking: CalendarBooking = {
  id: 'b1',
  status: 'confirmed',
  venueName: 'Nuevo Campo',
  venueAddress: 'Strovolos',
  pitch: 'Pitch 2',
  format: '5-a-side',
  bookingDay: '2026-12-12',
  startTime: '19:00',
  endTime: '20:00',
  players: ['Maria', 'Nikos'],
};

const person = { id: 'p1', firstName: 'Maria' };
const game = { kind: 'game', person, game: { bookingId: 'b1', shareCents: 645, cashOk: false, day: '2026-12-12', startTime: '19:00', venueName: 'Nuevo Campo', format: '5-a-side' } } as unknown as CardInvite;
const team = { kind: 'team', person, team: { id: 't1', name: 'Bibs', tournamentName: null } } as unknown as CardInvite;
const friend = { kind: 'friend', person: { id: 'p2', firstName: null } } as unknown as CardInvite;

const NOW = new Date('2026-11-30T10:00:00Z');
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60000).toISOString();

afterEach(async () => {
  await act(() => i18n.changeLanguage('en'));
});

describe('English, word for word', () => {
  it('the calendar event', () => {
    const event = buildCalendarEvent(booking);
    expect(event.title).toBe('Futty 5-a-side at Nuevo Campo');
    expect(buildCalendarEvent({ ...booking, format: null }).title).toBe('Futty at Nuevo Campo');
    expect(event.notes).toBe(
      "Nuevo Campo, Strovolos\nPitch: Pitch 2\nWho's playing: Maria, Nikos\nOpen in Futty: futty://my-bookings?booking=b1",
    );
  });

  it('the inbox lines and times', () => {
    expect(groupLine({ games: 2, count: 3 })).toBe('2 games · 3 updates');
    expect(groupLine({ games: 1, count: 1 })).toBe('1 game · 1 update');
    expect(groupOpenLine({ games: 2, count: 3 })).toBe('3 updates about 2 games');
    expect(groupOpenLine({ games: 0, count: 2 })).toBe('2 updates');
    expect([0, 8, 300, 4320, 20160].map((m) => inboxTimeLabel(ago(m), NOW))).toEqual(['now', '8m', '5h', '3d', '2w']);
    expect(groupInbox([{ created_at: ago(1) }], NOW).map((g) => [g.id, g.title])).toEqual([['today', 'Today']]);
  });

  it('the invite pop-up, spots and the featured event', () => {
    expect(inviteHeading(game)).toBe('Join Maria’s game?');
    expect(inviteLine(game)).toBe('Your share is €6.45.');
    expect(inviteHeading(team)).toBe('Join Bibs?');
    expect(inviteLine(team)).toBe('Maria invited you to their team.');
    expect(inviteHeading(friend)).toBe('Add Player?');
    expect(spotsLeftText({ players_in: 9, capacity: 10 })).toBe('1 spot');
    expect(spotsLeftText({ players_in: 6, capacity: 10 })).toBe('4 spots');
    expect(featuredEventFacts({ kind: 'tournament', maxTeams: 16, format: '5-a-side', entryFeeCents: 0 } as never)).toEqual(['16 teams', '5-a-side']);
  });
});

describe('on a Greek phone', () => {
  beforeEach(async () => {
    await act(() => i18n.changeLanguage('el'));
  });

  it('the calendar event is in Greek when it is added', () => {
    const event = buildCalendarEvent(booking);
    expect(event.title).toBe('Futty 5x5 στο Nuevo Campo');
    expect(buildCalendarEvent({ ...booking, format: null }).title).toBe('Futty στο Nuevo Campo');
    expect(event.notes).toBe(
      'Nuevo Campo, Strovolos\nΓήπεδο: Pitch 2\nΠοιοι παίζουν: Maria, Nikos\nΆνοιγμα στο Futty: futty://my-bookings?booking=b1',
    );
    // The event is built when it's added, so a later switch doesn't freeze it.
    void i18n.changeLanguage('en');
    expect(buildCalendarEvent(booking).title).toBe('Futty 5-a-side at Nuevo Campo');
  });

  it('the inbox counts are Greek plurals, the times Greek abbreviations', () => {
    expect(groupLine({ games: 2, count: 3 })).toBe('2 αγώνες · 3 ενημερώσεις');
    expect(groupLine({ games: 1, count: 1 })).toBe('1 αγώνας · 1 ενημέρωση');
    expect(groupOpenLine({ games: 1, count: 2 })).toBe('2 ενημερώσεις για 1 αγώνας');
    expect(groupOpenLine({ games: 0, count: 1 })).toBe('1 ενημέρωση');
    expect([0, 8, 300, 4320, 20160].map((m) => inboxTimeLabel(ago(m), NOW))).toEqual(['τώρα', '8λ', '5ώ', '3ημ', '2εβδ']);
    expect(
      groupInbox([{ created_at: ago(1) }, { created_at: ago(3 * 1440) }, { created_at: ago(10 * 1440) }, { created_at: ago(40 * 1440) }], NOW).map((g) => [g.id, g.title]),
    ).toEqual([
      ['today', 'Σήμερα'],
      ['last-7-days', 'Τελευταίες 7 μέρες'],
      ['last-30-days', 'Τελευταίες 30 μέρες'],
      ['earlier', 'Παλαιότερα'],
    ]);
  });

  it('the invite pop-up, spots and the featured event', () => {
    expect(inviteHeading(game)).toBe('Μπαίνεις στον αγώνα του/της Maria;');
    // Decision A: Greek money style, from the server's cents.
    expect(inviteLine(game)).toBe('Το μερίδιό σου είναι 6,45 €.');
    expect(inviteHeading(team)).toBe('Μπαίνεις στην ομάδα Bibs;');
    expect(inviteLine(team)).toBe('Ο/Η Maria σε κάλεσε στην ομάδα του/της.');
    expect(inviteHeading(friend)).toBe('Προσθήκη στους φίλους: Μέλος Futty;');
    expect(spotsLeftText({ players_in: 9, capacity: 10 })).toBe('1 θέση');
    expect(spotsLeftText({ players_in: 6, capacity: 10 })).toBe('4 θέσεις');
    expect(featuredEventFacts({ kind: 'tournament', maxTeams: 1, format: '5-a-side', entryFeeCents: 0 } as never)).toEqual(['1 ομάδα', '5-a-side']);
  });
});
