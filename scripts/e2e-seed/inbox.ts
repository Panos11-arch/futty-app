// Step 11 of the seed (notifications.yaml): each platform's first login gets
// five notices, one per inbox group and one per kind of disc, plus a second
// freed slot that groups with the first (R3), after the seed
// has cleared every e2e login's notifications. Written as the server writes
// them (the same titles and data), straight into notifications.
import { E2E_TEAMS, E2E_USERS, E2E_VENUE, type Platform } from './config';
import { cyprusToday } from './slot';

export type E2eInboxRow = {
  profile_id: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
};

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

/** "Mon 30 Nov", in Cyprus: how the server now writes a day (20261130174549). */
export function e2eNoticeDay(at: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Nicosia',
  }).formatToParts(at);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('weekday')} ${part('day')} ${part('month')}`;
}

function userId(ids: ReadonlyMap<string, string>, platform: Platform, n: 1 | 2): string {
  const user = E2E_USERS.filter((u) => u.platform === platform)[n - 1];
  const id = user && ids.get(user.email);
  if (!id) throw new Error(`no id for the ${platform} login ${n}`);
  return id;
}

/**
 * The first login's inbox, per platform: a friend request from the second
 * login a few minutes ago (Today, their avatar), captaincy of its own e2e
 * team 3 days ago (Last 7 days, the team's badge), a freed slot at E2E Arena
 * 10 days ago and another 12 days ago, both read (Last 30 days, one card of
 * two with the calendar icon), and man of the match 40 days ago (Earlier, the
 * trophy icon). The days apart keep each in its group
 * whenever the flow runs on the seed's day.
 */
export function e2eInboxNotifications(ids: ReadonlyMap<string, string>, now: Date): E2eInboxRow[] {
  const ago = (ms: number) => new Date(now.getTime() - ms);
  return (['ios', 'android'] as Platform[]).flatMap((platform) => {
    const me = userId(ids, platform, 1);
    const friend = userId(ids, platform, 2);
    const friendName = E2E_USERS.filter((u) => u.platform === platform)[1].fullName;
    const myEmail = E2E_USERS.filter((u) => u.platform === platform)[0].email;
    const team = E2E_TEAMS.find((t) => t.captainEmail === myEmail);
    if (!team) throw new Error(`no e2e team for ${myEmail}`);
    const slotDay = ago(10 * DAY);
    const olderSlotDay = ago(12 * DAY);
    return [
      {
        profile_id: me,
        type: 'friend_request',
        title: 'Friend request',
        body: `${friendName} wants to be friends`,
        data: { profileId: friend },
        read_at: null,
        created_at: ago(5 * MINUTE).toISOString(),
      },
      {
        profile_id: me,
        type: 'team_captain',
        title: 'You’re captain',
        body: `You’re now captain of ${team.name}.`,
        data: { teamId: team.id },
        read_at: null,
        created_at: ago(3 * DAY).toISOString(),
      },
      {
        profile_id: me,
        type: 'booking_slot',
        title: 'A slot just opened up',
        body: `${E2E_VENUE.name} has a free slot on ${e2eNoticeDay(slotDay)}`,
        data: { venueId: E2E_VENUE.id, day: cyprusToday(slotDay) },
        read_at: ago(9 * DAY).toISOString(),
        created_at: slotDay.toISOString(),
      },
      {
        profile_id: me,
        type: 'booking_slot',
        title: 'A slot just opened up',
        body: `${E2E_VENUE.name} has a free slot on ${e2eNoticeDay(olderSlotDay)}`,
        data: { venueId: E2E_VENUE.id, day: cyprusToday(olderSlotDay) },
        read_at: ago(11 * DAY).toISOString(),
        created_at: olderSlotDay.toISOString(),
      },
      {
        profile_id: me,
        type: 'motm_vote_open',
        title: 'Man of the match',
        body: `Bibs 3-2 Non-bibs. Who was man of the match? Voting closes ${e2eNoticeDay(ago(39 * DAY))} at 21:00.`,
        data: {},
        read_at: ago(39 * DAY).toISOString(),
        created_at: ago(40 * DAY).toISOString(),
      },
    ];
  });
}
