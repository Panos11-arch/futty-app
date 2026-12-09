// The in-app row notify-opposition-matched writes for each player (type
// match_payment_due), kept here so it can be tested without serving.
//
// N4c-1e: title and body stay today's English (app builds already on phones
// read them); data also carries the values and the "words": "values" marker,
// so the inbox and notify-send-pushes build the words in the reader's
// language (_shared/notification-text.ts). The Expo push this function sends
// itself is unchanged.
import { cyprusToday } from '../_shared/cyprus-time.ts';

/** "Sat 20:00": the kickoff's short weekday and time, in Cyprus time. */
export function formatWhen(iso: string) {
  const date = new Date(iso);
  const weekday = date.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'Asia/Nicosia' });
  const time = date.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Nicosia',
  });
  return `${weekday} ${time}`;
}

export type MatchedRowInput = {
  profileId: string;
  postId: string;
  bookingId: string | null;
  needsPayment: boolean;
  team: string;
  opponent: string;
  format: string;
  venue: string;
  scheduledAt: string;
};

export function matchedTitle(needsPayment: boolean): string {
  return needsPayment ? 'Your team is playing — pay your share' : 'Your team is playing!';
}

export function matchedBody(input: Omit<MatchedRowInput, 'profileId' | 'postId' | 'bookingId'>): string {
  const when = formatWhen(input.scheduledAt);
  return input.needsPayment
    ? `${input.team} vs ${input.opponent} — ${input.format} at ${input.venue}, ${when}. Pay your share to lock in the match.`
    : `${input.team} vs ${input.opponent} — ${input.format} at ${input.venue}, ${when}. It's on!`;
}

export function matchedNotificationRow(input: MatchedRowInput) {
  const time = formatWhen(input.scheduledAt).split(' ')[1];
  return {
    profile_id: input.profileId,
    type: 'match_payment_due',
    title: matchedTitle(input.needsPayment),
    body: matchedBody(input),
    data: {
      postId: input.postId,
      bookingId: input.bookingId,
      // N4c-1e: the variant and values the words are built from.
      words: 'values',
      variant: input.needsPayment ? 'team_playing_pay' : 'team_playing',
      team: input.team,
      opponent: input.opponent,
      format: input.format,
      venue: input.venue,
      game_weekday: cyprusToday(new Date(input.scheduledAt)),
      time,
    },
  };
}
