// Switching after booking (P12; spec 13 "Switching after booking"): 5 v 5 /
// 6 v 6, and (P2, Panos 8 December) a 7 v 7 on two 5-a-side pitches to 5 v 5
// on one of them; (P2b) on a half pitch too, by either captain, each team's
// money on its own line. Everything shown comes from booking_detail's 'switch'
// (booking_switch_info on the server): this file only puts the server's
// amounts into words and the server's refusals into plain language. It never
// adds, divides or works out an amount: the 7 v 7 money for each number of
// benched players is a row the server sends, looked up here. It sends only
// the booking id, the players per side the server offered and, for a 7 v 7,
// which of the server's players the booker marked Bench or Remove.
import type { SwitchInfo } from '@/lib/booking-search';
import { describeBookingErrorMessage, SERVER_ERROR_FALLBACK } from '@/lib/booking-errors';
import { t } from '@/lib/i18n';
import { formatDate } from '@/lib/i18n/format';
import { formatEuros } from '@/lib/money/format';
import { ruleText } from '@/lib/rules';
import { supabase } from '@/lib/supabase';

/** P2: a player the booker can mark when a 7 v 7 has more than 10 players.
 *  The amounts are what that player would get if removed. */
export type SevenSwitchPlayer = {
  share_id: string;
  name: string;
  /** Paid: everything back (card and credit). */
  refund_cents: number;
  /** A payment still held: let go. */
  held_cents: number;
  /** Cash the venue ticked as received: handed back. */
  cash_back_cents: number;
};

/** P2: the money for one number of benched players, worked out by the server. */
export type SevenSwitchRow = {
  benched: number;
  players: number;
  money: 'refund' | 'extra' | 'none';
  each_cents: number;
  booker_money: 'refund' | 'extra' | 'none';
  booker_cents: number;
};

/** P2: booking_detail's 'switch' for a 7 v 7 on a pitch combination. */
export type SevenSwitchInfo = SwitchInfo & {
  from_players_per_side: 7;
  pay_all: boolean;
  /** How many players the booker must mark (players above 10). */
  extras_needed: number;
  /** The players the booker can mark: only the booker gets them. */
  extra_players: SevenSwitchPlayer[];
  money_by_benched: SevenSwitchRow[];
  /** The venue's 5-a-side price for the slot. */
  new_price_cents: number | null;
  kept_pitch: string | null;
  freed_pitch: string | null;
  /** P2b: a half pitch (two teams, each paying half), sent to its captains only. */
  half?: boolean;
  /** P2b: the caller's side. */
  team?: 'a' | 'b';
  /** P2b: each team's half of the 5-a-side price, rounded down by the server. */
  team_price_cents?: number;
  /** P2b: the other team's change, worked out by the server (5 players). */
  other_money?: HalfOtherMoney;
};

/** P2b: the other team's change in pitch part, from the server. booker_*
 *  is its captain's (who carries the leftover cents, or paid for everyone). */
export type HalfOtherMoney = Omit<SevenSwitchRow, 'benched'> & { pay_all: boolean };

export type SwitchChoice = 'bench' | 'remove';
/** share id -> the booker's mark. */
export type SwitchChoices = Record<string, SwitchChoice>;

export function isSevenSwitch(info: SwitchInfo | null | undefined): info is SevenSwitchInfo {
  return !!info && (info as Partial<SevenSwitchInfo>).from_players_per_side === 7;
}

/** P2b: a half-pitch 7 v 7, as the server sends it to a captain. */
export function isHalfSwitch(info: SwitchInfo | null | undefined): info is SevenSwitchInfo {
  return isSevenSwitch(info) && info.half === true;
}

/** The side the booking can switch to, when the caller may switch it now.
 *  P2b: on a half pitch either captain may, so the server's can_switch
 *  decides, booker or not. */
export function switchTarget(info: SwitchInfo | null | undefined, isBooker: boolean): 5 | 6 | null {
  if (!info || !info.can_switch || info.switched) return null;
  if (!isBooker && !isHalfSwitch(info)) return null;
  return info.to_players_per_side;
}

/** P2b: why a half-pitch captain can't switch, when it's the other team's
 *  size that stops him (the other captain switches, or nobody can). */
export function halfWaitingMessage(info: SwitchInfo | null | undefined): string | null {
  if (!isHalfSwitch(info) || info.switched || info.can_switch) return null;
  if (info.refusal !== 'other_captain_switches' && info.refusal !== 'both_teams_over_five') return null;
  return switchErrorMessage(info.refusal);
}

export function switchButtonLabel(to: 5 | 6): string {
  return t('bookingSwitch.button', { to });
}

/** "Sat 21 Nov at 12:00", in Cyprus. */
export function cyprusDayTimeLabel(iso: string): string {
  const date = new Date(iso);
  const day = formatDate(date, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Nicosia' });
  const time = formatDate(date, { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Nicosia' });
  return t('bookingSwitch.dayTime', { day, time });
}

/** Under the button: once only, until the server's cutoff. */
export function switchClosesLabel(info: SwitchInfo): string {
  return info.closes_at
    ? t('bookingSwitch.closesAt', { when: cyprusDayTimeLabel(info.closes_at) })
    : t('bookingSwitch.closes');
}

/** What the switch means for the players' money, with the server's amounts.
 *  callerInGame: the booker holds a spot, so their own amount (which carries
 *  the leftover cents) is worth saying when it differs. */
export function switchMoneyWords(info: SwitchInfo, venueName: string, callerInGame: boolean): string[] {
  const to = info.to_players_per_side;
  const words: string[] = [];
  if (to) words.push(t('bookingSwitch.becomes', { to }));
  const amount = formatEuros(info.each_cents ?? 0);
  const own = info.booker_cents !== undefined && info.booker_cents !== info.each_cents && callerInGame
    ? formatEuros(info.booker_cents)
    : null;
  if (info.money === 'refund') {
    // P1a: a booking under the 7 December policy: no credit.
    words.push(t('bookingSwitch.refundEach', { amount }));
    words.push(t('bookingSwitch.cashLess', { amount }));
    if (own) words.push(t('bookingSwitch.youGet', { amount: own }));
  } else if (info.money === 'credit') {
    words.push(t('bookingSwitch.creditEach', { amount, venue: venueName }));
    words.push(t('bookingSwitch.cashLess', { amount }));
    if (own) words.push(t('bookingSwitch.youGet', { amount: own }));
  } else if (info.money === 'extra') {
    words.push(t('bookingSwitch.extraEach', { amount }));
    words.push(t('bookingSwitch.cashMore', { amount }));
    if (own) words.push(t('bookingSwitch.youPayMore', { amount: own }));
  } else {
    words.push(t('bookingSwitch.noMoney'));
  }
  words.push(t('bookingSwitch.everyoneTold'));
  return words;
}

// ---- P2: 7 v 7 -> 5 v 5 -------------------------------------------------------

/** How many players the booker has marked. */
export function markedCount(choices: SwitchChoices): number {
  return Object.keys(choices).length;
}

/** Every player above 10 is marked, and nobody else: the switch can go. */
export function allMarked(info: SevenSwitchInfo, choices: SwitchChoices): boolean {
  return markedCount(choices) === info.extras_needed;
}

/** The server's money row for the players the booker benched; null until
 *  every extra player is marked, or when the server sent no rows. */
export function moneyRowFor(info: SevenSwitchInfo, choices: SwitchChoices): SevenSwitchRow | null {
  if (!allMarked(info, choices)) return null;
  const benched = Object.values(choices).filter((choice) => choice === 'bench').length;
  return info.money_by_benched.find((row) => row.benched === benched) ?? null;
}

/** The notice under the header: what marking means, and how many to mark. */
export function sevenNotice(info: SevenSwitchInfo): string[] {
  const words = [
    t('bookingSwitch.seven.noticeOnce'),
    t('bookingSwitch.seven.noticeBench'),
    t('bookingSwitch.seven.noticeRemove'),
  ];
  if (info.extras_needed > 0) words.push(t('bookingSwitch.seven.mark', { count: info.extras_needed }));
  return words;
}

/** The line under a player: what their mark means for them. */
export function sevenPlayerLine(info: SevenSwitchInfo, player: SevenSwitchPlayer, choice: SwitchChoice | undefined): string {
  if (choice === 'bench') return t('bookingSwitch.seven.lineBench');
  if (choice !== 'remove') return t('bookingSwitch.seven.linePlays');
  if (info.pay_all) return t('bookingSwitch.seven.lineRemovePayAll');
  if (player.held_cents > 0) return t('bookingSwitch.seven.lineRemoveHeld');
  if (player.cash_back_cents > 0) {
    return player.refund_cents > 0
      ? t('bookingSwitch.seven.lineRemoveCash', {
          cash: formatEuros(player.cash_back_cents),
          amount: formatEuros(player.refund_cents),
        })
      : t('bookingSwitch.seven.lineRemoveCashOnly', { cash: formatEuros(player.cash_back_cents) });
  }
  if (player.refund_cents > 0) {
    return t('bookingSwitch.seven.lineRemovePaid', { amount: formatEuros(player.refund_cents) });
  }
  return t('bookingSwitch.seven.lineRemoveNothing');
}

/** Panos, 10 December: the booker's (or the other team's captain's) own
 *  amount, as its own sentence after the line. Its direction is the
 *  server's booker_money, which can differ from everyone else's money. */
function ownSentence(bookerMoney: SevenSwitchRow['booker_money'], bookerCents: number, who: 'you' | 'captain'): string {
  const own = formatEuros(bookerCents);
  if (who === 'you') {
    if (bookerMoney === 'refund') return t('bookingSwitch.own.youBack', { own });
    if (bookerMoney === 'extra') return t('bookingSwitch.own.youMore', { own });
    return t('bookingSwitch.own.youNone');
  }
  if (bookerMoney === 'refund') return t('bookingSwitch.own.captainBack', { own });
  if (bookerMoney === 'extra') return t('bookingSwitch.own.captainMore', { own });
  return t('bookingSwitch.own.captainNone');
}

/** The line, then the own sentence when it says something the line doesn't. */
function withOwn(line: string, showOwn: boolean, row: Pick<SevenSwitchRow, 'booker_money' | 'booker_cents'>, who: 'you' | 'captain'): string {
  return showOwn ? `${line} ${ownSentence(row.booker_money, row.booker_cents, who)}` : line;
}

/** The one money line, from the server's row for the players benched. */
export function sevenMoneyLine(info: SevenSwitchInfo, choices: SwitchChoices, callerInGame: boolean): string {
  const row = moneyRowFor(info, choices);
  if (!row || info.new_price_cents === null) return t('bookingSwitch.seven.moneyMarkFirst');
  const price = formatEuros(info.new_price_cents);
  const own = formatEuros(row.booker_cents);
  if (info.pay_all) {
    if (row.booker_money === 'refund') return t('bookingSwitch.seven.moneyPayAllBack', { price, own });
    if (row.booker_money === 'extra') return t('bookingSwitch.seven.moneyPayAllMore', { price, own });
    return t('bookingSwitch.seven.moneyPayAllNone', { price });
  }
  const values = { players: row.players, price, each: formatEuros(row.each_cents) };
  const showOwn = callerInGame && (row.booker_cents !== row.each_cents || row.booker_money !== row.money);
  const key = row.money === 'refund' ? 'moneyRefund' : row.money === 'extra' ? 'moneyExtra' : 'moneyNone';
  return withOwn(t(`bookingSwitch.seven.${key}`, values), showOwn, row, 'you');
}

/** P2b: the switching captain's team line, from the server's row for the
 *  players he benched; price is his team's half, from the server. */
export function halfTeamLine(info: SevenSwitchInfo, choices: SwitchChoices): string {
  const row = moneyRowFor(info, choices);
  if (!row || info.team_price_cents === undefined) return t('bookingSwitch.seven.moneyMarkFirst');
  const price = formatEuros(info.team_price_cents);
  const own = formatEuros(row.booker_cents);
  if (info.pay_all) {
    if (row.booker_money === 'refund') return t('bookingSwitch.half.teamPayAllBack', { price, own });
    if (row.booker_money === 'extra') return t('bookingSwitch.half.teamPayAllMore', { price, own });
    return t('bookingSwitch.half.teamPayAllNone', { price });
  }
  const values = { players: row.players, price, each: formatEuros(row.each_cents) };
  const showOwn = row.booker_cents !== row.each_cents || row.booker_money !== row.money;
  const key = row.money === 'refund' ? 'teamRefund' : row.money === 'extra' ? 'teamExtra' : 'teamNone';
  return withOwn(t(`bookingSwitch.half.${key}`, values), showOwn, row, 'you');
}

/** P2b: the other team's line, with the server's amounts. */
export function halfOtherLine(info: SevenSwitchInfo): string | null {
  const other = info.other_money;
  if (!other || info.team_price_cents === undefined) return null;
  const price = formatEuros(info.team_price_cents);
  const own = formatEuros(other.booker_cents);
  if (other.pay_all) {
    if (other.booker_money === 'refund') return t('bookingSwitch.half.otherPayAllBack', { price, own });
    if (other.booker_money === 'extra') return t('bookingSwitch.half.otherPayAllMore', { price, own });
    return t('bookingSwitch.half.otherPayAllNone', { price });
  }
  const values = { players: other.players, price, each: formatEuros(other.each_cents) };
  const showOwn = other.booker_cents !== other.each_cents || other.booker_money !== other.money;
  const key = other.money === 'refund' ? 'otherRefund' : other.money === 'extra' ? 'otherExtra' : 'otherNone';
  return withOwn(t(`bookingSwitch.half.${key}`, values), showOwn, other, 'captain');
}

/** The line above the button: the pitch the game keeps and the one freed,
 *  by the server's names. */
export function sevenFreedLine(info: SevenSwitchInfo): string | null {
  return info.freed_pitch ? t('bookingSwitch.seven.freed', { pitch: info.freed_pitch }) : null;
}

/** switch_players_per_side's refusals (switch_refusal on the server) in
 *  plain words. */
export function switchErrorMessage(code: string): string {
  switch (code) {
    case 'not_booker':
      return t('bookingSwitch.errors.notBooker');
    case 'switch_closed':
      return ruleText(
        (r) => t('bookingSwitch.errors.closedHours', { hours: t('cancel.hours', { count: r.refund_cutoff_hours }) }),
        t('bookingSwitch.errors.closed'),
      );
    case 'already_switched':
      return t('bookingSwitch.errors.alreadySwitched');
    case 'already_that_format':
      return t('bookingSwitch.errors.alreadyThatFormat');
    case 'too_many_players':
      return t('bookingSwitch.errors.tooManyPlayers');
    case 'six_a_side_not_allowed':
      return t('bookingSwitch.errors.sixNotAllowed');
    case 'choices_needed':
      return t('bookingSwitch.errors.choicesNeeded');
    case 'invalid_choices':
      return t('bookingSwitch.errors.invalidChoices');
    // P2b: a half pitch.
    case 'not_captain':
      return t('bookingSwitch.errors.notCaptain');
    case 'opponent_not_joined':
      return t('bookingSwitch.errors.opponentNotJoined');
    case 'other_captain_switches':
      return t('bookingSwitch.errors.otherCaptainSwitches');
    case 'both_teams_over_five':
      return t('bookingSwitch.errors.bothOverFive');
    case 'not_switchable':
    case 'invalid_players_per_side':
      return t('bookingSwitch.errors.notSwitchable');
    case 'booking_cancelled':
      return t('bookingSwitch.errors.cancelled');
    case 'booking_not_confirmed':
      return t('bookingSwitch.errors.notConfirmed');
    default: {
      const words = describeBookingErrorMessage(code);
      return words === SERVER_ERROR_FALLBACK ? t('bookingSwitch.errors.failed') : words;
    }
  }
}

/** The second tap: resolves to null once switched, or the message to show.
 *  choices: a 7 v 7's marks, share ids from the server's extra_players. */
export async function switchPlayersPerSide(bookingId: string, to: 5 | 6, choices?: SwitchChoices): Promise<string | null> {
  const { error } = await supabase.rpc(
    'switch_players_per_side',
    choices
      ? { p_booking_id: bookingId, p_players_per_side: to, p_choices: choices }
      : { p_booking_id: bookingId, p_players_per_side: to },
  );
  return error ? switchErrorMessage(error.message) : null;
}
