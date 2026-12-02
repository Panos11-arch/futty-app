// Step 11 of the seed: the first login's inbox for .maestro/flows/notifications.yaml.
import { discFor, groupInbox } from '@/lib/notification-inbox';
import type { AppNotification } from '@/lib/notifications';

import { E2E_TEAMS, E2E_USERS, E2E_VENUE } from './config';
import { e2eInboxNotifications, e2eNoticeDay } from './inbox';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const ids = new Map(E2E_USERS.map((u, i) => [u.email, `user-${i}`]));
const idOf = (email: string) => ids.get(email);
const first = (platform: 'ios' | 'android') => E2E_USERS.filter((u) => u.platform === platform)[0];
const second = (platform: 'ios' | 'android') => E2E_USERS.filter((u) => u.platform === platform)[1];

// 12:00 in Cyprus on Monday 30 November 2026.
describe('the e2e inbox', () => {
  const now = new Date('2026-11-30T10:00:00Z');
  const rows = e2eInboxNotifications(ids, now);

  it.each(['ios', 'android'] as const)('%s: only the first login, the two freed slots in one group, in the order the flow reads', (platform) => {
    const mine = rows.filter((r) => r.profile_id === idOf(first(platform).email));
    expect(mine).toHaveLength(5);
    const list = mine.map((r, i) => ({ ...r, id: `${i}` })) as unknown as AppNotification[];
    expect(groupInbox(list, now).map((g) => [g.title, g.data.map((n) => n.type)])).toEqual([
      ['Today', ['friend_request']],
      ['Last 7 days', ['team_captain']],
      ['Last 30 days', ['booking_slot', 'booking_slot']],
      ['Earlier', ['motm_vote_open']],
    ]);
  });

  it.each(['ios', 'android'] as const)('%s: an avatar, a badge and the logo, as the server sends them', (platform) => {
    const mine = rows.filter((r) => r.profile_id === idOf(first(platform).email)) as unknown as AppNotification[];
    const team = E2E_TEAMS.find((t) => t.captainEmail === first(platform).email);
    expect(mine.map(discFor)).toEqual([
      { kind: 'player', profileId: idOf(second(platform).email) },
      { kind: 'team', teamId: team?.id },
      { kind: 'futty' },
      { kind: 'futty' },
      { kind: 'futty' },
    ]);
    expect(mine[0].body).toBe(`${second(platform).fullName} wants to be friends`);
    expect(mine[1].body).toBe(`You’re now captain of ${team?.name}.`);
  });

  it('the freed slot says its day in words, read, unlike the two newest', () => {
    const slot = rows.find((r) => r.type === 'booking_slot');
    expect(slot?.body).toBe(`${E2E_VENUE.name} has a free slot on Fri 20 Nov`);
    expect(slot?.data).toEqual({ venueId: E2E_VENUE.id, day: '2026-11-20' });
    expect(rows.filter((r) => r.read_at === null).map((r) => r.type)).toEqual([
      'friend_request',
      'team_captain',
      'friend_request',
      'team_captain',
    ]);
  });

  it('never writes for the second logins or anyone else', () => {
    const firsts = new Set([idOf(first('ios').email), idOf(first('android').email)]);
    expect(rows.every((r) => firsts.has(r.profile_id))).toBe(true);
  });
});

// The flow may run hours after the seed, past midnight: it reads only the
// three older groups, which stay put whenever in the seed's day it runs.
it.each(['2026-11-29T22:01:00Z', '2026-11-30T21:59:00Z'])('seeded at %s and read up to a day later, the older three keep their groups', (seeded) => {
  const rows = e2eInboxNotifications(ids, new Date(seeded)).filter((r) => r.profile_id === idOf(first('ios').email));
  const list = rows.map((r, i) => ({ ...r, id: `${i}` })) as unknown as AppNotification[];
  for (const hours of [0, 12, 24]) {
    const read = new Date(new Date(seeded).getTime() + hours * 60 * 60 * 1000);
    const groups = groupInbox(list, read).filter((g) => g.title !== 'Today');
    expect(groups.flatMap((g) => g.data.filter((n) => n.type !== 'friend_request').map((n) => [g.title, n.type]))).toEqual([
      ['Last 7 days', 'team_captain'],
      ['Last 30 days', 'booking_slot'],
      ['Last 30 days', 'booking_slot'],
      ['Earlier', 'motm_vote_open'],
    ]);
  }
});

describe('e2eNoticeDay', () => {
  it.each([
    ['2026-11-30T10:00:00Z', 'Mon 30 Nov'],
    ['2026-11-29T22:30:00Z', 'Mon 30 Nov'], // 00:30 in Cyprus
    ['2027-03-01T10:00:00Z', 'Mon 1 Mar'],
  ])('%s is %s', (iso, words) => {
    expect(e2eNoticeDay(new Date(iso))).toBe(words);
  });
});

it('fails loudly when a login is missing', () => {
  expect(() => e2eInboxNotifications(new Map(), new Date())).toThrow('no id for the ios login 1');
});
