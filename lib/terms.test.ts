// P7: the Terms of Use from spec 13. The legal check asks for the debt block
// across all venues and the credit rules; every amount follows app_rules.
import { CHANGED_RULES, SPEC_RULES } from '@/lib/rules.fixtures';
import { termsSections } from '@/lib/terms';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const text = (rules = SPEC_RULES) =>
  termsSections(rules)
    .flatMap((s) => [s.heading, ...(s.paragraphs ?? []), ...(s.bullets ?? [])])
    .join('\n');

const section = (heading: string, rules = SPEC_RULES) => {
  const found = termsSections(rules).find((s) => s.heading === heading);
  if (!found) throw new Error(`no section ${heading}`);
  return [...(found.paragraphs ?? []), ...(found.bullets ?? [])];
};

describe('Terms of Use', () => {
  it('spells out the debt block across every venue', () => {
    expect(section('Money you owe')).toContain(
      'While you owe any venue or Futty, you can’t book, join a booking or choose cash anywhere on Futty, at any venue, until it is paid.',
    );
  });

  it('spells out the credit rules, at spec 13’s numbers', () => {
    expect(section('Venue credit')).toEqual([
      'Credit can only be spent at the venue that issued it, and can’t be cashed out or moved to another venue.',
      'Credit expires 12 months after it is issued.',
      'Credit pays your share and its service fee, the same as paying by card. If it doesn’t cover it all, the rest is paid by card, with no second service fee. Credit can’t be used with cash.',
      'Credit is held by the venue. Futty keeps the record of each player’s credit at each venue.',
    ]);
  });

  it('gives spec 13’s fees and cancellation windows', () => {
    const terms = text();
    // F1 (decided 4 December): the two fees are equal, so one sentence.
    expect(terms).toContain('Futty adds a €0.45 service fee for each player, however you pay.');
    expect(terms).not.toContain('when each player pays their own share');
    expect(terms).toContain('Premium players pay no service fee on their own spot.');
    // P1a (decided 7 December): the venue's cutoff, €0.50, no credit.
    expect(terms).toContain(
      'Each venue chooses when refunds stop: at kickoff, or 6, 12 or 24 hours before kickoff (12 hours unless it chooses otherwise).',
    );
    expect(terms).toContain('Within 1 hour of paying, and before the venue’s cutoff, you can cancel and get everything back.');
    expect(terms).toContain(
      'After that, until the venue’s cutoff, €0.50 is kept and the rest goes back the way you paid: to your card, and any credit you used back to that credit, with its expiry date unchanged. Exactly at the cutoff still counts as before.',
    );
    expect(terms).toContain('the €0.50 is kept from the service fee you paid by card first, then from your cash, and the venue hands back the rest of your cash.');
    // P1d (decided 8 December): a filled late-cancelled spot, a goodwill refund.
    expect(terms).toContain('After the venue’s cutoff, nothing is given back, unless another player then joins and pays for your spot and nobody else has to pay more: you then get your share back less €0.50, the way you paid. Where several players cancelled late, the first to cancel is refunded first, one for each new player.');
    expect(terms).toContain('After the venue’s cutoff, the venue may refund one player’s part of the pitch, for example after an injury, the way they paid. The service fee is not refunded.');
    expect(terms).not.toContain('even if your spot is filled');
    expect(terms).toContain('If the venue cancels, every player gets their whole share back at once: to their card, and any credit used back to that credit.');
    expect(terms).toContain('Cancelling never turns your money into venue credit.');
    expect(terms).toContain('A booking keeps the cancellation rules that applied when it was made.');
    expect(terms).not.toContain('48 hours');
    expect(terms).not.toContain('becomes credit');
    expect(terms).toContain('The booker must finish paying within 15 minutes of booking');
    expect(terms).toContain('their card is held for the full pitch price 3 days before kickoff');
    expect(terms).toContain('plus €0.45 for each player in the booking');
    expect(terms).toContain('Gipedo Pano can only be booked up to 5 days ahead.');
    expect(terms).toContain(
      'Personal Premium costs €4.99 a month, as an auto-renewing subscription through the App Store, under Apple’s terms as well as these. Premium players can book up to 14 days ahead instead of 7 days',
    );
  });

  it('follows the rules with no code change', () => {
    const terms = text(CHANGED_RULES);
    // Fees that differ keep the two-part sentence.
    expect(terms).toContain(
      'Futty adds a service fee for each player: €0.90 when each player pays their own share, €0.60 when the booker pays for everyone in one payment. It is the same whatever the payment method.',
    );
    expect(terms).not.toContain('however you pay');
    expect(terms).toContain('Premium players pay a €0.10 service fee on their own spot.');
    expect(terms).not.toContain('€0.45');
    expect(terms).not.toContain('€4.99');
  });

  it('has none of the old terms’ rules', () => {
    expect(text()).not.toMatch(/3 hours before kickoff|automatically cancelled/);
  });

  it('covers check-in, no-shows, venue players, ratings and post-match offers', () => {
    expect(section('Checking in')).toContain(
      'Only players who checked in count in the match’s stats, can vote for man of the match and can rate or be rated.',
    );
    expect(section('No-shows')).toEqual([
      'If you held a spot in a booking and didn’t check in by the time the result is final, the venue records a no-show for you. Only that venue sees its no-show record.',
      'A no-show doesn’t change what you pay: your share is handled as in “Booking and paying” and “Cancelling”, and after the venue’s cutoff nothing is given back. Futty adds no charge for a no-show.',
    ]);
    expect(section('Players offered by a venue')).toContain(
      'A player the venue offers plays free: they have no share and the venue never charges them. For what the team pays, their spot counts as empty, so the players who joined still split the full pitch price and the difference is charged 2 hours after the match, as in “Booking and paying”.',
    );
    expect(section('Ratings and levels')[0]).toContain('Individual ratings and votes are never shown to anyone else.');
    expect(section('Post-match offers')).toContain(
      'You pay the venue at the counter, not through Futty. A code can be used once, at that venue, until the end of the match day (Cyprus time).',
    );
  });

  it('words the new sections from the rules', () => {
    expect(section('Cancelling', CHANGED_RULES)[0]).toContain('4 or 8 hours before kickoff (8 hours unless it chooses otherwise)');
    expect(section('Cancelling', CHANGED_RULES)[2]).toContain('€1.50 is kept');
    expect(section('Players offered by a venue', CHANGED_RULES)[1]).toContain('charged 3 hours after the match');
  });

  it('leaves the debt and credit sections where they were', () => {
    const headings = termsSections(SPEC_RULES).map((s) => s.heading);
    expect(headings.slice(0, 7)).toEqual([
      'Your account',
      'Prices and the service fee',
      'Booking and paying',
      'Cancelling',
      'Venue credit',
      'Money you owe',
      'Gipedo Pano',
    ]);
    expect(section('Money you owe')).toHaveLength(3);
  });

  it('says Premium is needed for leagues and tournaments, not Team Premium (Panos, 7 December)', () => {
    expect(text()).not.toContain('Team Premium');
    expect(section('Premium')).toContain(
      'Every player in a league or tournament squad needs Premium, except in EFEK tournaments. If your Premium ends, you have 7 days to renew it before you can no longer play league and tournament games.'
    );
  });
});

// Terms and Privacy policy brought up to date (Panos, 11 December): La
// Rouleta (spec 13 and pay_la_rouleta, pay_rouleta_no_switch,
// pay_rouleta_team_posts), food and drink orders (pay_menu_orders) and the
// awards (match-record.md 1n item 5, 1o item 10; match_awards_premium).
describe('La Rouleta', () => {
  it('spells out spec 13’s rules at its numbers', () => {
    expect(section('La Rouleta')).toEqual([
      'In a La Rouleta, 4 teams play on two pitches of the same format, side by side, over two hours. Each team plays the other three, then the top two play the final and the other two the third-place game. It can be public or private.',
      'Each team pays a quarter of the venue’s price for both pitches for the two hours: half a pitch for each of its 4 games. The team’s amount is split equally between its players, any cents left over on the captain’s share. Every player is Premium, so they pay no service fee on their own spot.',
      'Only Premium players can book a La Rouleta or join one. Each team is a Futty team with a captain, and a player can be in only one team in a La Rouleta.',
      'A captain whose team is short can post its missing places. Only Premium players can join from that post, up to the format’s number of players; they play for that team in this La Rouleta only and pay the same share as a teammate. Players beyond that number come only from the team’s own members.',
      'A team counts once its captain has joined and saved a card. Sign-ups close 24 hours before kickoff. With 4 teams then, the La Rouleta is confirmed; with fewer, it is cancelled and everyone gets everything back, except €0.50 already kept from a player who cancelled their own spot earlier.',
      '30 minutes before sign-ups close, if teams are still missing, everyone signed up is told. A captain who then cancels the team gets everything back for the whole team.',
      'Joining saves your card; nothing is held yet. Your share (the team’s amount divided by the format’s number of players) is held on your card 7 days before kickoff, or straight away if that has passed. A card that refuses is tried again every 6 hours. If your card still can’t be held when sign-ups close, your spot is released, nothing is taken and your team still counts.',
      'At confirmation, the team’s amount is split between the players it has then, any cents left over on the captain’s share; that much is taken from each hold and the rest released. If a team has fewer players than the format, each player’s part above their hold is charged 2 hours after the match, as in “Booking and paying”. The captain’s card is held for the team’s amount 3 days before kickoff and covers any spot left unpaid.',
      'You can cancel your own spot under the venue’s cancellation policy, as in “Cancelling”; your free time to cancel starts when you save your card. If €0.50 is due before your card is held, it is charged to your saved card; once your card is held, it is taken from the hold and the rest released. Until confirmation, only the captain can cancel the whole team.',
      'After confirmation, the team can no longer be cancelled. A player can still cancel their own spot: the split stays as it was, and a spot nobody fills is covered by the captain’s hold after the match. A player who fills a spot after confirmation pays the share of the player they replace.',
      'A La Rouleta never switches format. Its results count for levels, rankings and stats.',
    ]);
  });

  it('follows the rules with no code change', () => {
    const rules = CHANGED_RULES;
    const bullets = section('La Rouleta', rules);
    expect(bullets[1]).toContain('so they pay a €0.10 service fee on their own spot.');
    expect(bullets[4]).toContain('Sign-ups close 48 hours before kickoff.');
    expect(bullets[4]).toContain('except €1.50 already kept');
    expect(bullets[5]).toMatch(/^1 hour before sign-ups close/);
    expect(bullets[6]).toContain('held on your card 3 days before kickoff');
    expect(bullets[6]).toContain('tried again every 4 hours');
    expect(bullets[7]).toContain('charged 3 hours after the match');
    expect(bullets[8]).toContain('If €1.50 is due before your card is held');
  });

  it('comes after Gipedo Pano', () => {
    const headings = termsSections(SPEC_RULES).map((s) => s.heading);
    expect(headings.indexOf('La Rouleta')).toBe(headings.indexOf('Gipedo Pano') + 1);
  });
});

describe('Food and drink orders', () => {
  it('spells out spec 13’s rules, and keeps Post-match offers for the counter codes', () => {
    expect(section('Food and drink orders')).toEqual([
      'On the day of a booking at a venue, players with a spot in it can order from that venue’s menu in the app: for before kickoff, until kickoff, or for after the match, until 2 hours after the match ends and never past midnight (Cyprus time).',
      'You pay by card in the app, at the venue’s own prices, plus one service fee that covers Stripe’s cost of taking the payment. Futty keeps nothing from it.',
      'An order follows its booking’s cancellation rules: within 1 hour of paying, and before the venue’s cutoff, you can cancel it and get everything back; after that, until the venue’s cutoff, €0.50 is kept and the rest goes back to your card; after the venue’s cutoff, nothing is given back.',
      'If the game is cancelled, or your spot in it is, your orders are refunded in full. If an order never reaches you, the venue can refund it in full, service fee included, to your card.',
      'Alcohol may show on the menu but can’t be ordered in the app.',
      'The venue sells the food and drink, receives your order and decides how it reaches the pitch. The menu, its prices and what’s served are the venue’s.',
    ]);
    const headings = termsSections(SPEC_RULES).map((s) => s.heading);
    expect(headings.indexOf('Post-match offers')).toBe(headings.indexOf('Food and drink orders') + 1);
    expect(section('Post-match offers')[0]).toContain('a code to show at the venue’s counter');
  });

  it('follows the rules with no code change', () => {
    expect(section('Food and drink orders', CHANGED_RULES)[2]).toContain(
      'within 30 minutes of paying, and before the venue’s cutoff, you can cancel it and get everything back; after that, until the venue’s cutoff, €1.50 is kept',
    );
  });
});

describe('Premium and awards', () => {
  it('Premium names La Rouleta and the Premium-only awards, with the finish check and the grace', () => {
    expect(section('Premium')).toEqual(
      expect.arrayContaining([
        'Only Premium players can book or join a La Rouleta.',
        'Only Premium players can be nominated for or win the awards in “Awards”, EFEK tournaments included. Premium is checked when the tournament or season finishes, or as of now while it is still running; either way, Premium that ended less than 7 days before still counts.',
      ]),
    );
  });

  it('Awards: the Golden Boot and its ties, Player and Team of the tournament and season, listed but not winning without Premium', () => {
    expect(section('Awards')).toEqual([
      'Each tournament and season has a Player and a Team of the tournament or season, worked out by Futty from confirmed matches.',
      'A tournament also has the Golden Boot, for the player who scored the most goals in it, shown once it has finished. Own goals and forfeits give no player a goal. If players are level, it goes to the one who played fewer matches in the tournament, then to the one with more assists; if they are still level, they share it.',
      'Only Premium players can win an award (see “Premium”). A player without Premium still appears in the results and lists, marked “No Premium”, but can’t win: the award goes to the best player with Premium.',
    ]);
    const headings = termsSections(SPEC_RULES).map((s) => s.heading);
    expect(headings.indexOf('Awards')).toBe(headings.indexOf('Ratings and levels') + 1);
  });
});

// Terms update (15 December): spec 05 A2's minimum age, and spec 13's
// "Moving bookings, refunds until kickoff and phone numbers" (13 December,
// sections 3 and 4), the player's own switch ("6 v 6 on a 5-a-side pitch",
// "7 v 7 → 5 v 5") and cash not yet paid at the venue ("Cash at the venue").
describe('Terms update, 15 December', () => {
  it('sets the minimum age at 14 (spec 05 A2)', () => {
    expect(section('Your account')[0]).toBe('You must be at least 14 years old to use Futty.');
    expect(text()).not.toContain('16 years old');
  });

  it('says only the card service fee is at stake when cash isn’t paid yet', () => {
    expect(section('Cancelling')).toContain(
      'If you chose cash and haven’t paid it at the venue yet, only the service fee you paid by card is at stake: it goes back to your card within your free time to cancel, and is kept after that.',
    );
  });

  it('spells out moving and changing a booking', () => {
    expect(section('Moving and changing a booking')).toEqual([
      'The venue may move a booking to another time or pitch of the same format, after agreeing it with the booker. Everyone in the booking is told. No money moves, and the booking keeps its cancellation rules, counted from the new kickoff.',
      'A player other than the booker who joined before the latest move can leave, until the new kickoff, with a full refund, service fee included, whatever the venue’s cutoff. The booker, and players who joined after the move, follow “Cancelling”.',
      'When two teams share a booking, each paying half, and the other team joined before the latest move, its captain can cancel that team after the move and every player in it gets their whole share back.',
      'Once, when the booker paid for the whole booking by card with no venue credit, the venue may also change its format. That counts as the booking’s one format switch (see “Switching format”).',
      'Bigger format: the booker pays the pitch price difference plus the service fee for each extra player, charged to the card they paid with. If that charge needs their approval or fails, they can pay it in the app within the time shown; if they don’t, nothing changes. The booking moves only once the difference is paid.',
      'Smaller format: the pitch price difference goes back to the booker’s card and the service fee stays as paid. It is possible only when the players who have joined fit the smaller format.',
      'If the booking is cancelled later, “Cancelling” applies to everything paid, the difference included, which has no free time of its own.',
    ]);
  });

  it('spells out the player’s own switch, at spec 13’s numbers', () => {
    expect(section('Switching format')).toEqual([
      'A booking can switch format once, either way, until 6 hours before kickoff (exactly then included), whatever the venue’s cutoff. Everyone in the booking is told. La Rouleta and Gipedo Pano bookings never switch, and a format change by the venue counts as the booking’s switch.',
      '5 v 5 and 6 v 6: where the venue allows 6 v 6 on its 5-a-side pitches, the booker can switch between them. 6 v 6 splits the same pitch price between 12 players instead of 10.',
      '5 v 5 to 6 v 6: each player’s part of the pitch gets smaller, and the difference goes back the way they paid: to their card, to the credit they used, or in cash from the venue if their cash was recorded. A payment not yet taken gets it when it is taken; a player who hasn’t paid their cash yet just owes less.',
      '6 v 6 to 5 v 5: allowed only while 10 or fewer players have joined. Each player’s part gets bigger, and the difference is charged 2 hours after the match, as in “Booking and paying”.',
      'When the booker paid for everyone, switching between 5 v 5 and 6 v 6 moves no money.',
      '7 v 7 to 5 v 5: only for a 7 v 7 played on two pitches combined. The game keeps one of them and the other is freed. The booker switches; when two teams share the booking, once both have joined, the captain whose team has more than 5 players switches when the other has 5 or fewer (either captain, when both have 5).',
      'The booking then costs the venue’s 5-a-side price (half of it for each team, when two teams share it), split between the players still in it. A player whose part goes down gets the difference back the way they paid; a part that goes up is charged 2 hours after the match. The service fee doesn’t change.',
      'Players above 10 (above 5 in a team, when two teams share it) are each marked “Bench” or “Remove” by the booker or their captain. A benched player stays in the booking and pays an equal share. A removed player leaves and gets a full refund, service fee included, the way they paid.',
      'When the booker, or a team’s captain, paid for everyone, removed players’ spots just go, with no money for them, and the pitch price difference goes back to the card of whoever paid.',
    ]);
  });

  it('puts the two sections after La Rouleta, and follows the rules with no code change', () => {
    const headings = termsSections(SPEC_RULES).map((s) => s.heading);
    expect(headings.slice(6, 10)).toEqual(['Gipedo Pano', 'La Rouleta', 'Moving and changing a booking', 'Switching format']);
    const switching = section('Switching format', CHANGED_RULES);
    expect(switching[0]).toContain('until 4 hours before kickoff');
    expect(switching[3]).toContain('charged 3 hours after the match');
    expect(switching[6]).toContain('charged 3 hours after the match');
  });
});
