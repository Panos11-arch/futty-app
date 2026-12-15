// The Terms of Use (app/account/terms.tsx), written from spec 13
// (docs/specs/13-payments-bookings.md) for the release (P7). Spec 13's
// "Legal check before real money": the terms must spell out the debt block
// across all venues and the credit rules. Every amount and time limit comes
// from public.app_rules, so the terms follow the rules with no code change.
// The founders read this wording before release; the decisions doc (#16)
// still asks for legal advice on venue credit. The Greek text the screen
// shows on a phone set to Greek is lib/terms-el.ts: change both together.
import { TERMS_CHILD_SAFETY, TERMS_POSTS } from '@/lib/posts/guidelines';
import { type AppRules, daysText, eurosText, hoursText, minutesText, monthsText } from '@/lib/rules';

export type TermsSection = { heading: string; paragraphs?: string[]; bullets?: string[] };

export const TERMS_UPDATED = 'December 2026';

/** [6, 12, 24] -> "6, 12 or 24 hours". */
/** When refunds can stop, before kickoff: [0, 6, 12, 24] -> "at kickoff, or
 *  6, 12 or 24 hours before kickoff". 0 is "until kickoff" (13 December). */
export function refundStopsText(hours: number[]): string {
  const before = hours.filter((h) => h > 0);
  const list = before.length ? `${hoursListText(before)} before kickoff` : '';
  if (!hours.includes(0)) return list;
  return list ? `at kickoff, or ${list}` : 'at kickoff';
}

export function hoursListText(hours: number[]): string {
  if (hours.length === 1) return hoursText(hours[0]);
  return `${hours.slice(0, -1).join(', ')} or ${hours[hours.length - 1]} hours`;
}

/** 72 -> "3 days", 6 -> "6 hours". */
function hoursOrDays(hours: number): string {
  return hours > 0 && hours % 24 === 0 ? daysText(hours / 24) : hoursText(hours);
}

function premiumOwnSpot(r: AppRules): string {
  return r.fee_premium_cents === 0
    ? 'pay no service fee on their own spot'
    : `pay a ${eurosText(r.fee_premium_cents)} service fee on their own spot`;
}

/** F1 (decided 4 December): one sentence while the two fees are equal
 *  (€0.45 however you pay); the two-part sentence if they ever differ. */
function serviceFee(r: AppRules): string {
  if (r.fee_each_pays_cents === r.fee_pay_all_cents) {
    return `Futty adds a ${eurosText(r.fee_each_pays_cents)} service fee for each player, however you pay.`;
  }
  return `Futty adds a service fee for each player: ${eurosText(r.fee_each_pays_cents)} when each player pays their own share, ${eurosText(r.fee_pay_all_cents)} when the booker pays for everyone in one payment. It is the same whatever the payment method.`;
}

export function termsSections(r: AppRules): TermsSection[] {
  // P1a (decided 7 December): each venue's cutoff, from the choices in the rules.
  const choices = refundStopsText(r.refund_cutoff_choices);
  const usual = hoursText(r.refund_cutoff_default_hours);
  const fee = eurosText(r.cancel_fee_cents);
  const collection = hoursText(r.collection_delay_hours);
  const free = minutesText(r.free_cancel_minutes);

  return [
    {
      heading: 'Your account',
      bullets: [
        // Spec 05 A2 (decided 24 November): 14, not 16.
        'You must be at least 14 years old to use Futty.',
        "You're responsible for the activity on your account and for keeping your login secure.",
        'Information you provide (name, username, profile details) must be accurate.',
      ],
    },
    {
      heading: 'Prices and the service fee',
      bullets: [
        'Each venue sets its pitch prices. The pitch price is split equally between the players the booking is for (10 for 5 v 5); any cents left over from the split go on the booker’s share.',
        serviceFee(r),
        `Premium players ${premiumOwnSpot(r)}.`,
        'The app shows what you pay, worked out by Futty from the venue’s prices, before you pay.',
      ],
    },
    {
      heading: 'Booking and paying',
      bullets: [
        'When booking, the booker chooses how the game is paid: the booker pays for everyone; each player pays their own share with the booker responsible for any spot left unpaid; or each player pays their own share and is responsible only for their own spot.',
        `The booker must finish paying within ${minutesText(r.payment_window_minutes)} of booking, or the booking is cancelled and its pitches released.`,
        `When you pay, your payment is held on your card and taken ${minutesText(r.capture_delay_minutes)} later, or at the venue’s cutoff if that comes first. A payment made after the venue’s cutoff is taken straight away and can’t be refunded; the app asks you to accept that first.`,
        'Everyone who pays in the app saves a card, so that top-ups and anything you owe can be charged to it later.',
        `When the booker is responsible, their card is held for the full pitch price ${hoursOrDays(r.guarantee_hold_lead_hours)} before kickoff (at booking if the game is sooner). ${collection} after the match, anything still unpaid, service fee included, is taken from that hold and the rest released. If the hold can’t be placed, the game still goes ahead, and whatever it would have covered becomes the booker’s debt.`,
        `Whatever happens, the full pitch price is paid. If fewer players join than the booking is for, the players who joined split the full price, and the difference is charged to their saved cards ${collection} after the match. This doesn’t apply when the booker paid for everyone.`,
        'If you choose to pay cash at the venue, you pay the service fee by card when you join and your part of the pitch to the venue. If the venue hasn’t recorded your cash by collection, it is treated as unpaid.',
      ],
    },
    {
      heading: 'Cancelling',
      bullets: [
        `Each venue chooses when refunds stop: ${choices} (${usual} unless it chooses otherwise). The venue’s page and checkout show its time; here it is called the venue’s cutoff.`,
        `Within ${minutesText(r.free_cancel_minutes)} of paying, and before the venue’s cutoff, you can cancel and get everything back. If you pay after the venue’s cutoff, there is no free time.`,
        `After that, until the venue’s cutoff, ${fee} is kept and the rest goes back the way you paid: to your card, and any credit you used back to that credit, with its expiry date unchanged. Exactly at the cutoff still counts as before.`,
        `If you paid your part of the pitch in cash at the venue, the ${fee} is kept from the service fee you paid by card first, then from your cash, and the venue hands back the rest of your cash.`,
        // Spec 13 "Cash at the venue": cash not yet ticked by the venue.
        'If you chose cash and haven’t paid it at the venue yet, only the service fee you paid by card is at stake: it goes back to your card within your free time to cancel, and is kept after that.',
        `After the venue’s cutoff, nothing is given back, unless another player then joins and pays for your spot and nobody else has to pay more: you then get your share back less ${fee}, the way you paid. Where several players cancelled late, the first to cancel is refunded first, one for each new player.`,
        'After the venue’s cutoff, the venue may refund one player’s part of the pitch, for example after an injury, the way they paid. The service fee is not refunded.',
        `A booker who cancels the whole team (each player paying) pays ${fee} for each other player whose payment was already taken, shown before they confirm; the other players get their whole share back at once. After the venue’s cutoff nobody gets money back and there is no such charge.`,
        `A booker who paid for everyone can cancel only the whole booking. Until the venue’s cutoff, ${fee} per player is kept and the rest goes back to their card.`,
        'If the venue cancels, every player gets their whole share back at once: to their card, and any credit used back to that credit.',
        'Cancelling never turns your money into venue credit.',
        'A booking keeps the cancellation rules that applied when it was made.',
        'Nothing can be cancelled once the game has started. A player who cancels can’t rejoin the same booking.',
      ],
    },
    {
      heading: 'Venue credit',
      bullets: [
        'Credit can only be spent at the venue that issued it, and can’t be cashed out or moved to another venue.',
        `Credit expires ${monthsText(r.credit_expiry_months)} after it is issued.`,
        `Credit pays your share and its service fee, the same as paying by card. If it doesn’t cover it all, the rest is paid by card, with no second service fee. Credit can’t be used with cash.`,
        'Credit is held by the venue. Futty keeps the record of each player’s credit at each venue.',
      ],
    },
    {
      heading: 'Money you owe',
      bullets: [
        'You owe a venue when a share you were responsible for is left unpaid, for example cash you didn’t pay at the venue or a top-up your card refused. You owe Futty when a charge for cancelling the whole team can’t be taken.',
        'While you owe any venue or Futty, you can’t book, join a booking or choose cash anywhere on Futty, at any venue, until it is paid.',
        'You can always pay what you owe in the app by card, with no extra fee, or settle it with the venue in person, which the venue then records.',
      ],
    },
    {
      heading: 'Gipedo Pano',
      bullets: [
        `In Gipedo Pano the losing team pays for the pitch. Each team’s captain has their card held for the pitch price plus ${eurosText(r.gipedo_fee_cents)} for each player in the booking.`,
        'After the match, the losing team’s hold is taken in full and the winning team’s released. A draw or a disputed result splits it: half of each hold is taken and the rest released.',
        `Gipedo Pano can only be booked up to ${daysText(r.gipedo_max_days)} ahead. A team that pulls out up to the venue’s cutoff pays ${fee} per player from its hold; after it, it counts as the losing team.`,
      ],
    },
    // Spec 13 "La Rouleta quick tournaments" (Panos, 7 to 11 December):
    // pay_la_rouleta, pay_rouleta_no_switch and pay_rouleta_team_posts.
    {
      heading: 'La Rouleta',
      bullets: [
        'In a La Rouleta, 4 teams play on two pitches of the same format, side by side, over two hours. Each team plays the other three, then the top two play the final and the other two the third-place game. It can be public or private.',
        `Each team pays a quarter of the venue’s price for both pitches for the two hours: half a pitch for each of its 4 games. The team’s amount is split equally between its players, any cents left over on the captain’s share. Every player is Premium, so they ${premiumOwnSpot(r)}.`,
        'Only Premium players can book a La Rouleta or join one. Each team is a Futty team with a captain, and a player can be in only one team in a La Rouleta.',
        'A captain whose team is short can post its missing places. Only Premium players can join from that post, up to the format’s number of players; they play for that team in this La Rouleta only and pay the same share as a teammate. Players beyond that number come only from the team’s own members.',
        `A team counts once its captain has joined and saved a card. Sign-ups close ${hoursText(r.rouleta_signup_close_hours)} before kickoff. With 4 teams then, the La Rouleta is confirmed; with fewer, it is cancelled and everyone gets everything back, except ${fee} already kept from a player who cancelled their own spot earlier.`,
        `${minutesText(r.rouleta_warning_minutes)} before sign-ups close, if teams are still missing, everyone signed up is told. A captain who then cancels the team gets everything back for the whole team.`,
        `Joining saves your card; nothing is held yet. Your share (the team’s amount divided by the format’s number of players) is held on your card ${daysText(r.rouleta_hold_lead_days)} before kickoff, or straight away if that has passed. A card that refuses is tried again every ${hoursText(r.guarantee_retry_hours)}. If your card still can’t be held when sign-ups close, your spot is released, nothing is taken and your team still counts.`,
        `At confirmation, the team’s amount is split between the players it has then, any cents left over on the captain’s share; that much is taken from each hold and the rest released. If a team has fewer players than the format, each player’s part above their hold is charged ${collection} after the match, as in “Booking and paying”. The captain’s card is held for the team’s amount ${hoursOrDays(r.guarantee_hold_lead_hours)} before kickoff and covers any spot left unpaid.`,
        `You can cancel your own spot under the venue’s cancellation policy, as in “Cancelling”; your free time to cancel starts when you save your card. If ${fee} is due before your card is held, it is charged to your saved card; once your card is held, it is taken from the hold and the rest released. Until confirmation, only the captain can cancel the whole team.`,
        'After confirmation, the team can no longer be cancelled. A player can still cancel their own spot: the split stays as it was, and a spot nobody fills is covered by the captain’s hold after the match. A player who fills a spot after confirmation pays the share of the player they replace.',
        'A La Rouleta never switches format. Its results count for levels, rankings and stats.',
      ],
    },
    // Spec 13 "Moving bookings, refunds until kickoff and phone numbers"
    // (Panos, 13 December), sections 3 and 4.
    {
      heading: 'Moving and changing a booking',
      bullets: [
        'The venue may move a booking to another time or pitch of the same format, after agreeing it with the booker. Everyone in the booking is told. No money moves, and the booking keeps its cancellation rules, counted from the new kickoff.',
        'A player other than the booker who joined before the latest move can leave, until the new kickoff, with a full refund, service fee included, whatever the venue’s cutoff. The booker, and players who joined after the move, follow “Cancelling”.',
        'When two teams share a booking, each paying half, and the other team joined before the latest move, its captain can cancel that team after the move and every player in it gets their whole share back.',
        'Once, when the booker paid for the whole booking by card with no venue credit, the venue may also change its format. That counts as the booking’s one format switch (see “Switching format”).',
        'Bigger format: the booker pays the pitch price difference plus the service fee for each extra player, charged to the card they paid with. If that charge needs their approval or fails, they can pay it in the app within the time shown; if they don’t, nothing changes. The booking moves only once the difference is paid.',
        'Smaller format: the pitch price difference goes back to the booker’s card and the service fee stays as paid. It is possible only when the players who have joined fit the smaller format.',
        'If the booking is cancelled later, “Cancelling” applies to everything paid, the difference included, which has no free time of its own.',
      ],
    },
    // Spec 13 "6 v 6 on a 5-a-side pitch" (switching after booking) and
    // "7 v 7 → 5 v 5" (Panos, 7 and 8 December). The deadline is app_rules'
    // refund_cutoff_hours, not the venue's cutoff.
    {
      heading: 'Switching format',
      bullets: [
        `A booking can switch format once, either way, until ${hoursText(r.refund_cutoff_hours)} before kickoff (exactly then included), whatever the venue’s cutoff. Everyone in the booking is told. La Rouleta and Gipedo Pano bookings never switch, and a format change by the venue counts as the booking’s switch.`,
        '5 v 5 and 6 v 6: where the venue allows 6 v 6 on its 5-a-side pitches, the booker can switch between them. 6 v 6 splits the same pitch price between 12 players instead of 10.',
        '5 v 5 to 6 v 6: each player’s part of the pitch gets smaller, and the difference goes back the way they paid: to their card, to the credit they used, or in cash from the venue if their cash was recorded. A payment not yet taken gets it when it is taken; a player who hasn’t paid their cash yet just owes less.',
        `6 v 6 to 5 v 5: allowed only while 10 or fewer players have joined. Each player’s part gets bigger, and the difference is charged ${collection} after the match, as in “Booking and paying”.`,
        'When the booker paid for everyone, switching between 5 v 5 and 6 v 6 moves no money.',
        '7 v 7 to 5 v 5: only for a 7 v 7 played on two pitches combined. The game keeps one of them and the other is freed. The booker switches; when two teams share the booking, once both have joined, the captain whose team has more than 5 players switches when the other has 5 or fewer (either captain, when both have 5).',
        `The booking then costs the venue’s 5-a-side price (half of it for each team, when two teams share it), split between the players still in it. A player whose part goes down gets the difference back the way they paid; a part that goes up is charged ${collection} after the match. The service fee doesn’t change.`,
        'Players above 10 (above 5 in a team, when two teams share it) are each marked “Bench” or “Remove” by the booker or their captain. A benched player stays in the booking and pays an equal share. A removed player leaves and gets a full refund, service fee included, the way they paid.',
        'When the booker, or a team’s captain, paid for everyone, removed players’ spots just go, with no money for them, and the pitch price difference goes back to the card of whoever paid.',
      ],
    },
    {
      heading: 'Checking in',
      bullets: [
        'At the venue, your captain or the venue’s staff mark you as arrived.',
        'Only players who checked in count in the match’s stats, can vote for man of the match and can rate or be rated.',
        'The venue can undo only its own tick, and not once you’ve voted or rated in that match.',
      ],
    },
    {
      heading: 'No-shows',
      bullets: [
        'If you held a spot in a booking and didn’t check in by the time the result is final, the venue records a no-show for you. Only that venue sees its no-show record.',
        `A no-show doesn’t change what you pay: your share is handled as in “Booking and paying” and “Cancelling”, and after the venue’s cutoff nothing is given back. Futty adds no charge for a no-show.`,
      ],
    },
    {
      heading: 'Players offered by a venue',
      bullets: [
        'When a booking is short, the venue may offer a player who isn’t on Futty. Only the booker can accept or decline, until kickoff; an offer not answered by kickoff lapses. The venue can withdraw the player, and the booker can remove them, until kickoff.',
        `A player the venue offers plays free: they have no share and the venue never charges them. For what the team pays, their spot counts as empty, so the players who joined still split the full pitch price and the difference is charged ${collection} after the match, as in “Booking and paying”.`,
        'While accepted, they take a spot, so fewer app players can join.',
      ],
    },
    {
      heading: 'Ratings and levels',
      bullets: [
        'After a confirmed match, players who checked in can rate the other players who checked in, from 1 to 10, and vote for man of the match. Individual ratings and votes are never shown to anyone else.',
        'Your level is worked out by Futty from results and ratings in competitive matches.',
        'Rate and vote honestly. Don’t trade or arrange ratings or votes.',
      ],
    },
    // match-record.md 1n item 5 and 1o item 10 (Panos, 11 December):
    // match_awards_premium. The names are the app's (lib/i18n/en.json).
    {
      heading: 'Awards',
      bullets: [
        'Each tournament and season has a Player and a Team of the tournament or season, worked out by Futty from confirmed matches.',
        'A tournament also has the Golden Boot, for the player who scored the most goals in it, shown once it has finished. Own goals and forfeits give no player a goal. If players are level, it goes to the one who played fewer matches in the tournament, then to the one with more assists; if they are still level, they share it.',
        'Only Premium players can win an award (see “Premium”). A player without Premium still appears in the results and lists, marked “No Premium”, but can’t win: the award goes to the best player with Premium.',
      ],
    },
    // Spec 13 "In-app orders from the venue's menu" (Panos, 7 and 9
    // December): pay_menu_orders. Post-match offers stay for the counter codes.
    {
      heading: 'Food and drink orders',
      bullets: [
        'On the day of a booking at a venue, players with a spot in it can order from that venue’s menu in the app: for before kickoff, until kickoff, or for after the match, until 2 hours after the match ends and never past midnight (Cyprus time).',
        'You pay by card in the app, at the venue’s own prices, plus one service fee that covers Stripe’s cost of taking the payment. Futty keeps nothing from it.',
        `An order follows its booking’s cancellation rules: within ${free} of paying, and before the venue’s cutoff, you can cancel it and get everything back; after that, until the venue’s cutoff, ${fee} is kept and the rest goes back to your card; after the venue’s cutoff, nothing is given back.`,
        'If the game is cancelled, or your spot in it is, your orders are refunded in full. If an order never reaches you, the venue can refund it in full, service fee included, to your card.',
        'Alcohol may show on the menu but can’t be ordered in the app.',
        'The venue sells the food and drink, receives your order and decides how it reaches the pitch. The menu, its prices and what’s served are the venue’s.',
      ],
    },
    {
      heading: 'Post-match offers',
      bullets: [
        'After a match, players in it may see food and drink offers from the venue. Opening an offer gives you a code to show at the venue’s counter.',
        'You pay the venue at the counter, not through Futty. A code can be used once, at that venue, until the end of the match day (Cyprus time).',
        'Offers, prices and what’s served are the venue’s. Futty isn’t a party to the sale.',
      ],
    },
    {
      heading: 'Premium',
      paragraphs: [
        `Personal Premium costs ${r.premium_price_label} a month, as an auto-renewing subscription through the App Store, under Apple’s terms as well as these. Premium players can book up to ${daysText(r.window_premium_days)} ahead instead of ${daysText(r.window_standard_days)}, and ${premiumOwnSpot(r)}. Cancel it in your Apple account’s subscription settings; Premium lasts until the end of the period you paid for.`,
        // Premium to play (Panos, 7 December); Team Premium is dropped.
        'Every player in a league or tournament squad needs Premium, except in EFEK tournaments. If your Premium ends, you have 7 days to renew it before you can no longer play league and tournament games.',
        // Panos, 11 December: La Rouleta, and the awards (match_awards_premium).
        'Only Premium players can book or join a La Rouleta.',
        'Only Premium players can be nominated for or win the awards in “Awards”, EFEK tournaments included. Premium is checked when the tournament or season finishes, or as of now while it is still running; either way, Premium that ended less than 7 days before still counts.',
      ],
    },
    {
      heading: 'Conduct',
      bullets: [
        'Treat other players, captains, and venue staff with respect.',
        'Don’t post false availability, impersonate another person or team, or abuse the reporting and blocking tools.',
        'We can suspend or remove an account for behaviour that harms other users or the app.',
      ],
    },
    {
      heading: 'Content you post',
      paragraphs: [
        'You’re responsible for squad posts, chat messages and profile content you submit. Don’t post anything illegal, abusive, or that infringes someone else’s rights.',
      ],
    },
    // S7b: players' posts and child safety (lib/posts/guidelines.ts).
    TERMS_POSTS,
    TERMS_CHILD_SAFETY,
    {
      heading: 'Disclaimer',
      paragraphs: [
        'Futty connects players, teams and venues. The venue provides the pitch and Futty isn’t a party to the game itself. We’re not liable for injuries, disputes or losses arising from a match arranged through the app.',
      ],
    },
    {
      heading: 'Changes',
      paragraphs: ['If these terms change materially, we’ll update the date above. The amounts and time limits here are always the ones the app uses.'],
    },
  ];
}
