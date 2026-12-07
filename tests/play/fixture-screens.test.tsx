import './mocks';

import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { StyleSheet } from 'react-native';

import FixtureChatScreen, { fixtureChatMessages } from '@/app/fixture-chat';
import FixtureConfirmedScreen from '@/app/fixture-confirmed';
import { colors } from '@/constants/futty-theme';
import { i18n } from '@/lib/i18n';

import { CYPRUS_LATE_KICKOFF, onPhoneIn, restorePhoneZone, ZONES_AND_SEASONS } from '../phone-time-zone';
import { CASES, expectNotCut, palette, show } from '../r4c/scale';
import { A11Y_CASES, expectFontFollows, showWith } from '../r8/a11y';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);

const params = globalThis as { mockSearchParams?: Record<string, string> };
const mockGetFixture = jest.fn();
const mockListMessages = jest.fn();
const mockSendMessage = jest.fn();
const mockSubmitReport = jest.fn();

// Rows the fake supabase.from(table) returns, set per test.
const mockTables: Record<string, { data: unknown; error: unknown }> = {};
jest.mock('@/lib/supabase', () => {
  const channel = { on: () => channel, subscribe: () => channel };
  const from = (table: string) => {
    const result = () => mockTables[table] ?? { data: null, error: null };
    const query = {
      select: () => query,
      eq: () => query,
      in: () => query,
      maybeSingle: () => Promise.resolve(result()),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(result()).then(resolve),
    };
    return query;
  };
  return { supabase: { channel: () => channel, removeChannel: jest.fn(), from } };
});
jest.mock('@/lib/realtime', () => ({ useRealtimeChannelName: (name: string) => name }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/use-fixtures', () => ({ useMyCaptainTeamIds: () => new Set(['home']) }));
jest.mock('@/lib/moderation', () => ({ submitReport: (...args: unknown[]) => mockSubmitReport(...args) }));
jest.mock('@/lib/fixtures', () => ({
  ...jest.requireActual('@/lib/fixtures'),
  getFixture: (...args: unknown[]) => mockGetFixture(...args),
  listFixtureMessages: (...args: unknown[]) => mockListMessages(...args),
  sendFixtureMessage: (...args: unknown[]) => mockSendMessage(...args),
}));
jest.mock('@/components/popup-modal', () => {
  const { View, Text, Pressable } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    PopupModal: ({
      title,
      footer,
      children,
      onClose,
      backgroundImage,
      dark,
    }: {
      title: string;
      footer: React.ReactNode;
      children: React.ReactNode;
      onClose: () => void;
      backgroundImage?: React.ReactNode;
      dark?: boolean;
    }) => (
      <View testID={backgroundImage || dark ? 'popup-with-background' : 'popup'}>
        <Text>{title}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} />
        {children}
        {footer}
      </View>
    ),
  };
});

const fixture = {
  id: 'f1',
  home_team_id: 'home',
  away_team_id: 'away',
  scheduled_day: null,
  scheduled_time: null,
  status: 'agreed',
  home_team: { id: 'home', name: 'Tigers' },
  away_team: { id: 'away', name: 'Lions' },
  venue: { id: 'v1', name: 'Arena', city: 'Nicosia' },
};

beforeEach(() => {
  jest.clearAllMocks();
  mockSubmitReport.mockResolvedValue({ error: null });
});


/** Match found's facts, one per grey pill (Futty Redesign 2): never joined with "·". */
function confirmedFacts(): string[] {
  const labels = screen.getAllByTestId('fixture-confirmed-fact').map((p) => p.props.accessibilityLabel as string);
  for (const l of labels) expect(l).not.toMatch(/·/);
  return labels;
}

describe('Fixture confirmed', () => {
  beforeEach(() => {
    params.mockSearchParams = { kind: 'league', id: 'f1' };
  });

  // R4c part B: light and dark, 100% and 200% (slider and phone).
  it.each(CASES)('%s, %s: the one main action is a full-width 52 pt pill at the bottom; names not cut', async (scheme, _l, slider, phone) => {
    mockGetFixture.mockResolvedValue({ data: fixture, error: null });
    await show(<FixtureConfirmedScreen />, scheme, slider, phone);
    await screen.findByText('Tigers');
    const main = StyleSheet.flatten(screen.getByRole('button', { name: 'View booking' }).props.style);
    expect(main).toMatchObject({ alignSelf: 'stretch', minHeight: 52 });
    expectNotCut('Tigers');
  });

  it('loading: a skeleton, plain background (no drawn pitch)', async () => {
    mockGetFixture.mockReturnValue(new Promise(() => {}));
    const view = await render(<FixtureConfirmedScreen />);
    expect(screen.getByTestId('popup')).toBeTruthy();
    expect(screen.getByTestId('fixture-confirmed-skeleton')).toBeTruthy();
    expect(view.toJSON()).toMatchSnapshot();
  });

  it('ready: both teams, venue and the same buttons', async () => {
    mockGetFixture.mockResolvedValue({ data: fixture, error: null });
    const view = await render(<FixtureConfirmedScreen />);
    await screen.findByText('Tigers');
    expect(mockGetFixture).toHaveBeenCalledWith('f1');
    expect(screen.getByText('Match found')).toBeTruthy();
    expect(confirmedFacts()).toEqual(expect.arrayContaining(['Arena', 'Nicosia']));
    expect(view.toJSON()).toMatchSnapshot();
    await fireEvent.press(screen.getByRole('button', { name: 'View booking' }));
    expect(router.replace).toHaveBeenCalledWith('/my-bookings');
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(router.back).toHaveBeenCalled();
  });

  it('error: shown inline', async () => {
    mockGetFixture.mockResolvedValue({ data: null, error: { message: 'gone' } });
    await render(<FixtureConfirmedScreen />);
    expect(await screen.findByText('gone')).toBeTruthy();
  });

  it('error: "Try again" shows the skeleton and loads the same fixture again', async () => {
    mockGetFixture.mockResolvedValueOnce({ data: null, error: { message: 'gone' } });
    mockGetFixture.mockReturnValueOnce(new Promise(() => {}));
    await render(<FixtureConfirmedScreen />);
    await screen.findByText('gone');
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByTestId('fixture-confirmed-skeleton')).toBeTruthy();
    expect(screen.queryByText('gone')).toBeNull();
    expect(mockGetFixture).toHaveBeenCalledTimes(2);
    expect(mockGetFixture).toHaveBeenLastCalledWith('f1');
  });

  it('error: "Try again" then shows the fixture', async () => {
    mockGetFixture.mockResolvedValueOnce({ data: null, error: { message: 'gone' } });
    mockGetFixture.mockResolvedValueOnce({ data: fixture, error: null });
    await render(<FixtureConfirmedScreen />);
    await screen.findByText('gone');
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Tigers')).toBeTruthy();
  });

  it('missing id: no retry, since there is nothing to load', async () => {
    params.mockSearchParams = { kind: 'league' };
    await render(<FixtureConfirmedScreen />);
    expect(await screen.findByText('Missing booking.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(mockGetFixture).not.toHaveBeenCalled();
  });
});

// Times on "Match found" are Cyprus time (Asia/Nicosia), whatever zone the
// phone is set to. Cyprus is UTC+2 in winter and UTC+3 in summer.
describe.each(['Asia/Nicosia', 'America/New_York', 'Asia/Tokyo'])('Fixture confirmed times, phone on %s', (zone) => {
  afterEach(restorePhoneZone);
  beforeEach(() => {
    onPhoneIn(zone);
    for (const key of Object.keys(mockTables)) delete mockTables[key];
    mockTables.venues = { data: { name: 'Arena', city: 'Nicosia' }, error: null };
  });

  it('matched squad post: the instant shown in Cyprus time (winter, UTC+2)', async () => {
    params.mockSearchParams = { kind: 'squad', id: 'sp1' };
    mockTables.squad_posts = {
      data: {
        team_id: 'a',
        matched_team_id: 'b',
        venue_id: 'v1',
        scheduled_at: '2026-11-14T17:00:00+00:00',
        format: '5v5',
        payment_mode: 'split',
      },
      error: null,
    };
    mockTables.teams = {
      data: [
        { id: 'a', name: 'Tigers' },
        { id: 'b', name: 'Lions' },
      ],
      error: null,
    };
    await render(<FixtureConfirmedScreen />);
    await screen.findByTestId('fixture-confirmed-facts');
    expect(confirmedFacts()).toEqual(expect.arrayContaining(['Sat 14 Nov', '19:00']));
  });

  it('matched squad post: summer time (UTC+3) and a late kick-off on the right Cyprus day', async () => {
    params.mockSearchParams = { kind: 'squad', id: 'sp1' };
    mockTables.squad_posts = {
      data: {
        team_id: 'a',
        matched_team_id: 'b',
        venue_id: null,
        scheduled_at: '2026-07-04T20:30:00+00:00',
        format: '5v5',
        payment_mode: 'split',
      },
      error: null,
    };
    mockTables.teams = { data: [], error: null };
    await render(<FixtureConfirmedScreen />);
    await screen.findByTestId('fixture-confirmed-facts');
    expect(confirmedFacts()).toEqual(expect.arrayContaining(['Sat 4 Jul', '23:30']));
  });

  it('plain booking: its Cyprus day and start time, as stored', async () => {
    params.mockSearchParams = { kind: 'booking', id: 'b1' };
    mockTables.venue_bookings = {
      data: { venue_id: 'v1', booking_day: '2026-11-14', start_time: '19:00:00', format: '5v5' },
      error: null,
    };
    await render(<FixtureConfirmedScreen />);
    await screen.findByTestId('fixture-confirmed-facts');
    expect(confirmedFacts()).toEqual(expect.arrayContaining(['Sat 14 Nov', '19:00']));
    expect(confirmedFacts()).toEqual(expect.arrayContaining(['Arena', 'Nicosia']));
  });

  it('plain booking: a booking error retries the same booking', async () => {
    params.mockSearchParams = { kind: 'booking', id: 'b1' };
    mockTables.venue_bookings = { data: null, error: { message: 'offline' } };
    await render(<FixtureConfirmedScreen />);
    await screen.findByText('offline');
    mockTables.venue_bookings = {
      data: { venue_id: 'v1', booking_day: '2026-11-14', start_time: '19:00:00', format: '5v5' },
      error: null,
    };
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByTestId('fixture-confirmed-facts');
    expect(confirmedFacts()).toEqual(expect.arrayContaining(['Sat 14 Nov', '19:00']));
  });
});

describe('Fixture chat (S13: the messages components)', () => {
  beforeEach(() => {
    params.mockSearchParams = { fixtureId: 'f1' };
    mockGetFixture.mockResolvedValue({ data: fixture, error: null });
  });

  it('loading', async () => {
    mockListMessages.mockReturnValue(new Promise(() => {}));
    await render(<FixtureChatScreen />);
    expect(screen.getByTestId('chat-skeleton')).toBeTruthy();
  });

  it('empty: one line, the fixture in the header', async () => {
    mockListMessages.mockResolvedValue({ data: [], error: null });
    await render(<FixtureChatScreen />);
    expect(await screen.findByText('No messages yet.')).toBeTruthy();
    expect(screen.getByText('Tigers v Lions')).toBeTruthy();
  });

  // S22: the header opens the other captain's team (you captain the home side here).
  it('the header opens the other team', async () => {
    mockListMessages.mockResolvedValue({ data: [], error: null });
    await render(<FixtureChatScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Tigers v Lions' }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 'away' } });
  });

  it('error: one line with Try again, which loads again', async () => {
    mockListMessages.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
    mockListMessages.mockResolvedValueOnce({ data: [], error: null });
    await render(<FixtureChatScreen />);
    await screen.findByText('offline');
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No messages yet.')).toBeTruthy();
  });

  it('populated: my team on the right on night (R8), theirs on the left on surface', async () => {
    mockListMessages.mockResolvedValue({
      data: [
        { id: 'm1', message: 'Hi', sender_team_id: 'away', sender_team_name: 'Lions', sender_name: null, sender_key: 'away', created_at: '2026-11-17T10:00:00Z' },
        { id: 'm2', message: 'Hello', sender_team_id: 'home', sender_team_name: 'Tigers', sender_name: null, sender_key: 'home', created_at: '2026-11-17T10:01:00Z' },
      ],
      error: null,
    });
    await render(<FixtureChatScreen />);
    await screen.findByText('Hello');
    expect(StyleSheet.flatten(screen.getByTestId('bubble-mine').props.style).backgroundColor).toBe(colors.night);
    expect(StyleSheet.flatten(screen.getByTestId('bubble-theirs').props.style).backgroundColor).toBe(colors.surface);
    // More than a week ago: the date pill shows the date.
    expect(screen.getByText('17 Nov 2026')).toBeTruthy();
  });

  it('sends the trimmed message and reports with the same arguments', async () => {
    mockListMessages.mockResolvedValue({ data: [], error: null });
    mockSendMessage.mockResolvedValue({ error: null });
    await render(<FixtureChatScreen />);
    await screen.findByText('Tigers v Lions');
    await fireEvent.changeText(screen.getByLabelText('Message'), '  see you there ');
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(mockSendMessage).toHaveBeenCalledWith('f1', 'see you there'));
    expect(screen.getByLabelText('Message').props.value).toBe('');

    await fireEvent.press(screen.getByRole('button', { name: 'More' }));
    await fireEvent.changeText(screen.getByLabelText('Reason'), 'rude');
    await fireEvent.press(screen.getByRole('button', { name: 'Send report' }));
    await waitFor(() =>
      expect(mockSubmitReport).toHaveBeenCalledWith({
        reporterId: 'me',
        context: 'fixture_chat',
        contextId: 'f1',
        reason: 'rude',
      })
    );
  });

  it('Back goes back', async () => {
    mockListMessages.mockResolvedValue({ data: [], error: null });
    await render(<FixtureChatScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(router.back).toHaveBeenCalled();
  });

  // S12, A6: a minor captain on either side turns free text off (the
  // server refuses it); the one-line error says what to do instead.
  it('a minor captain: the refusal in one line, the message kept', async () => {
    mockListMessages.mockResolvedValue({ data: [], error: null });
    mockSendMessage.mockResolvedValue({ error: { message: 'minor_chat_blocked' } });
    await render(<FixtureChatScreen />);
    await screen.findByText('Tigers v Lions');
    await fireEvent.changeText(screen.getByLabelText('Message'), 'hi');
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    const line = await screen.findByText('Chat is off for this fixture. Propose a date instead.');
    expect(String(line.props.children).split(/\s+/).length).toBeLessThanOrEqual(10);
    await waitFor(() => expect(screen.getByLabelText('Message').props.value).toBe('hi'));
  });

  it('a locked account (under 14): the age line', async () => {
    mockListMessages.mockResolvedValue({ data: [], error: null });
    mockSendMessage.mockResolvedValue({ error: { message: 'too_young' } });
    await render(<FixtureChatScreen />);
    await screen.findByText('Tigers v Lions');
    await fireEvent.changeText(screen.getByLabelText('Message'), 'hi');
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('You must be 14 or older to use Futty.')).toBeTruthy();
  });

  // S13: the rate limit covers fixture chat too.
  it('over the rate limit: one line', async () => {
    mockListMessages.mockResolvedValue({ data: [], error: null });
    mockSendMessage.mockResolvedValue({ error: { message: 'rate_limited' } });
    await render(<FixtureChatScreen />);
    await screen.findByText('Tigers v Lions');
    await fireEvent.changeText(screen.getByLabelText('Message'), 'hi');
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Too many messages. Try again in a minute.')).toBeTruthy();
  });
});

// R8 (Futty Redesign 2, R8.jpeg used as image 22): the header's facts as
// pills, team circles and names on the other side, night bubbles for mine,
// a 48 pt pill field and a green circle Send that is there but off when empty.
describe('Fixture chat, R8 look', () => {
  const scheduled = { ...fixture, scheduled_day: '2026-11-21', scheduled_time: '19:30:00' };
  const twoRuns = [
    { id: 'm1', message: 'Can we move it?', sender_team_id: 'away', sender_team_name: 'Lions', sender_name: null, sender_key: 'away', created_at: '2026-11-17T10:00:00Z' },
    { id: 'm2', message: 'Works for us.', sender_team_id: 'away', sender_team_name: 'Lions', sender_name: null, sender_key: 'away', created_at: '2026-11-17T10:00:30Z' },
    { id: 'm3', message: 'Same here.', sender_team_id: 'home', sender_team_name: 'Tigers', sender_name: null, sender_key: 'home', created_at: '2026-11-17T10:01:00Z' },
  ];

  beforeEach(() => {
    params.mockSearchParams = { fixtureId: 'f1' };
    mockGetFixture.mockResolvedValue({ data: scheduled, error: null });
  });

  it('the title "Home v Away" wraps, never cut', async () => {
    mockListMessages.mockResolvedValue({ data: [], error: null });
    await render(<FixtureChatScreen />);
    await screen.findByText('Tigers v Lions');
    expectNotCut('Tigers v Lions');
  });

  it('day, time and venue each in its own grey pill, never joined with "·"', async () => {
    mockListMessages.mockResolvedValue({ data: [], error: null });
    await render(<FixtureChatScreen />);
    await screen.findByText('Tigers v Lions');
    const pills = screen.getAllByTestId(/^fixture-chat-fact-/);
    const words = pills.map((p) => p.props.accessibilityLabel as string);
    expect(words).toEqual(['Sat 21 Nov', '19:30', 'Arena']);
    for (const w of words) expect(w).not.toMatch(/·/);
    expect(StyleSheet.flatten(pills[0].props.style).backgroundColor).toBe(colors.fill);
  });

  it('no day, time or venue yet: no pills', async () => {
    mockGetFixture.mockResolvedValue({ data: { ...fixture, venue: null }, error: null });
    mockListMessages.mockResolvedValue({ data: [], error: null });
    await render(<FixtureChatScreen />);
    await screen.findByText('Tigers v Lions');
    expect(screen.queryAllByTestId(/^fixture-chat-fact-/)).toHaveLength(0);
  });

  it("the other side: the team's circle and name once per run, never Captain; mine on night", async () => {
    mockListMessages.mockResolvedValue({ data: twoRuns, error: null });
    await render(<FixtureChatScreen />);
    await screen.findByText('Same here.');
    // Messages without a sender (before S13) show the team's name, as before.
    expect(screen.getAllByTestId('bubble-sender', { includeHiddenElements: true })).toHaveLength(1);
    expect(screen.getByTestId('bubble-sender', { includeHiddenElements: true }).props.children).toBe('Lions');
    expect(screen.getAllByTestId('bubble-sender-avatar', { includeHiddenElements: true })).toHaveLength(1);
    expect(screen.queryByText(/Captain/)).toBeNull();
    expect(StyleSheet.flatten(screen.getByTestId('bubble-mine').props.style).backgroundColor).toBe(colors.night);
    expect(StyleSheet.flatten(screen.getByText('Same here.').props.style).color).toBe(colors.onNight);
    for (const theirs of screen.getAllByTestId('bubble-theirs')) {
      expect(StyleSheet.flatten(theirs.props.style).backgroundColor).toBe(colors.surface);
    }
    expect(screen.getByLabelText('Lions, Can we move it?, 12:00')).toBeTruthy();
  });

  it('no read receipts in fixture chat today, so no "Seen"', async () => {
    mockListMessages.mockResolvedValue({ data: twoRuns, error: null });
    await render(<FixtureChatScreen />);
    await screen.findByText('Same here.');
    expect(screen.queryByText('Seen')).toBeNull();
    expect(screen.queryByTestId(/^tick-/)).toBeNull();
  });

  it('the day pill between days is a grey pill', async () => {
    mockListMessages.mockResolvedValue({ data: twoRuns, error: null });
    await render(<FixtureChatScreen />);
    await screen.findByText('Same here.');
    expect(StyleSheet.flatten(screen.getByTestId('date-pill').props.style).backgroundColor).toBe(colors.fill);
  });

  it('Send: a 48 pt green circle, there but off when empty (you still cannot send nothing)', async () => {
    mockListMessages.mockResolvedValue({ data: [], error: null });
    mockSendMessage.mockResolvedValue({ error: null });
    await render(<FixtureChatScreen />);
    await screen.findByText('Tigers v Lions');
    const send = screen.getByTestId('chat-send');
    expect(send.props.accessibilityState).toMatchObject({ disabled: true });
    expect(StyleSheet.flatten(send.props.style)).toMatchObject({ width: 48, height: 48, backgroundColor: colors.green });
    await fireEvent.press(send);
    expect(mockSendMessage).not.toHaveBeenCalled();
    expect(StyleSheet.flatten(screen.getByLabelText('Message').props.style)).toMatchObject({ minHeight: 48, borderRadius: 24 });
    await fireEvent.changeText(screen.getByLabelText('Message'), 'hi');
    expect(screen.getByTestId('chat-send').props.accessibilityState).toMatchObject({ disabled: false });
    await fireEvent.press(screen.getByTestId('chat-send'));
    await waitFor(() => expect(mockSendMessage).toHaveBeenCalledWith('f1', 'hi'));
  });

  it.each(CASES)('%s, %s: title, team names, times and pills never cut; mine on night', async (scheme, _l, slider, phone) => {
    mockListMessages.mockResolvedValue({ data: twoRuns, error: null });
    await show(<FixtureChatScreen />, scheme, slider, phone);
    await screen.findByText('Same here.');
    for (const t of ['Tigers v Lions', 'Sat 21 Nov', '19:30', 'Arena', '12:00']) expectNotCut(t);
    expect(screen.getByTestId('bubble-sender', { includeHiddenElements: true }).props.numberOfLines ?? 0).toBe(0);
    expect(StyleSheet.flatten(screen.getByTestId('bubble-mine').props.style).backgroundColor).toBe(palette(scheme).night);
  });

  it.each(A11Y_CASES)('%s: the chat follows it and still sends', async (name, settings) => {
    mockListMessages.mockResolvedValue({ data: twoRuns, error: null });
    mockSendMessage.mockResolvedValue({ error: null });
    await showWith(<FixtureChatScreen />, settings);
    await screen.findByText('Same here.');
    for (const t of ['Tigers v Lions', 'Can we move it?', 'Same here.']) expectFontFollows(t, name);
    expectNotCut('Tigers v Lions');
    await fireEvent.changeText(screen.getByLabelText('Message'), 'ok');
    await fireEvent.press(screen.getByTestId('chat-send'));
    await waitFor(() => expect(mockSendMessage).toHaveBeenCalledWith('f1', 'ok'));
  });
});

// R8 core (Panos, 7 December 2026): who sent it, as fixture_chat_messages
// names him; no Captain pill (only captains can send).
describe('Fixture chat, R8 core: who sent it', () => {
  const LONG = 'Konstantinos Papadopoulos-Christodoulides the Third';
  const scheduled = { ...fixture, scheduled_day: '2026-11-21', scheduled_time: '19:30:00' };
  const msg = (id: string, message: string, team: 'home' | 'away', sender: string | null, key: string, at: string) => ({
    id,
    message,
    sender_team_id: team,
    sender_team_name: team === 'home' ? 'Tigers' : 'Lions',
    sender_name: sender,
    sender_key: key,
    created_at: at,
  });
  const named = [
    msg('m1', 'Older one.', 'away', null, 'away', '2026-11-17T09:00:00Z'),
    msg('m2', 'Can we move it?', 'away', 'Andreas Ellinas', 'p-andreas', '2026-11-17T10:00:00Z'),
    msg('m3', 'Works for us.', 'away', 'Andreas Ellinas', 'p-andreas', '2026-11-17T10:00:30Z'),
    msg('m4', 'Same here.', 'home', 'Me Myself', 'p-me', '2026-11-17T10:01:00Z'),
  ];

  beforeEach(() => {
    params.mockSearchParams = { fixtureId: 'f1' };
    mockGetFixture.mockResolvedValue({ data: scheduled, error: null });
  });

  afterEach(async () => {
    await screen.unmount();
    await i18n.changeLanguage('en');
  });

  it("with a sender: his name and circle once per run; without one: the team's, as before; never Captain", async () => {
    mockListMessages.mockResolvedValue({ data: named, error: null });
    await render(<FixtureChatScreen />);
    await screen.findByText('Same here.');
    const names = screen.getAllByTestId('bubble-sender', { includeHiddenElements: true }).map((n) => n.props.children);
    expect(names.sort()).toEqual(['Andreas Ellinas', 'Lions']);
    expect(screen.getAllByTestId('bubble-sender-avatar', { includeHiddenElements: true })).toHaveLength(2);
    expect(screen.queryByText(/Captain/)).toBeNull();
    expect(screen.getByLabelText('Andreas Ellinas, Can we move it?, 12:00')).toBeTruthy();
    expect(screen.getByLabelText('Lions, Older one., 11:00')).toBeTruthy();
    // Mine stays mine (by my team), with no name.
    expect(screen.getByLabelText(/^You, Same here\./)).toBeTruthy();
  });

  it('two senders from one team in a row: two runs, each with its name', async () => {
    mockListMessages.mockResolvedValue({
      data: [
        msg('m1', 'First.', 'away', 'Andreas Ellinas', 'p-andreas', '2026-11-17T10:00:00Z'),
        msg('m2', 'Second.', 'away', 'Sotiris Kyriakou', 'p-sotiris', '2026-11-17T10:00:10Z'),
      ],
      error: null,
    });
    await render(<FixtureChatScreen />);
    await screen.findByText('Second.');
    const names = screen.getAllByTestId('bubble-sender', { includeHiddenElements: true }).map((n) => n.props.children);
    expect(names.sort()).toEqual(['Andreas Ellinas', 'Sotiris Kyriakou']);
  });

  it('in Greek: the same names (the server\u2019s), no new words', async () => {
    await i18n.changeLanguage('el');
    mockListMessages.mockResolvedValue({ data: named, error: null });
    await render(<FixtureChatScreen />);
    await screen.findByText('Same here.');
    expect(screen.getByLabelText('Andreas Ellinas, Can we move it?, 12:00')).toBeTruthy();
  });

  it('reads through the server, which names the sender', async () => {
    mockListMessages.mockResolvedValue({ data: [], error: null });
    await render(<FixtureChatScreen />);
    await waitFor(() => expect(mockListMessages).toHaveBeenCalledWith('f1'));
  });

  it.each(CASES)('%s, %s: a long sender name wraps, never cut', async (scheme, _l, slider, phone) => {
    mockListMessages.mockResolvedValue({
      data: [msg('m1', 'Hi.', 'away', LONG, 'p-long', '2026-11-17T10:00:00Z'), msg('m2', 'Yes.', 'home', 'Me', 'p-me', '2026-11-17T10:01:00Z')],
      error: null,
    });
    await show(<FixtureChatScreen />, scheme, slider, phone);
    await screen.findByText('Yes.');
    const sender = screen.getByTestId('bubble-sender', { includeHiddenElements: true });
    expect(sender.props.children).toBe(LONG);
    expect(sender.props.numberOfLines ?? 0).toBe(0);
    expect(sender.props.ellipsizeMode).toBeUndefined();
    expect(StyleSheet.flatten(screen.getByTestId('bubble-mine').props.style).backgroundColor).toBe(palette(scheme).night);
  });
});

describe('fixtureChatMessages', () => {
  it('R8 core: the sender\u2019s name and key when the server gives them, else the team\u2019s', () => {
    const rows = fixtureChatMessages(
      [
        { id: 'a', fixture_id: 'f1', message: 'x', sender_team_id: 'away', sender_team_name: 'Lions', sender_name: 'Andreas', sender_key: 'p-a', created_at: '2026-11-17T10:00:00Z' },
        { id: 'b', fixture_id: 'f1', message: 'y', sender_team_id: 'away', sender_team_name: 'Lions', sender_name: null, sender_key: 'away', created_at: '2026-11-17T11:00:00Z' },
        { id: 'c', fixture_id: 'f1', message: 'z', sender_team_id: 'away', sender_team_name: 'Lions', sender_name: '  ', sender_key: 'away', created_at: '2026-11-17T12:00:00Z' },
      ],
      'home'
    );
    expect(rows.map((r) => [r.id, r.sender_id, r.sender_name])).toEqual([
      ['c', 'away', 'Lions'],
      ['b', 'away', 'Lions'],
      ['a', 'p-a', 'Andreas'],
    ]);
  });

  it('newest first, mine by my team, with the body', () => {
    const rows = fixtureChatMessages(
      [
        { id: 'a', message: 'old', sender_team_id: 'home', created_at: '2026-11-17T10:00:00Z' },
        { id: 'b', message: 'new', sender_team_id: 'away', created_at: '2026-11-17T11:00:00Z' },
      ] as never,
      'home'
    );
    expect(rows.map((r) => [r.id, r.mine, r.body])).toEqual([
      ['b', false, 'new'],
      ['a', true, 'old'],
    ]);
    expect(fixtureChatMessages([{ id: 'a', message: 'x', sender_team_id: 'home', created_at: '2026-11-17T10:00:00Z' }] as never, null)[0].mine).toBe(false);
  });
});

// Every date and time is Cyprus time (Asia/Nicosia), whatever zone the phone is in.
describe.each(ZONES_AND_SEASONS)('Fixture chat times, phone on %s in %s', (zone, season) => {
  const sent = CYPRUS_LATE_KICKOFF[season];
  beforeEach(() => {
    onPhoneIn(zone);
    params.mockSearchParams = { fixtureId: 'f1' };
    mockGetFixture.mockResolvedValue({ data: fixture, error: null });
  });
  afterEach(restorePhoneZone);

  it('each message shows the Cyprus time it was sent', async () => {
    mockListMessages.mockResolvedValue({
      data: [{ id: 'm1', message: 'Hi', sender_team_id: 'away', sender_team_name: 'Lions', sender_name: null, sender_key: 'away', created_at: sent.iso }],
      error: null,
    });
    await render(<FixtureChatScreen />);
    await screen.findByText('Hi');
    expect(screen.getByText(sent.clock)).toBeTruthy();
  });
});
