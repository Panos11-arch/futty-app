# 13 Futty – Payments & Bookings Spec

7 November 2026 · Panos and Anghelo · Final decisions. Copy of the Google Doc "13 Futty – Payments & Bookings Spec"; if the two disagree, the Google Doc wins and this file is updated in the same PR as the code.

## What this is

These are the money and booking rules Panos and Anghelo agreed on 7 November 2026. They replace decisions A–F in 01 Futty – Decisions to Make. Code is built only from this document, and every rule here gets a test.
- **Agreed** = decided in chat on 7 Nov.
- **Confirmed** = first proposed to close gaps, then ticked by the founders on 7 Nov. Every rule in this document is now agreed.
- Every amount uses a **€60 5-a-side (5 v 5, 10 players)** paid with a **standard European card**: Stripe takes 1.5% + €0.25 on each payment it takes.

## Prices and fees

The venue gets its full pitch price, less **€0.05 for each player booked in the app** (not cash players), only for games that go ahead (decided by Panos, 4 December); Futty adds a service fee per player and pays Stripe out of it. **Agreed.**
- **Each player's part of the pitch** = pitch price ÷ the number of players the booking is for (10 for 5 v 5, 12 for 6 v 6, 14 / 18 / 22 for 7s / 9s / 11s). Leftover cents from dividing go on the booker's share.
- **Service fee:** **€0.45 per player however you pay** (decided by Panos, 4 December): each player paying their own share, the booker paying for everyone, a half pitch, Losers pay and cash. It replaced €0.80 (each pays) and €0.55 (the booker pays for everyone).
- **The venue's fee (decided by Panos, 4 December):** the venue pays Futty **€0.05 for each player booked in the app**, taken from that booking's payout, only when the game goes ahead (see "Answered on 4 December (Panos): fees").
- **Premium players** pay no service fee.
- **Paying with venue credit:** ~~no service fee. If the credit doesn't cover the whole share, the rest is paid by card **plus the normal €0.80**.~~ **Replaced 2 December:** credit pays the share and its service fee, like a card (see "Credit pays the service fee; adding credit").
- **It's a service fee, not a card fee.** It's charged the same whatever the payment method; card surcharges on consumer cards are banned in the EU.
- **Pitch prices (decided 19 November, Panos):** a venue has **one price per format, the same on every day and at every hour**. There are no peak, off-peak or weekend prices.
  - **A game costs that hourly price for its length,** half hour by half hour: a 90-minute game is one and a half times the price.
  - **Example, one price:** a 5-a-side at €50 an hour costs €50 at any hour, any day: €50 ÷ 10 = €5.00 + €0.45 = **€5.45 each**.

| Booking                                        | Each player pays | Stripe takes                | Venue pays Futty                | Futty keeps per player     |
|------------------------------------------------|------------------|-----------------------------|---------------------------------|----------------------------|
| 5 v 5, each pays own share                     | €6.45            | €0.35                       | €0.05                           | €0.15                      |
| 6 v 6 on a 5-a-side pitch, each pays own share | €5.45            | €0.33                       | €0.05                           | €0.17                      |
| 5 v 5, booker pays all (€64.50 in one payment) | €6.45            | €1.22 for the whole payment | €0.05 per player (€0.50)        | €0.38                      |
| 6 v 6, booker pays all (€65.40 in one payment) | €5.45            | €1.23 for the whole payment | €0.05 per player (€0.60)        | €0.40                      |
| Premium player, own share                      | €6.00            | €0.34                       | €0.05                           | −€0.29 (Futty pays Stripe) |

Futty keeps the service fee less Stripe's cost, plus the venue's €0.05 for each player; a booking paid in one payment shares Stripe's cost and the fees across its players, rounded to the cent. Stripe takes 1.5% + €0.25 of the card payment (`cardChargeCents` in `supabase/functions/_shared/money.ts`), rounded to the cent. Futty's figures are before Stripe Connect payout costs. UK and non-European cards cost about €0.07–€0.12 more per payment.

**Premium (agreed):** €4.99 a month (decided by Panos on 22 November; €3.99 from 7 November until then). Premium players book **14 days ahead**; standard accounts book **7**. The app shows the store's own price once it has loaded, and `app_rules.premium_price_label` only while it loads; the App Store and Google Play products must be €4.99 too.

**Plans (decided by Panos, 22 November; P1):**
- **Basic:** free, not a subscription.
- **Premium:** €4.99 a month (`premium_monthly_v2`). Everything Premium has today: the 14-day booking window, no service fee on the player's own spot, Team of the Week eligibility, Premium stats and the rest. **Premium does not remove ads.**
- **Premium Plus:** €7.99 a month (`premium_plus_monthly`, `app_rules.premium_plus_price_label`). Everything in Premium, **no ads anywhere** and **unlimited lives in Futty Games**. It goes on sale only once ads exist (G4); until the store returns the product, the Premium screen shows Basic and Premium only. Futty Games isn't built yet, so its unlimited lives are only written here for now.
- **Stores:** both are in one App Store subscription group ("Futty Premium Monthly"), Premium Plus ranked above Premium, so an upgrade starts at once and a downgrade at the next renewal. The app shows the store's live prices, never hard-coded ones. Premium is Apple-only today (no Google Play billing).
- **Server:** `profiles.premium_tier` is `basic`, `premium` or `premium_plus`, set only by verified purchases (`verify-purchase`) and Apple's server notifications (renewal, upgrade, downgrade, expiry, refund, revocation), through `apply_premium_subscription` (service role). The tier is the best active personal subscription on file. `is_premium` stays true for both paid tiers, so every Premium rule keeps working. `ads_allowed(profile)` is false only on Premium Plus; G4 uses it. Never trusted from the app.
- **The Card button (S2)** uses the Premium colours for both paid tiers.

**Premium to play in leagues and tournaments (decided by Panos, 7 December):**
- **Who:** every squad player needs Premium (`profiles.is_premium`; Premium and Premium Plus both count) to enter a city league (every `team_members` row: captain, players and subs) or a tournament (every `tournament_squads` row, starters and subs). The server refuses a squad with anyone else (`squad_not_premium`) in `register_team_for_league` and `tournament_set_squad` (so registering, Edit squad and the admin's squad change). A player without Premium can't join a team that plays in a Premium competition (`premium_required_to_join_team`); the invite can still be sent.
- **EFEK is free:** `tournaments.efek` never needs Premium. A Premium competition is a league (or its pool) that isn't finished, or a tournament that isn't finished, cancelled or EFEK.
- **Team Premium is dropped:** no team plan is sold or checked. The `premium_9aside`/`premium_11aside` columns and `verify-team-purchase` stay for a later clean-up.
- **9-a-side and 11-a-side leagues** stay "coming soon" until a founder opens them in `app_rules` (`league_9aside_open`, `league_11aside_open`; closed at deploy); the server refuses a closed format (`league_format_closed`). They then need the same player Premium as 5 and 7-a-side.
- **Basic's card:** "Book pitches and join squads" and "Play in EFEK". **Premium's** first perk: "Play in leagues and tournaments".
- **When Premium ends:** `profiles.premium_ended_at` is set when `is_premium` goes from true to false, and cleared when it comes back. The player keeps playing competition games for **7 days** (`premium_eligible`); after that he is left off his team's scheduled competition matches (he stays in the team and the squad, nothing is refunded and no money moves), and is back at the next sync when he renews. A player who never had Premium has no grace: `premium_ended_at` stays null (no back-fill; no teams were in a league at deploy).
- **One notification per lapse:** when Premium ends and he plays in at least one Premium competition, one "Premium ended" notification, body "Renew within 7 days to keep playing in {competitions}": the competition names in name order, separated by ", " (no "and", so the server needs no language-specific joining). Always sent. The body is English until the server writes notifications in the player's language.
- **Android:** players can't buy Premium there yet, so they can't enter leagues or tournaments (EFEK excepted) until N5 ships Google Play billing. Nothing else is built for Android; Go Premium opens the plans, which say so.
- **At kickoff** (`competition_premium_tick`, every 15 minutes): see match-record.md "Premium to play".

**Confirmed:** when a Premium booker pays for everyone, only the booker's own spot is fee-free; the other players' spots still carry €0.45. For example, 5 v 5 = €60 + 9 × €0.45 = €64.05.

## Booking modes (Booking v2, decided by Panos on 20 November)

**New bookings use Booking v2. Bookings made before it keep their mode and logic** (see "Bookings made before Booking v2" below).

### Choosing a pitch
- After choosing a time, the free pitches for that time and format are listed by their venue names ("Pitch 1", "Pitch 2"), each with surface, indoor or outdoor and the server's price. The first free one is preselected; tapping another selects it. Taken pitches aren't shown.
- **A format bigger than a single pitch is offered only through the venue's own combinations** (`pitch_combinations`), listed as "Pitch 1 + 2". No combination data means that format isn't offered at that venue. A combination is never worked out from pitch sizes.
- `book_slot` takes the chosen pitch or combination. The server checks it belongs to the venue, fits the format, is open and free; the `booking_pitches` exclusion constraint stays the final guard. If it was just taken: **"Pitch 2 is no longer free. Pick another."**
- A start time shows as taken only when no pitch or combination for that format at that venue is free.
- **A player can hold only one booking per venue, day and start time** (any status but cancelled; walk-ins excepted). Server rule, unchanged (decided by Panos, 30 November). Pay says so in one line with the slot's time, which opens My bookings: "You already have an 18:00 booking here. See My bookings." If a held booking's 15 minutes pass before Pay: "Your hold ran out. Choose again.", and the choices unlock.
- The booking, its confirmation, My bookings, the venue dashboard and notifications show the pitch name ("Pitch 2").

### Two kinds of booking
- **Whole pitch:** the booker's game; both teams are the booker's players.
- **Half pitch:** the booker's team is **side A** and pays half the pitch; an opposing team, **side B**, pays the other half.
- **Odd cents (decided by Panos, 23 November):** when money is split 50/50 (a half pitch, or a Losers pay draw or dispute) and there's an odd cent, **each side pays its half rounded down and Futty absorbs the cent**: the venue still gets the full pitch price, and the cent comes off Futty's fee. A €45.55 pitch: each side €22.77, the venue €45.55, Futty €0.01 less. This holds for every Booking v2 booking, including automatic matches, where neither team made the booking first.
- The booker is side A's captain (the captain and the booker are the same person). Side B's captain is the first captain to accept (see Invites).
- The booker's team (side A) is the team he captains that he picks when inviting the opposition; it can't change after the opposition accepts.

### How each side pays
Chosen by the booker for side A (or the whole pitch), and by side B's captain for side B when he accepts.

| Way to pay | Who pays | Fee per player | Who covers an unpaid spot |
| :-- | :-- | :-- | :-- |
| **Pay for everyone** | The captain, one payment for the booking (whole) or for his side (half) | €0.45 per player covered | Nobody needs to: the venue is already paid |
| **Pay for myself** | Each player their own share, by card | €0.45 | That side's captain: his guarantee hold, taken 2 hours after the match (today's "Each pays, booker responsible"). The hold is the pitch price on a whole pitch, and **his side's half on a half pitch, capped there** (decided 23 November) |
| **Losers pay** (half pitch only, chosen by the booker) | See "Losers pay" below | | |
| **Cash at the venue** (whole pitch only) | Each player, as today (decided 23 November): €0.45 in the app and their pitch part in cash at the venue | €0.45 | The booker's guarantee: unticked cash is taken from it 2 hours after the match |

- **"Just my spot" is removed for new bookings.** The server refuses it.
- **Premium:** no service fee on the player's own spot, as today.
- **Choosing "Pay for myself" and paying is the captain's agreement** to cover unpaid spots: there's no separate tick box (decided by Panos and Dimitris, 22 November). The checkout says, from the server: "We hold €X on your card for unpaid spots, taken 2 hours after the game."

### Invites, after payment
- **Whole pitch:** "Invite friends".
- **Half pitch:** "Invite friends" (side A), then **"Invite opposition"**: sent to friends or teams the booker picks, plus an optional **"Publish"** as a public opposition post.
  - **Who can accept (decided 23 November):** an invited friend, for himself, or an invited team's captain. Someone already in the booking can't.
  - **The first captain to accept becomes side B's captain.** The server decides with a row lock; everyone else sees "Opposition found".
  - He then chooses how side B pays, pays or holds his part, and invites his own players.
  - **He pays or holds his part within 15 minutes (decided 23 November),** the same payment window as the booker's. Otherwise his acceptance lapses, his share and guarantee are cancelled, and the invite reopens for the others.
  - **Each captain is the booker of his own half (decided 23 November).** Side B's captain has his own guarantee (his side's half, when side B pays for myself) and invites his own players once side B has paid. Side B's captain sees from the start that, if side A cancels, the slot and its choices pass to him (see Cancellations).
  - **Invites close 24 hours before kickoff:** no side B by then means the 24-hour choice below.
- **No side B by 24 hours before kickoff:** the booker chooses **"Pay the whole pitch and play"** (side A pays the other half too, at the same per-player fee as its way to pay) or **"Cancel free"** (everything refunded, holds released). **No choice by 6 hours before kickoff = cancelled free.** Same timing as Gipedo Pano's decision 1.
  - **Like Playtomic's open matches that don't fill: cancelled and refunded in full (decided by Panos, 23 November).**
  - **A reminder (decided by Panos, 23 November):** a captain who hasn't chosen is reminded once, **2 hours before the 6-hour cut-off** (8 hours before kickoff), with the amount. The 2 hours is `app_rules.no_opponent_reminder_hours`. The choice also shows as a card on Home and in the booking, with its two buttons.
  - **"Pay the whole pitch and play" is one card payment by the booker, at once** (decided 23 November): the other half plus 5 × that way to pay's fee. Paying for everyone: €20.00 + 5 × €0.45 = €22.25. Paying for myself: €20.00 + 5 × €0.45 = €22.25 (the same since 4 December).
  - **He pays in the app, in Stripe's payment sheet (decided 23 November).** The choice counts only when the payment goes through; until then "Cancel free" and the 6-hour cut-off still apply. The other half's spots are then his: his players fill side A, then side B, for nothing.
  - **If he cancels afterwards, both payments count as one "pay for everyone" booking (decided 23 November):** between 24 and 6 hours before kickoff, €1 per player is kept (€10 on a 5 v 5) and the rest becomes credit at that venue.
  - **The other half is the half rounded down,** as every Booking v2 split (Futty absorbs an odd cent): on a €45.55 pitch, €22.77 plus the fees. "Cancel free" gives everything back to the card it came from, as Gipedo Pano's free cancel.

### Player invites (S20A, decided 27 November)
Invites to join a side: "Invite friends", "Invite a team", "Invite all friends", and a game invite carried in a futty.app/i link. Opposition invites are above and don't change.
- **Player invites stay open until kickoff (decided 27 November).** While the side is full, an invite shows "This game is full"; if a spot reopens (a lapsed or cancelled player), the invites already sent work again, so the captain doesn't invite again. Invites nobody answered expire at kickoff. Opposition invites still close 24 hours before kickoff.
- **The spot is taken when the player accepts.** The server decides with a row lock, as for side B's captain; once the side is full, everyone else sees "This game is full" before paying. There is no "first to pay takes the spot".
- **Card or cash (decided 27 November):** cash is picked when a player pays, not per booking. On a whole pitch whose way to pay is Pay for myself, accepting asks **Card or Cash**. Cash is never offered to a player in debt, and never with venue credit. Half pitch and Losers pay are card only, so accepting there asks nothing. On Pay for everyone there is nothing to pay, so accepting is joining.
- **Every player who accepts has 15 minutes,** card or cash, the same window as the booker's and side B's captain's:
  - **Card:** he pays or holds his share.
  - **Cash:** he pays the €0.45 service fee by card and saves his card, as every cash player does when joining (see "Cash at the venue"). A Premium player pays no fee but still saves his card.
  - Otherwise his acceptance lapses, his share is cancelled and the spot reopens for the others.
  - **Accepting less than 15 minutes before kickoff:** the acceptance lapses at kickoff instead (Anghelo).
  - **Losers pay too:** a card player who accepts a Losers pay game has the same 15 minutes to place his hold (twice his share, see "Losers pay"); otherwise his acceptance lapses and the spot reopens. Losers pay has no cash, so every player is a card player here.
- **Once a cash player has paid the €0.45 (or saved his card, if Premium), his spot never lapses.** An unticked cash spot is covered as in "Cash at the venue": by the booker's guarantee 2 hours after the match.
- **The money rules don't change for late joiners:** a share paid less than 6 hours before kickoff is taken straight away after the "This booking is non-refundable" notice (step 2 of "When money is held and taken"), and in Losers pay a late joiner is held at once.
- **futty.app/i links:** opening a link sends a friend request to its owner; nobody becomes a friend until the owner accepts. **A game invite carried in the link only appears after the owner accepts** (Anghelo). Blocks and the adult↔minor rules apply as for any friend request.

### Automatic opponent matching (S20C)
- Automatic matching keeps youth and adult teams apart: a team is youth if anyone on its roster is under 18 on today's Cyprus date or has no date of birth (decided by Panos and Dimitris, 29 November).

### Publish game
- On any booking, the booker (or side B's captain, for side B's spots) can tap **"Publish"** to make open spots joinable by anyone in the posts section (the existing squad posts). The slot stays booked.
- Joiners pay as that side pays (nothing if the side paid for everyone).
- Unpublish any time. The post closes when full or at kickoff; opposition posts close 24 hours before kickoff, as today.
- **Publishing again while the post is open** brings it up to date without shutting out anyone: the post wants the players who already joined it plus the spots still open (decided by Panos, 24 November).

### Cancellations (Booking v2)
- Today's rules (see "Cancellations and refunds") apply **per side**.
- **If side B cancels before kickoff,** the opposition invite reopens, and the 24-hour choice above applies again.
- **If side A's captain cancels his half after side B joined (decided 23 November):** side A is cancelled under today's rules, side B keeps the slot, the opposition invite reopens on side B's behalf, and the 24-hour choice ("Pay the whole pitch and play" or "Cancel free") goes to side B's captain.
- **Side B cancelling less than 6 hours before kickoff (decided 23 November):** no refund, as today; the venue keeps its half and side A still plays. Nothing reopens.

### Worked examples (Booking v2)
Every example is a **€40.00 5-a-side pitch, 10 players (5 v 5), one hour**: each player's part of the pitch is €4.00. Amounts are what the player or captain pays in the app; Stripe's cost comes out of Futty's fee as everywhere in this spec. **Since 4 December** the fee is €0.45 per player however you pay, and the venue pays Futty €0.05 for each player booked in the app (not cash players) when the game goes ahead: "Venue gets" is net of that €0.05, and "Futty's fees" includes it. Each example becomes a test with exactly this amount.

| # | Booking | Who pays what | Venue gets | Futty's fees |
| :-- | :-- | :-- | :-- | :-- |
| 1 | Whole pitch, **pay for everyone** | Booker: €40.00 + 10 × €0.45 = **€44.50**, one payment | €39.50 | €4.50 + €0.50 = €5.00 |
| 2 | Whole pitch, **pay for myself** | Each player **€4.45** (€4.00 + €0.45). Booker's guarantee: **€40.00** held for unpaid spots. 8 of 10 pay: **€8.90** (2 × €4.45) is taken from the hold 2 hours after the match, pitch money first (€8.00), then fees (€0.90) | €39.50 | €4.50 + €0.50 = €5.00 |
| 3 | Whole pitch, **cash** | Each player pays **€0.45** in the app and **€4.00** in cash at the venue. Unticked cash is taken from the booker's **€40.00** guarantee 2 hours after the match: 2 players don't pay their cash, so **€8.00** is taken | €40.00 (in cash, or from the guarantee; no venue fee for cash players) | €4.50 |
| 4 | Half pitch, **both sides pay for everyone** | Side A's captain: €20.00 + 5 × €0.45 = **€22.25**. Side B's captain: **€22.25** | €39.50 | €4.50 + €0.50 = €5.00 |
| 5 | Half pitch, **side A pays for everyone, side B pays for myself** | Side A's captain **€22.25**. Each side B player **€4.45**. Side B's captain: guarantee of **€20.00** (his side's half) for side B's unpaid spots | €39.50 | €2.25 + €2.25 + €0.50 = €5.00 |
| 6a | Half pitch, **no opponent, "pay the whole pitch"**, side A paid for everyone | The booker pays the other half at once: €20.00 + 5 × €0.45 = **€22.25** more, **€44.50** in all, the same as example 1 | €39.50 | €5.00 |
| 6b | Same, side A **paid for myself** | Side A's players paid **€4.45** each. The booker pays the other half at once: €20.00 + 5 × €0.45 = **€22.25** | €39.50 | €5.00 |
| 7a | **Losers pay, both sides pay for everyone**, side B loses | Each captain's card held for €40.00 + 10 × €0.45 = **€44.50** (today's Gipedo Pano hold). Side B's **€44.50** taken; side A's released | €39.50 | €5.00 |
| 7b | Same, **draw or dispute** | Half of every hold: **€22.25** from each captain; the rest released | €39.50 | €5.00 |
| 7c | Same draw, **Premium captain on side B** (held €44.05) | Half of each hold rounded down: side A **€22.25**, side B **€22.02**; together **€44.27**. Futty absorbs the odd cent | €39.50 | €4.27 + €0.50 = €4.77 |
| 8a | **Losers pay, both sides pay for myself**, side B loses | Each player's card held for twice their share with the fee: 2 × €4.45 = **€8.90**. Side B's five holds taken: **€44.50**; side A's released | €39.50 | €5.00 |
| 8b | Same, **draw or dispute** | Half of every hold: **€4.45** from each of the 10 players (**€44.50** in all) | €39.50 | €5.00 |
| 9a | **Losers pay, mixed:** side A pays for everyone, side B pays for myself; **side A loses** | Side A's captain held **€44.50**, side B's players **€8.90** each. Side A's **€44.50** taken; side B's released | €39.50 | €5.00 |
| 9b | Same, **side B loses** | Side B's five holds taken: **€44.50**; side A's released | €39.50 | €5.00 |
| 9c | Same, **draw or dispute** | Half of every hold: side A's captain **€22.25**, each side B player **€4.45** (€22.25); **€44.50** in all | €39.50 | €5.00 |
| 10a | **Losers pay, pay for myself, 2 of side B's 5 players never held**; side B loses | 24 hours before kickoff side B's captain gets a guarantee hold for the 2 spots without one: 2 × €8.90 = **€17.80**. Taken: the 3 players' holds first (**€26.70**), then the captain's guarantee (**€17.80**): **€44.50** | €39.50 | €5.00 |
| 10b | Same, **side B wins** | Nothing taken from side B: its 3 players' holds and the captain's **€17.80** guarantee are released | (side A pays €44.50) | |
| 11 | **Premium player** | Whole pitch, pay for myself: **€4.00** (no fee on their own spot; the venue still pays its €0.05 for him). A Premium booker paying for everyone: €40.00 + 9 × €0.45 = **€44.05**. Losers pay, pay for myself: held **€8.00** (2 × €4.00). A Premium captain paying for everyone in Losers pay: held **€44.05** | | |
| 12a | **Losers pay, no opponent, "Pay the whole pitch and play"**, side A paid for everyone | The captain's **€44.50** hold is taken as the whole pitch's payment; nothing more to pay. It's now an ordinary whole-pitch booking, paid for everyone (example 1) | €39.50 | €5.00 |
| 12b | Same, side A **paid for myself**, the captain and 4 players held | Each player's normal **€4.45** is taken from his €8.90 hold (**€22.25** from the 5), and the other €4.45 of each hold is released. It's now an ordinary whole-pitch booking, paid for myself (example 2): the captain's guarantee is **€40.00**, for the unpaid spots, as on any whole pitch | €39.50 (the players and the guarantee, 10 players) | €5.00 |
| 13 | **Losers pay, a side paying for everyone pulls out** more than 6 hours before kickoff | **€5.00** (€1 × 5 players of his side) is taken from the captain's €44.50 hold; **€39.50** released. The other side keeps the slot | €0.00 | €5.00 |
| 14a | **Losers pay, side B (pay for myself, 5 held) pulls out** less than 6 hours before kickoff | Side B pays as the losing side: its five **€8.90** holds are taken (**€44.50**); side A's holds are released | €39.50 | €5.00 |
| 14b | Same, **side B paid for everyone** | Side B's **€44.50** is taken; side A's released | €39.50 | €5.00 |
| 15a | **Losers pay, a side on its own (no opponent yet) pulls out**, paying for everyone, more than 24 hours before kickoff | **€5.00** (€1 × 5) is taken from the captain's €44.50 hold; **€39.50** released. The booking is cancelled (no venue fee) | €0.00 | €5.00 |
| 15b | Same, the side **pays for myself**, the captain and 2 players held | **€1.00** from each of the 3 holds (**€3.00**), the rest released. The booking is cancelled (no venue fee) | €0.00 | €3.00 |
| 16 | **Losers pay, pay for myself: a player leaves after the captain's guarantee was counted.** Side B: the captain and 2 players held, 2 spots never held (guarantee **€17.80**); one held player leaves | His €4.45 share goes as today (after his free hour: €1 kept, €3.45 venue credit), the rest of his hold is released. **At once** the captain's guarantee goes up by **€8.90**, to **€26.70**. Side B loses: the 2 players' holds (**€17.80**) and the guarantee (**€26.70**): **€44.50** | €39.50 | €5.00 |

- **Losers pay always gives the venue the full pitch price,** less the venue's €0.05 for each of the booking's players. With "pay for myself" the hold is twice the share, so a losing side of 5 pays for all 10 spots (example 8a), and in a draw each half pays half (8b).
- **From 24 hours to 5 days ahead (decided by Panos, 24 November),** as today's Gipedo Pano: holds expire, and a game less than 24 hours away can't be booked as Losers pay.

### Losers pay (Gipedo Pano in Booking v2)
- **Both sides are held for double their half, and every card stays held until the result is settled** (confirmed by Panos, 23 November): a side paying for everyone holds the whole pitch with all 10 players' fees; a side paying for myself holds twice each player's share. Nothing is taken before the result, except a pull-out or forfeit as today. The odd-cent rule (Futty absorbs it) applies to Losers pay draws and disputes too.
- **Half pitch only**, chosen by the booker. **Each side keeps its own way to pay:**
  - **Pay for everyone:** the captain's card is held for the whole pitch plus €0.45 per player for all 10 players (€44.50 on a €40 pitch).
  - **Pay for myself:** each player's card is held for **twice** their normal each-pays share including the fee (€8.90 on a €40 5-a-side pitch; €8.00 for a Premium player's own spot). **24 hours before kickoff** (or at once if booked or accepted later), the side's captain gets a guarantee hold only for that side's spots still without a hold, at the same per-spot amount.
- **Settlement as today:** the losing side's holds are taken in full (players' holds first, then the captain's guarantee for missing spots); the winning side's are released; a draw or dispute takes half of every hold and releases the rest. The venue always receives the full pitch price, less its €0.05 for each player.
- **Side B sees "Losers pay" and its hold amount before accepting.** The button reads **"Accept Losers pay"**; there's no way to accept without it.
- **Pulling out (decided by Panos, 23 and 24 November):**
  1. **A player on a "pay for myself" side who leaves before the match:** today's rules apply to his €4.45 share (free in the first hour, then €1 kept, less than 6 hours before kickoff nothing back); the rest of his hold is released.
     - **If he leaves after his captain's guarantee was counted (24 November),** the captain gets a hold for that spot **at once**, at the same per-spot amount (**€8.90**): his guarantee goes up by that much (example 16). A player who never held changes nothing: his spot was already counted.
  2. **A whole "pay for myself" side pulling out more than 6 hours before kickoff:** the €1 per player is taken from each player's own hold; the rest of each hold is released.
  3. **A "pay for everyone" side pulling out more than 6 hours before kickoff (24 November):** **€1 per player of his side** (€5 on 5 v 5) is taken from the captain's hold; the rest is released (example 13).
  4. **Any side pulling out less than 6 hours before kickoff (24 November) pays as the losing side:** its holds are taken in full as if it lost (players' holds, then the captain's guarantee for spots without one); the other side's holds are released. The venue gets the full pitch (examples 14a and 14b). The other side's game goes ahead and nothing reopens.
     - **After that, the remaining side plays for nothing (decided by Panos, 24 November):** its holds are released, every player on it who hasn't placed a hold yet is covered (no hold asked, and a hold request already started is cancelled; decided 24 November, question 1 from #185), a player who joins it afterwards is covered too (no hold, nothing to pay), and no opposition post can open for the booking.
     - **The remaining side's captain is told:** "The other team pulled out. They pay for the pitch, and your hold is released."
  5. **A side on its own (no opponent yet) pulling out (24 November):** the same as a pull-out: €1 per player of his side kept (from the captain's hold when paying for everyone, from each player's own hold when paying for myself), the rest released, and the booking is cancelled (examples 15a and 15b). **Once the 24-hour choice is open, "Cancel free" applies instead.**
     - **Paying for myself, only the players who hold pay the €1 (confirmed by Panos, 24 November):** a spot that never held pays nothing, so 3 holds give €3.00 (example 15b).
  - After a side pulls out more than 6 hours before kickoff, the other side keeps the slot and its opposition invite reopens, as when a side cancels.
- **No opponent 24 hours before kickoff (decided by Panos, 23 November):** the same choice as a normal half pitch: **"Pay the whole pitch and play"** or **"Cancel free"** (everything refunded, holds released). No choice by 6 hours before kickoff = cancelled free.
  - **"Pay the whole pitch and play" on Losers pay (decided by Panos, 24 November):** it becomes an **ordinary whole-pitch booking with the same way to pay, no Losers pay**, and there's no payment sheet: the holds pay for it.
    - **Paying for everyone:** the captain's **€44.50** hold is taken as the whole pitch's payment (example 12a).
    - **Paying for myself:** each player's normal **€4.45** is taken from his hold and the rest released; unpaid spots are covered by the captain's guarantee as on any whole pitch (**€40.00**, example 12b).

### Answered on 23 November (Panos)
1. **Cash:** each player, as today: €0.45 in the app and their pitch part in cash; unticked cash comes from the booker's guarantee (example 3).
2. **Pay for myself on half a pitch:** the captain's guarantee is his side's half, capped there (example 5).
3. **No opponent, "Pay the whole pitch and play":** one card payment by the booker, at once (examples 6a and 6b).
4. **Odd cents:** each side pays its half rounded down and Futty absorbs the cent, for every Booking v2 booking (example 7c).
5. **Venue credit (assumed, Panos to confirm):** a "Pay for myself" share can still be paid with venue credit as today ~~(credit first, the rest by card plus €0.80)~~ (**2 December:** credit pays the share and its fee, the rest by card with no second fee and at least €0.50: on a €6.45 share (4 December), €5.00 credit + **€1.45** by card; €6.50 credit → €5.95 credit + **€0.50** by card); never for Losers pay holds or cash.
6. **Side B's payment window:** 15 minutes, as the booker's; then his acceptance lapses and the invite reopens.
7. **Who accepts the opposition invite:** an invited friend, or an invited team's captain.
8. **Each captain is the booker of his own half:** if side A cancels, side B keeps the slot, the invite reopens on its behalf and the 24-hour choice is side B's captain's.
9. **Side B cancelling under 6 hours before kickoff:** no refund, the game stays, nothing reopens.

### Answered on 24 November (Panos): Losers pay
1. **"Pay the whole pitch and play" on Losers pay:** an ordinary whole-pitch booking with the same way to pay. Paying for everyone: the captain's €44.50 hold is the payment. Paying for myself: each player's €4.45 from his hold, the rest released, the captain's guarantee for unpaid spots (examples 12a and 12b).
2. **A pay-for-everyone side pulling out more than 6 hours before kickoff:** €1 per player of his side from the captain's hold (example 13).
3. **Any side pulling out less than 6 hours before kickoff:** pays as the losing side; the other side's holds are released (examples 14a and 14b).
4. **A side on its own pulling out:** the same as a pull-out; once the 24-hour choice is open, "Cancel free" instead (examples 15a and 15b).
5. **Losers pay needs booking at least 24 hours before kickoff** (24 hours to 5 days ahead), as today's Gipedo Pano.
6. **A player leaving a pay-for-myself side after the guarantee was counted:** the captain gets a €8.90 hold for that spot at once (example 16).

### Answered on 24 November (Panos): questions from #181
1. **A side on its own, paying for myself, pulling out:** €1 from each player who holds, as built; spots never held pay nothing (example 15b).
2. **After a side pulls out less than 6 hours before kickoff,** the remaining side plays for nothing: new joiners are covered (no hold) and no opposition post can open.
4. **(Question 1 from #185) Players already on the remaining side who haven't placed a hold yet** are covered too: no hold is asked and any hold request they started is cancelled. Players who already hold are released, as before.
3. **The remaining side's notification:** "The other team pulled out. They pay for the pitch, and your hold is released."

### Answered on 4 December (Panos): fees
1. **The players' service fee is €0.45 per player for every way to pay:** each pays own share, booker pays for everyone, half pitch, Losers pay (Gipedo Pano), and cash (where the €0.45 is paid by card in the app, as before). It replaces €0.80 and €0.55. `app_rules.fee_each_pays_cents`, `fee_pay_all_cents` and `gipedo_fee_cents` are all 45.
2. **Unchanged:** a Premium player's own spot has no service fee (`fee_premium_cents` stays 0), the €1 cancellation fee, and every refund, credit and time rule.
3. **New: the venue pays Futty €0.05 for each player booked in the app,** taken from that booking's payout, only for bookings that go ahead.
   - **Counts:** each spot in a booking that went ahead whose part of the pitch reaches the venue through Futty, paid by card or venue credit, whether by the player, by the booker, or from the booker's card guarantee for an unpaid spot. That includes Premium players and a no-show who paid. Answered the same day: **pay for myself** counts the players who joined (8 of 10 joined: 8), not empty spots; a card player who **drops out late and gets nothing back** (his share kept for the venue) counts; **pay for everyone** counts the spots the captain's payment covers (10 on a whole pitch, 5 for a side), and **Losers pay** all the booking's spots.
   - **Debt spots don't count (Panos, 5 December):** count only spots whose pitch money is in the venue's payout through Futty: card players who paid (by card or venue credit), forfeited shares, and unpaid spots the booker's guarantee covered (responsible mode: the guarantee was taken for that spot). On **pay for myself, just my spot**, a card player who never paid and whose share became his own debt to the venue is **not** counted, even if he pays the debt later (at the venue or in the app). Example: 10 players, 9 pay and 1 becomes a €4.45 debt: the venue pays 9 × €0.05 = €0.45. The same game in responsible mode, with the €4.45 taken from the booker's guarantee: 10 × €0.05 = €0.50.
   - **Doesn't count:** a player who pays their part of the pitch in cash at the venue, including when that unpaid cash is later taken from the booker's guarantee ("for cash, don't take money from the venue"). Nor a booking cancelled by the booker or the venue, a player who dropped out and got a refund or credit while the game went ahead, or counter (walk-in) bookings and blocks.
   - **Its rate** is `app_rules.venue_fee_per_player_cents` (5, between 0 and 100), kept in `app_rules_history` like every rule. **A booking keeps the rates it was made with:** the venue fee per player is stored on the booking when it's made (`venue_bookings.venue_fee_per_player_cents`); bookings made before 4 December store 0 and never pay it.
   - **Recorded once per booking,** when the booking's money is final (`payout_ready_at`) and before its transfer is built: a `venue_payables` row with reason `venue_app_fee`, and a `venue_payable` ledger entry (the venue −the fee, Futty +the fee). The venue sees it on the booking as "Futty fee · 10 players × €0.05  −€0.50".

### Where the old modes are still used (to change in B1–B5)
- **App:** ~~`components/booking/checkout-view.tsx` (including the "Just my spot" text), `lib/booking-actions.ts`, `lib/booking-search.ts`~~ (done in B2: the checkout uses `booking_quote_v2`, `venue_free_pitches` and `book_slot` with the chosen pitch and kind; `lib/booking-search.ts` keeps the old `booking_quote` only for venue credit; its unused `checkoutAmounts` was removed in B5), `lib/booking-detail.ts`, `lib/use-owed.ts`, `lib/rules.ts`, `lib/terms.ts`, `lib/terms-el.ts`, `lib/squads.ts`, `app/squads.tsx`.
- **Edge Functions:** `_shared/money.ts`, `_shared/rules.ts`, ~~`futty-ai-chat/prompt.ts`~~ (done in B5, except Losers pay, which comes with B1d), `settle-gipedo-pano`, `stripe-webhook`.
- **Database functions (41):** add_booking_share_internal, book_slot, booker_share_settled, booking_detail, booking_quote, booking_switch_info, cancel_opposition_match, cancel_opposition_offer, cancellation_plan, collection_amounts, collection_is_due, collections_due, create_squad_post, gipedo_auto_cancel_due, gipedo_lapse_offers, gipedo_no_opponent_choice, gipedo_no_opponent_due, gipedo_open_post, gipedo_pano_pending_settlement_shares, gipedo_pull_out_quote, gipedo_settle_from_results, money_fee_per_player_cents, money_share, offer_opposition, offer_venue_player, payout_ready_at, record_gipedo_pano_settlement, request_collection, send_cash_prompts, send_short_game_warnings, settle_collection, share_payment_plan, squad_post_price, start_collection, switch_credit_due, switch_notice_body, switch_players_per_side, switch_refusal, venue_booking_roster, venue_notifications_tick, venues_free_at.

### Bookings made before Booking v2

The booker picks one of three ways to pay when booking. **Agreed.** The choice decides who pays and who covers a player who doesn't pay.

| Mode                              | Who pays                                          | Fee per player | Who covers an unpaid or no-show spot                       |
|-----------------------------------|---------------------------------------------------|----------------|------------------------------------------------------------|
| **Booker pays for everyone**      | The booker, one payment for the whole pitch       | €0.45          | Nobody needs to: the venue is already paid                 |
| **Each pays, booker responsible** | Each player pays their own share, by card or cash | €0.45          | The booker's guarantee hold, taken 2 hours after the match |
| **Each pays, just my spot**       | Each player pays their own share, by card or cash | €0.45          | The player who didn't pay goes into debt to the venue      |
- **Whatever the mode, the full pitch price is paid.** If fewer people play, the players who play pay more (see Short games).
- **The booker sends invites** to their players from the booking. Empty spots can be filled three ways:
  - ask the venue for a player;
  - post a public request any Futty player can join;
  - accept a player the venue offers from its dashboard.
- **A player the venue provides plays free.** The team covers his spot like an empty one.
- **If the booker is responsible but doesn't show** while the team plays, a teammate covers his share or he pays it in the app. Otherwise his hold covers it.
- **The mode is always chosen (decided 9 November).** The server refuses a booking without one (`mode_required`); there is no default.

### Tournament entry (S10B)

Decided by Panos, 21 and 27 November, and his answers on #254 (28 November). This replaces match-record.md decision 1o item 2's "Entry fee: shown only, paid to the organiser": from S10B the fee is collected in the app.

**Opening sign-up** (decided by Panos, 28 November)
- **The deadline is required when there's a fee.** Opening sign-up is refused when the entry fee is above €0.00 and the tournament has no registration deadline.
- **When the deadline can be:** in the future, and before the tournament's first match.
- **The fee is fixed** from "Open sign-up", so every player pays the same. The admin can't change it after that.
- **Moving the deadline** (decided by Panos, 28 November).
  - While sign-up is open, the admin can move the deadline later only, never earlier, to a time still in the future and before the first match.
  - Every registered and waiting team is told the new deadline.
  - Payments made so far stay as they are.
- **A free tournament (€0.00):** nothing to pay, and nobody is dropped at the deadline. Changed (Panos, 6 December): a team is confirmed only with the format's number of starters at the deadline; one with fewer is released.

**Registration** (S10A, match-record.md 1o item 3; changed by Panos, 6 December)
- The captain registers one of his teams, or makes a new one with S20A's New team sheet and invites players to it.
- **Register now, fill the squad later** (Panos, 6 December).
  - The squad is 1 up to the maximum: the format's starters plus up to 2 subs, all members of the team. The captain doesn't need a full squad to register.
  - Until the registration deadline he adds players to the squad as they join the team, and changes starters and subs.
  - A tournament without a registration deadline (a free one may have none) still needs the format's starters to register.
  - An incomplete team takes its spot or waiting place in registration order, as any registered team does.
  - Under "Squad n/min–max", while there are fewer starters than needed: "{n} of {min} starters. Add players before {deadline}.", with the deadline in Cyprus time as the app writes it elsewhere. With enough starters, nothing. ("1 starter", "1 sub".)
- **Starters and subs** (decided by Panos, 28 November).
  - The captain marks each squad member as a starter or a sub, and can change it until the deadline. An admin changing a squad marks them too.
  - The first picked are starters until the format's number (5 in 5-a-side), then subs. A sub can only exist once there are that many starters (Panos, 6 December).
  - The squad screen shows "Starter" or "Sub" next to each name.
  - "Its starters have paid" means the members marked as starters: in T2, 5 people paid (4 starters and a sub) and the team is still released.

**The entry fee**
- **Who pays:** every squad member pays the tournament's entry fee per player (`tournaments.entry_fee_cents`, set by the admin) himself, the captain and subs included.
- **How:** card, Apple Pay or Google Pay. No service fee, no Premium discount, no venue credit, no cash.
- **Where the money goes:** entirely to Futty's own Stripe account. No Connect transfer, no venue payout, no venue revenue row.
- **When:** charged at once, not held. A hold can't last until the deadline.
- **What the app shows:** each squad member as paid or unpaid. Amounts come only from the server: the fee is read from the tournament on the server, and the app never sends an amount.
- **Not after the deadline** (decided by Panos, 28 November). No entry payment can start once the deadline has passed, waiting teams included; the server refuses it. There is no grace period.
- **Money owed** (decided by Panos, 28 November) blocks paying an entry, as it blocks booking ("You owe €X.XX. Pay it from Payments, then try again.").

**Confirmation and the waiting list**
- **Confirmed:** a team is confirmed when its starters (5 in 5-a-side) have paid by the registration deadline: the format's number of starters, all paid.
- **At the deadline:**
  - A sub who hasn't paid is dropped from the squad and told; the team stays confirmed.
  - A team whose starters haven't all paid is released, and everyone in it who paid is refunded in full automatically.
  - A team with fewer starters than the format's number is released the same way, and everyone in it who paid is refunded in full automatically (Panos, 6 December). Waiting teams are treated the same.
- **Waiting list:**
  - Teams beyond the maximum wait in registration order.
  - When a spot frees before the deadline, the first waiting team moves up at once and is told. It still has to pay by the deadline.
- **A spot released at the deadline** (decided by Panos, 28 November):
  - waiting teams' players may pay while they wait;
  - at the deadline, released spots go in registration order to waiting teams whose starters have all paid (their unpaid subs are dropped, as above);
  - every waiting team left without a spot is refunded in full automatically;
  - a waiting team whose starters haven't all paid is refunded in full, as a released team is.
- **Withdrawing a team** (decided by Panos, 28 November):
  - The captain can withdraw his team until the deadline. Every paid player is refunded in full, and the first waiting team moves up.
  - A withdrawn team can register again, at the back of the waiting list.
  - After the deadline, a team can't withdraw and nobody is refunded.

**Refunds**
- **Before the deadline:** a paid player the captain removes from the squad is refunded in full automatically.
- **After the deadline:** no refunds, except a full refund to every paid player when the organiser cancels the tournament.
- **Cancelling a tournament** (decided by Panos, 28 November): the admin can cancel it from any status before `finished` (status `cancelled`). Its matches are cancelled, and every paid player is refunded in full.
- **A payment that lands late** (decided by Panos, 28 November). If a payment succeeds after the deadline job has run (paid at the last second, the webhook came later) and his team was released or he was a dropped sub, it is refunded in full automatically.
- **Stripe's fee:** on every full refund Futty absorbs it. Stripe keeps its fee on the original payment, and the player gets back everything he paid.

**An admin squad change after the deadline** (an injury; 1o item 3; decided by Panos, 28 November)
- The replacement pays nothing in the app. The spot is already paid by the player he replaces, who isn't refunded.
- There is no payment outside the app.

**Deleting an account** (decided by Panos, 28 November): a paid entry in a tournament that hasn't finished blocks deleting the account, as an upcoming game does ("Deleting an account").

**Money rules** (CLAUDE.md)
- **Amounts:** integer cents.
- **Stripe:**
  - Every Stripe call has an idempotency key built from our row ids.
  - Payment state changes only from verified webhooks.
- **Ledger:**
  - Every payment is written to the money ledger with reason `tournament_entry`, and every refund with reason `tournament_entry_refund`.
  - The daily balance check covers them: Futty + Stripe + refunds = taken, with no venue part.
- **Database:**
  - Every new table has RLS.
  - Security definer functions use `search_path = ''`.
  - Internal functions are for service_role only.
  - The server checks that the caller is the squad member paying.
- **Deadline job:** dropping unpaid subs, releasing unconfirmed teams, the refunds and the waiting list run in the existing `run-payment-jobs`, not a new schedule.

**Worked examples** (at €12.00 per player; each is a test with these exact amounts)

| # | Case | Money |
| :-- | :-- | :-- |
| T1 | A full team, 5 starters + 2 subs, all pay | 7 × €12.00 = **€84.00** taken, all Futty's; no venue row |
| T2 | Released at the deadline: 4 of 5 starters and 1 sub paid | 5 × €12.00 = **€60.00** refunded in full; the team's spot goes to the waiting list |
| T3 | The organiser cancels after the deadline: a confirmed team of 6 who all paid | 6 × €12.00 = **€72.00** back |
| T4 | The captain removes a paid player before the deadline | **€12.00** refunded |
| T5 | A sub unpaid at the deadline | dropped, **€0.00** moves, the team stays confirmed |
| T6 | A team of 6 that all paid withdraws before the deadline | 6 × €12.00 = **€72.00** refunded in full |

## When money is held and taken

A payment is held when the player pays and taken 1 hour later. Everything still unpaid is collected 2 hours after the match. **Agreed.**


Step 3 applies only when the booker is responsible.
1.  **When a player pays** (card, Apple Pay or Google Pay), their share is **held**. Their card is also saved, with their consent, so top-ups and debts can be charged later.
2.  **1 hour after paying**, the share is **taken**. The free-cancellation hour ends here. *Exception:* a booking made less than 6 hours before kickoff is taken **straight away**, and the player must accept a "This booking is non-refundable" notice first.
    - **Per share (decided 9 November):** the exception applies to any share paid less than 6 hours before kickoff, including a player paying late on a booking made days earlier.
3.  **The booker's guarantee** (when the booker is responsible) is saved at booking and **held for the full pitch price 3 days before kickoff**, or at booking if the match is less than 3 days away. Holds last about 7 days, so this is the earliest that's safe.
    - If the hold fails, the booker is notified and asked to fix their card. **It's retried every 6 hours; the booker is notified once, on the first failure (decided 9 November).**
    - **A failed hold never cancels the booking. Whatever the hold would have covered at collection becomes the booker's debt to the venue**.
    - **Retries stop at kickoff (decided 9 November).** After that no hold is tried; anything still unpaid becomes the booker's debt at collection.
    - **The booker can replace their card (decided 9 November)** in the app and the hold is retried at once. If their bank asks for 3-D Secure, they're asked to complete it in the app.
4.  **The free-cancellation hour (decided 9 November)** ends 60 minutes after paying or 6 hours before kickoff, whichever comes first. The share is taken at that moment. Whether a share is non-refundable is decided when the player confirms payment, not when the payment is started.
5.  **The booker completes payment within 15 minutes of booking (decided 9 November):** the full amount when paying for everyone, or their own share plus a saved card in the each-pays modes. Otherwise the booking is cancelled and its pitches released. This replaces the old 3-hour auto-cancel.
6.  **Every player paying in the app saves a card (agreed),** including a Premium cash player or a player paying fully with venue credit, so top-ups and debts can be charged later.
7.  **6 hours before kickoff:** refunds stop, and in a short game every player gets the "You're 8 of 10" notice (see Short games).
8.  **After the match:** a cash player the venue hasn't ticked gets: "Pay €6.00 by card now, or remain in debt to \[venue\]."
9.  **2 hours after the match, collection runs automatically.** The venue can run it earlier from its dashboard, or tick cash as received first.
    - top-ups in short games are charged;
    - in **responsible** mode, anything still unpaid is taken from the booker's hold, and the rest of the hold is released;
    - in **just my spot** mode, anything still unpaid becomes that player's debt to the venue.
    - **Decided 10 November (collection):**
      - **The booker's hold covers a share that was never paid in full, service fee included:** €6.45 for an unpaid €6.45 share, the same as that player would owe in just-my-spot mode. The total taken is capped at the hold (the pitch price, €60), pitch money first, then fees.
      - **The venue can run collection early only once the match has ended**, so late joiners can still make the top-ups smaller.
      - **The booker is told when money is taken from their hold:** "€X was taken from your hold for unpaid spots: \[names\]." (always sent, type `guarantee_charged`). Nothing is sent when the whole hold is released.
      - **A late cancellation whose card payment was never taken** (the hold went before it could be taken) still counts toward the pitch price, and that card payment is collected like any unpaid amount: from the booker's hold in responsible mode, or as that player's debt in just-my-spot mode.
10. **The old 3-hour auto-cancel is removed.** Unpaid spots no longer cancel a booking.

**When a booker's payment fails (agreed 7 Nov), they owe it as debt to the venue, and the game still goes ahead:**
- **The booker was responsible for the whole team:** they owe everything still unpaid at collection, up to the full pitch price.
- **The booker paid only for their own spot:** they owe only their own share.
- **Either way**, the debt blocks them everywhere on Futty until it's paid.

The trade-off: the venue's protection is now the debt block, not money already held.

## Venue cancellation policy (decided by Panos, 7 December)

**Replaces, for bookings made once it ships,** the fixed 6-hour cutoff, the €1 kept per player and every credit refund in "Cancellations and refunds" below. Bookings made before it keep the rules they were made with. Mockups: the "Futty new features" design canvas, row 1.

- **Each venue picks when refunds stop:** 6, 12 or 24 hours before kickoff, in its dashboard (13 December: or until kickoff, see "Moving bookings, refunds until kickoff and phone numbers", section 2). **Default 12 hours.** A change applies only to bookings made after it: each booking keeps the cutoff it was made with.
- **It applies to every booking at the venue:** private bookings, public matches, La Rouleta quick tournaments and Losers pay. Tournament entry (S10B) keeps its own rules.
- **Only the refund timings follow the booking's cutoff (Panos, 7 December, P1a):** the refund windows; the non-refundable notice and immediate capture (and the end of the free hour); and side or Losers pay pull-out, early or late. Everything else stays on app_rules' 6 hours: the no-opponent "Pay the whole pitch and play / Cancel free" deadline and its reminder (half pitch and Losers pay), switching 5 v 5 ↔ 6 v 6, and the short-game notice. Those aren't refunds, and a 24-hour cutoff would close the no-opponent choice the moment it opens.
- **A booking keeps the cancellation rules that applied when it was made** (its own cutoff, fee and policy, stamped when it is booked). Bookings made before this policy keep 6 hours, €1 and credit. The Terms say this sentence, with no date.
- **Three windows for each player:**
  1. **Free:** within 1 hour of paying, everything comes back. The free hour ends at the cutoff if that comes first; a player who books inside the cutoff has no free hour (as today).
  2. **From then until the cutoff:** **€0.50 is kept** (it replaces the €1) and the rest goes back to the card. On a €6.45 share: €5.95 back; Futty keeps €0.15 after Stripe's €0.35.
  3. **After the cutoff:** no refund, as today. Exactly at the cutoff is still window 2.
- **No cancellation ever gives venue credit.** The card-paid part goes back to the card. A part paid with bought venue credit goes back to the credit it came from, keeping its expiry (latest-expiring first, as today), and never becomes cash. The €0.50 is kept from the card part first, then from the credit. Venue credit is only bought (Add credit) and spent.
- **The booker cancels the whole team:** **€0.50** for each other player whose payment was taken (it replaces €1), with the same rules as today otherwise. A booker who paid for everyone keeps €0.50 per player paid for in window 2, and the rest goes back to the card.
- **The venue cancels:** every player gets their whole share back to the card (a credit-paid part to its credit). The card-or-credit choice and its 48 hours are removed. The venue still owes Stripe's fee on every payment it cancels.
- **5 v 5 → 6 v 6:** the €1.00 difference goes back to each player's card as a partial refund (a credit-paid part to its credit), instead of venue credit.
- **What players see:** the booking and checkout show three moments in Cyprus time, worked out by the server for that player: "Free cancel until 18:42", "€0.50 fee until 06:00" (with "€5.95 back to your card"), "No refund after 06:00", with the day when it isn't today. Checkout shows them under "If you pay now". A player with no free hour sees only the lines that apply.
- **Loading screen:** a rotating tip explains the policy in one line.
- **A late canceller whose spot is filled (Panos, 8 December):** after the cutoff nothing comes back, unless another player then joins and pays for that spot before kickoff. The late canceller then gets his share back minus the booking's fee (€0.50), as in window 2: card part to the card, credit part to its credit, ticked cash handed back. One refund per new paying player, the earliest late canceller first. The venue still gets exactly the pitch price; nobody pays twice. The Terms' "even if your place is filled" changes with it. **Panos, 9 December (P1d):** the refund is made only when it makes nobody pay more: the players in the booking (on a half pitch, the side) still cover the pitch price at their normal shares without the canceller's kept money, so a new player who takes a spot that was never filled refunds nobody. A new cash player counts once staff tick their cash, even after kickoff, until the booking is paid out. Whole and half pitches only (per side on a half pitch); Losers pay and La Rouleta keep the old rule for now.
- **Goodwill refund for one player (Panos, 8 December):** after the cutoff (injury, illness), venue staff can refund one player from the dashboard ("Refund this player"), until the booking is paid out. His part of the pitch goes back to the card (credit part to its credit, ticked cash handed back) and the venue gets that much less. Futty keeps the service fee, which already paid Stripe's fee on that payment, so the venue owes nothing else. The other players' shares don't change. It's the venue's choice and cost; Futty never decides it. **Panos, 9 December (P1d):** once per share; for a player still in the game (paid, or ticked cash) or one who cancelled late and got nothing back. The service fee is kept from the card part first, then the credit: €5.00 credit + €1.45 card gives €1.00 to the card and €5.00 to the credit. Whole and half pitches only for now, like the filled-spot refund: Losers pay and La Rouleta are refused ("goodwill not available"). A player given a goodwill refund who stays in the booking is left out of the after-match top-up: their part isn’t collected from anyone, so the venue gets that much less and nobody else pays more (a 5 v 5 played by 9: the others pay their normal €0.66 top-up, the booker €0.72, and the venue gets €60.00 less their €6.66).
- **Ticked cash (Panos, 7 December, P1a):** in window 2 the €0.50 is kept from the €0.45 card fee first, then from the cash. The venue hands the rest of the cash back. The part kept from the cash is money the venue holds for Futty: it is recorded as a venue payable (reason `cancel_fee_from_cash`) and taken from the venue's next payout, like Stripe's fee when the venue cancels. The dashboard lists the player's name and "Hand back €X.XX in cash" until staff tick it as handed back. The 5 v 5 → 6 v 6 difference for a ticked cash player is handed back in cash the same way. A cash player not ticked (only the €0.45 card fee paid) has the €0.45 kept in window 2, nothing back and no venue payable; within the free hour the €0.45 goes back to the card.
- **Disputed credit (C1):** a share paid with credit from a disputed purchase comes back to that credit still frozen.

### Worked examples (venue cancellation policy)

Pitch €60.00, 5 v 5, €0.45 fee, venue cutoff 12 hours. Every booking still balances in the daily money check.

| # | Case | What happens |
| :---- | :---- | :---- |
| 1 | €6.45 share by card, window 2 | €0.50 kept, **€5.95 back to the card**. Futty keeps €0.15 after Stripe's €0.35; the venue gets nothing. |
| 2 | €6.45 share paid with credit, window 2 | €0.50 kept from the credit, **€5.95 back to the same credit**, same expiry. Nothing at Stripe. |
| 3 | €5.00 credit + €1.45 card, window 2 | €0.50 kept from the card part: **€0.95 back to the card, €5.00 back to the credit**. |
| 4 | Premium player, €6.00 share by card, window 2 | €0.50 kept, **€5.50 back to the card**. |
| 5 | Paid within the free hour, more than 12 hours ahead | Everything back (the hold is released). |
| 6 | Paid 11 hours before kickoff | No free hour: taken at once after accepting "non-refundable"; cancelling gives nothing back. |
| 7 | Cancelled exactly 12 hours before kickoff / 11 h 59 min before | Window 2 (€5.95 back) / nothing back. |
| 8 | The venue changes its cutoff from 12 to 24 hours after a booking | That booking keeps 12; the next one gets 24. |
| 9 | Booker cancels the whole team, 9 other payments taken | **€4.50** charged to the booker (9 × €0.50); each other player gets €6.45 back to the card at once. |
| 10 | Booker paid for everyone (€64.50), window 2 | **€5.00 kept** (10 × €0.50), **€59.50 back to the card**. |
| 11 | The venue cancels | Every player's whole share back at once (card to card, credit to credit); no 48-hour choice; the venue owes Stripe's fee (€0.35 on a €6.45 payment). |
| 12 | 5 v 5 → 6 v 6 (€6.00 → €5.00 a player) | **€1.00 back** to each card as a partial refund (a credit-paid share: €1.00 back to its credit; a ticked cash player: €1.00 handed back in cash). A held payment gets it when it's taken. |
| 13 | Ticked cash: €6.00 cash + €0.45 card fee, window 2 | Card fee kept (€0.45), **€0.05 kept from the cash** (the venue owes Futty €0.05 from its next payout), **€5.95 handed back in cash**. |
| 14 | Cash not ticked (only the €0.45 card fee), window 2 / free hour | €0.45 kept, nothing back, no venue payable / €0.45 back to the card. |
| 15 | Losers pay player, window 2 | €0.50 taken from his hold (all Futty's), the rest of the hold released, no credit. |
| 16 | A booking made before the policy | Unchanged: 6 hours, €1 kept, the rest as credit, the venue's cancel with the 48-hour choice. |

## Moving bookings, refunds until kickoff and phone numbers (decided by Panos, 13 December)

After a venue owner asked for more control over his customers. Where this section disagrees with an earlier part of spec 13, it wins for bookings made, or moved, after it ships. Google Doc copy: "Futty spec 13 addendum – Moving bookings, refunds until kickoff, phone numbers (13 Dec 2026)" (Futty App → 02 Product & Specs).

Venues get four new tools so they can sort out a team's problem by phone without anyone paying twice: they see the phone numbers of the players who book with them, they can let players cancel for a refund right up to kickoff, they can drag a booking to another time or pitch, and, for a booking one person paid for, they can move it to a bigger or smaller format, with only the difference charged or refunded. Moving a booking never refunds and recharges it, so a team that moves from 18:00 to 19:00 is charged exactly once.

### 1. Player phone numbers
(Also in spec 05, section 18.)
- **Phone is required.** New players enter it at sign-up (the existing country-code picker and length check; one account per number). An existing player without one is asked once, before their next booking or before joining one: «Πρόσθεσε το κινητό σου για να σε καλεί το γήπεδο» / "Add your mobile so the venue can reach you". The server refuses to create or join a booking without a phone (`phone_required`). No SMS code.
- **Who sees it:** the staff of a venue see the phone of every player on a booking at that venue: the booker and every player with a share, including invited players who joined. Never another venue's players, and never the email.
- **How long:** adults (18 or over on the booking day): upcoming bookings and bookings played in the last 90 days. Under-18s: upcoming bookings only, until the booking ends.
- **In the dashboard:** a Call button for every player; a WhatsApp button for adults only. Numbers are fetched when the screen opens and never stored on the staff's device.
- **"Show phone on profile" stays** as it is: it decides whether other players see the number on Community, not venues.
- **The player is told** under Settings > Privacy (a line, no switch): «Τα γήπεδα όπου κλείνεις βλέπουν το κινητό σου, για να επικοινωνούν μαζί σου για την κράτηση» / "Venues you book with see your mobile, to contact you about the booking". The FAQ, the privacy policy ("What venues see") and the venues' part of the Terms change with it: staff may use players' numbers only to contact them about bookings, never for marketing. The lawyer checks the wording. The App Store privacy label lists the phone number as linked to the user, used for app functionality and shared with venues.
- **The venue's own phone** is required before a venue goes live. Players see Call on the venue page (as today) and on their booking screen. There is no go-live check in the app yet (`is_live` is a switch), so the founders check the phone by hand before switching a venue live.
- **One account per number (13 December):** a number another account already uses is refused (`phone_taken`, «Αυτό το κινητό χρησιμοποιείται ήδη από άλλο λογαριασμό.»). Numbers are compared in one form (E.164), so «99 123456» and «+357 99123456» are the same. Numbers two accounts already share stay until one of them changes it. A sign-up with a taken number still creates the account, without the number, and the player is asked again before their first booking.
- **No date of birth** counts as under 18 for the phone list.
- **Only on the booking:** Call and WhatsApp are on the dashboard's booking sheet. The Customers list still never shows an app player's phone.
- **Where the promise lives:** the "never for marketing" promise is in the privacy policy (the Terms are the players' contract); the venues' own obligation goes in the venue agreement they sign before going live.

### 2. Refunds until kickoff (the "0 hours" choice)
- **Venues pick when refunds stop from four choices:** until kickoff (0 hours), 6, 12 or 24 hours before kickoff. The default stays 12 hours. As today, a change applies only to bookings made after it.
- **With "until kickoff"** the three windows of "Venue cancellation policy" become: **free** for 1 hour after paying (or until kickoff, if sooner); then **€0.50 kept per player and the rest back** until kickoff; nothing back once the game has started. The pitch price is therefore always refundable before kickoff. The €0.50 stays because it pays Stripe's fee.
- **No "non-refundable" notice** and no immediate capture on such a booking: a payment is taken at the end of its free hour, as normal.
- **Unchanged:** everything that "Venue cancellation policy" keeps on app_rules' 6 hours (the no-opponent choice on half pitches and Losers pay, switching 5 v 5 ↔ 6 v 6, the short-game notice), and every other refund rule.
- **What players see:** «Χρέωση 0,50 € ανά άτομο έως την έναρξη» / "€0.50 per person until kickoff" in place of a cutoff time.

### 3. Moving a booking (same format)
- **Who:** the venue's staff, from the dashboard, after agreeing the new time with the booker by phone.
- **How:** on the day calendar (one column per pitch), drag the booking to a free slot, on the same pitch or another one. For another day, or without dragging, a Move button opens a sheet with day, time and pitch. Before saving, a sheet shows the old and new time and pitch and a «Κάλεσε τον διοργανωτή» button.
- **Where to:** a free slot of the **same format** at the same venue, on any pitch (or combination) that takes that format, inside opening hours, not blocked and not in the past. Every slot of a format costs the same, so **no money moves**.
- **Which bookings:** whole-pitch and half-pitch bookings, private or public, until their kickoff. Not La Rouleta, league or tournament games, and not Losers pay. A venue's own walk-in and phone bookings move freely, with no notification.
- **Everything follows the new time:** the refund windows (the booking keeps its own cutoff hours, counted from the new kickoff), the booker's guarantee hold (3 days before the new kickoff), collection (2 hours after the new end) and reminders. The booking keeps its id, payments, players, invites and chat.
- **Holds (13 December):** the booker's guarantee hold follows the new time: if the new kickoff is more than 3 days away, the current guarantee hold is released and the normal job places it again 3 days before the new kickoff, with the same retry and debt rules as any booking. A move is refused only for another hold that is placed, not yet taken and can't be re-placed, when it would run out before its money is taken: held at + `app_rules.card_hold_days` (6) before the new end + 2 hours. The dashboard says «Πολύ μακριά για αυτή την κράτηση» / "Too far ahead for this booking".
- **Notifications:** every player on the booking, and every invited player who hasn't answered, gets a push and an in-app notification (type `booking_moved`): «Η κράτησή σου μετακινήθηκε: Κυρ 13 Δεκ, 19:00, Γήπεδο 2» / "Your booking was moved: Sun 13 Dec, 19:00, Pitch 2". Their booking screen shows «Μετακινήθηκε από το γήπεδο (ήταν 18:00)» until kickoff.
- **No accept step.** The booker agreed it by phone.
- **A player who can't make the new time:** any player except the booker **whose share existed before the latest move** can cancel for a **full refund, service fee included**, until the new kickoff, whatever the booking's cutoff. A player who joined after the move knew the new time and follows the booking's normal rules. It is treated as the venue cancelling for that player: their whole share goes back (card to card, credit to its credit, ticked cash handed back), and Stripe's fee on that payment is taken from the venue's next payout. The booker keeps the booking's normal rules, since he agreed the move.
- **Half pitch, the other side (13 December):** the other side's captain didn't agree the move. If that side joined before the latest move and its captain cancels the whole side after it, every share in that side gets its whole share back, treated as the venue cancelling that side (Stripe's fees from the venue's payout). A side that joined after the move follows the normal side rules. Everything else is as when a side cancels: the booker's side keeps the slot and its opposition invite reopens.
- **How often:** a booking can be moved any number of times within the same format.
- **Ledger:** a move writes no money. It is recorded in the booking's history (who, when, from, to).

### 4. Moving and changing format
- **Which bookings:** only whole-pitch bookings where the booker paid for everyone, by card. "By card" means the booker's payment has been **taken** (not still held in its free hour) and used **no venue credit** (13 December); otherwise `not_paid_by_card`. A booking made before the venue cancellation policy (7 December) can't change format, since its refunds would be credit (`old_cancellation_policy`). Any other booking can only move within its format; to change format, the venue cancels it (everyone gets their whole share back, as today) and the team books again.
- **Where to:** a free slot of another format that the target pitch or combination takes (e.g. 5 v 5 on one pitch → 7 v 7 on "Pitch 1 + 2"). 5 v 5 ↔ 6 v 6 on the same pitch stays the existing switch, not a move.
- **Once per booking,** and it counts as the booking's one format switch (so a booking already switched can't change format again, and vice versa: `already_switched`). Only a change that happened counts: an attempt whose difference wasn't paid in time doesn't use it up, and the venue can try again (13 December).
- **The format** is the one the dashboard picks, or, if it sends none, the one the target pitch or combination takes. A bigger format that costs no more, or a smaller one that costs more, is refused (`price_difference`): spec 13 has no rule for it.
- **Bigger format (e.g. 5 → 7):** the booker pays **the pitch price difference plus €0.45 for each extra player**. It is charged to the card they paid with, off-session, as top-ups are. The new spots open for the booker to invite players.
- **If the bank asks for approval (3-D Secure) or the charge fails:** the booker gets a notification (type `booking_move_pay_difference`) and has **15 minutes** to pay the difference in the app. Until it is paid, the booking stays where it was and the target slot is held for it; the dashboard shows «Αναμονή πληρωμής». If it isn't paid in 15 minutes, nothing changes and the target slot is released. **The booking only moves once the difference is paid.** While it waits, no other move of the booking is allowed (`awaiting_payment`), and no other booking can take the held slot (`slot_held`). The 15 minutes end when the payment job next runs after the deadline; a payment that went through before then is left to its webhook, and one that lands after it is refunded in full.
- **Smaller format (e.g. 7 → 5):** as the existing 7 v 7 → 5 v 5 switch for a booker who paid for everyone: **the pitch price difference goes back to the booker's card**; the service fee stays as paid; the empty spots just go. It is allowed only when the players who have joined fit the new format; otherwise the dashboard says «Πρώτα ο διοργανωτής πρέπει να αφαιρέσει παίκτες» / "The booker must remove players first".
- **The venue's payout** is the new format's price, less €0.05 for each app player, as for any booking.
- **Cancelling afterwards:** the booking's normal rules, counted on what was paid in total (in window 2, €0.50 kept per player paid for). The difference has **no free hour of its own** (13 December): it is part of the booker's payment. Refunds come from the original payment first, then the difference. When the venue cancels, everything goes back and the venue owes Stripe's fee on both payments.
- **«Who's playing» and the cancel timeline (Panos, 14 December):** «Who's playing» shows each player's net paid: the original payment plus any difference charged, less anything given back (a format change or switch, a goodwill refund): €66.30 after a 7 v 7 → 5 v 5 switch from €106.30, €106.30 after example E. The booking's three cancellation moments count the same amounts and players as the cancellation itself, so they never promise more than a cancel gives (after that switch: €7.00 kept, €59.30 back).
- **Ledger:** the extra charge (reason `move_format_charge`) and the refund (reason `move_format_refund`), each with an idempotency key from the booking and move ids. The money state changes only from Stripe's verified webhooks.

### 5. Server checks
- Every move is made by one server function that checks the caller is staff of that venue, the booking is at that venue and movable, and the target is free; it locks the target so two moves or a booking can't take it at once.
- Amounts for a format change are worked out on the server from the venue's prices; the dashboard only shows what the server returns, before and after saving.
- The phone function returns numbers only to staff of that venue, only for the windows in section 1.
- Every new function: security definer, search_path = '', internal ones granted to service_role only.

### 6. Worked examples (each one is a test with these amounts)
Illustrative prices, as in the 7 v 7 → 5 v 5 examples: 5-a-side €60.00 on Pitch 1, 7-a-side €100.00 on Pitch 1 + 2. Service fee €0.45 per player; venue €0.05 per app player.

| Case | Result |
|---|---|
| A. "Until kickoff" venue; a player paid €6.45 two hours ago and cancels 20 minutes before kickoff | €5.95 back to the card, €0.50 kept |
| B. "Until kickoff" venue; a player cancels 30 minutes after paying, 10 minutes before kickoff | Free hour: €6.45 back |
| C. A 5 v 5 (12-hour cutoff) moved from Sun 18:00 to Sun 19:00, Pitch 2 | No money moves; refunds now stop at Sun 07:00 |
| D. After C, a player who paid €6.45 (not the booker) can't make 19:00 and cancels at 18:30 | €6.45 back; Stripe's €0.35 taken from the venue's next payout |
| E. Booker paid for everyone on a 5 v 5 (€60.00 + 10 × €0.45 = €64.50); the venue moves it to a 7 v 7 on Pitch 1 + 2 | Booker charged €41.80 (€40.00 + 4 × €0.45); total €106.30; venue gets €99.30 (€100.00 − 14 × €0.05) |
| F. As E, but the bank asks for 3-D Secure and the booker doesn't pay within 15 minutes | Nothing changes; the booking stays a 5 v 5 at its old time; the 7 v 7 slot is released |
| G. Booker paid for everyone on a 7 v 7 (€106.30); the venue moves it to a 5 v 5 | €40.00 back to the booker's card; the fee stays; venue gets €59.50 (€60.00 − 10 × €0.05) |
| H. A 5 v 5 where each player pays: the venue tries to move it to a 7 v 7 | Refused: «Αυτή η κράτηση μπορεί να μετακινηθεί μόνο στην ίδια μορφή» |
| I. After E, the booker cancels in window 2 (the difference paid 30 minutes ago) | €7.00 kept (14 × €0.50), €99.30 back: from the original €64.50 first, then the €41.80 |
| J. After E, the venue cancels | All €106.30 back; the venue owes Stripe's fee on both payments |

## Cancellations and refunds

**Replaced on 7 December for new bookings** by "Venue cancellation policy" above: the venue's cutoff, €0.50, and no credit on any cancellation. The rules below stay for bookings made before it, and for everything that section doesn't change.

**Booking v2 (20 November):** these rules apply per side. If side B cancels before kickoff, the opposition invite reopens and the 24-hour choice applies again (see "Booking modes").

A player who cancels in the first hour gets everything back. After that €1 is kept and the rest becomes venue credit, until 6 hours before kickoff, when refunds stop. **Agreed.** Credit can't be cashed out.

| A player cancels their own spot…                                  | Player gets back              | Venue gets                             | Futty keeps             | Stripe                               |
|-------------------------------------------------------------------|-------------------------------|----------------------------------------|-------------------------|--------------------------------------|
| Within 1 hour of paying (booked more than 6 hours before kickoff) | €6.45, the hold is cancelled  | €0                                     | €0                      | €0                                   |
| From 1 hour after paying until 6 hours before kickoff             | €5.45 as credit at that venue | Holds the €5.45 until it's spent there | €0.65 (€1 minus Stripe) | €0.35, paid when the money was taken |
| Less than 6 hours before kickoff                                  | Nothing                       | €5.95 (€6.00 less the venue's €0.05, when the game goes ahead) | €0.15 (€0.45 − €0.35 + €0.05) | €0.35                                |
| Booked less than 6 hours before kickoff, at any time              | Nothing (no free hour)        | €5.95 (€6.00 less the venue's €0.05, when the game goes ahead) | €0.15 (€0.45 − €0.35 + €0.05) | €0.35                                |

**Agreed rules around the table:**
- **Cancelling releases the spot**, and the remaining players are told so they can fill it.
- **A late cancellation whose spot gets filled:** before the venue cancellation policy, the venue kept both payments and the player who cancelled got nothing back. Since 8 December (new-policy bookings), the player who cancelled gets his share back minus the booking's fee once the new player has paid (see "A late canceller whose spot is filled" under "Venue cancellation policy"), so the venue is paid once.
- **The venue warns of bad conditions:** normal rules still apply. The warning exists so players can cancel before the 6-hour cutoff.
- **The venue cancels a booking:** every player gets their whole share back, by card refund (5–10 working days) or as venue credit, their choice.
  - Stripe's €0.35 per player is **taken off the venue's next payout**.
  - Futty earns nothing on that booking.
- **The booker can cancel their own spot only**, which leaves an empty spot and tells the team. Or they can cancel **the whole team**.

**Confirmed:**
- **The booker cancels the whole team (each pays own share):**
  - every other player gets their full share back, card or credit (their choice), because they didn't cancel;
  - the booker pays **€1 for every player who had paid**, as one extra charge. For example, 9 other players paid: the booker's own share follows the table above, plus a €9 charge.
- **The booker cancels a booking they paid for everyone:** in the middle window, €1 per player is kept (€10 on a 5 v 5). The rest becomes credit at that venue.
- **The whole team can be cancelled less than 6 hours before kickoff, but nobody gets money back, and the slot is released for others to book (agreed 7 Nov).** It's the same no-refund rule as every other late cancellation.
- **Decided 10 November (cancellations):**
  - **The booker's €1 charge counts only payments already taken.** When the booker cancels the whole team, they pay €1 for each other player whose payment (their share, or a cash player's €0.45 fee) was already taken. A payment that is only held is released, at no charge. For example, 10 players: 6 taken and 3 still held, so the booker pays 6 × €1 = **€6**.
  - **The €1 charge applies only when the team is cancelled more than 6 hours before kickoff.** Less than 6 hours before kickoff nobody gets money back, so there is no €1 charge. Inside the booker's own free hour the charge still applies: other players' payments that were taken count, held ones don't.
  - **Futty receives the €1 charge.**
  - **It is taken on-session when the booker confirms the cancellation, with the amount shown first:** "Cancelling the whole team costs €6: 6 players × €1".
    - If it fails, or needs 3-D Secure the booker doesn't complete, the cancellation still goes ahead.
    - The booker is notified once, and the charge is retried every 6 hours. Retries stop at the original kickoff.
    - Anything still unpaid becomes the booker's debt, owed to Futty (built in P4c).
  - **Card refund or credit:** when the booker or the venue cancels, a player whose payment was taken has **48 hours** to choose venue credit. With no choice, it goes back to their card.
  - **The venue cancels:** the venue owes Stripe's real fee on every payment that was taken, whether the player takes a card refund or credit, so Futty neither earns nor loses on that booking. Before staff confirm, the venue's cancel quote shows that amount: "Stripe's fees on these payments: €X.XX. This comes off your next payout." The server adds up the fee recorded for each card payment this cancel refunds or turns into credit, the same amount the cancel then records as owed. Nothing is shown when it is €0.
  - **€1 kept, the rest as credit, applies to whatever the share paid.** A Premium player's €6.00 gives €5.00 credit. A cash player's €0.45 fee is all kept, with no credit, because the pitch part was never paid. A 6 v 6 the booker paid for everyone (€65.40) keeps €12.00 (€1 × 12 players) and gives €53.40 credit.
  - **A share paid with credit is treated the same way:** the €1 is kept even from credit. A Premium share paid fully with €6.00 credit gives €5.00 credit back.
  - **A booker who paid for everyone can only cancel the whole booking,** not "my spot".
  - **A booker who cancels only their own spot in responsible mode stays responsible:** their guarantee hold is unchanged.
  - **Exactly 6 hours before kickoff is still the middle window,** as for the non-refundable rule: exactly 6 hours is not "less than 6 hours".
  - **Nothing can be cancelled once the game has started,** by anyone, the venue included.
  - **The venue can cancel up to kickoff,** and every player gets their full share back even less than 6 hours before kickoff.
  - **The venue cancels after a player cancelled late (decided 10 November):** a player who forfeited their share by cancelling less than 6 hours before kickoff gets it back too, card refund or credit, their choice within 48 hours, and the venue owes Stripe's fee on it. Futty's €1 from an earlier middle-window cancellation stays with Futty.
  - **Credit that paid for a share goes back to the credit it came from,** keeping its original expiry, in every case, the middle window included (decided 10 November). Only the card-paid part becomes new 12-month credit. In the middle window the €1 is kept from the card-paid part first, then from the credit. For example, on a €6.45 share, €5.00 credit + €1.45 by card: the €5.00 goes back with its old expiry and €0.45 becomes new credit. The card-or-credit choice covers only the card part.
  - **When credit comes back, the latest-expiring credit is returned first (decided 10 November),** so when part of the credit is kept (the €1), what's kept is the credit that expires soonest.
  - **A kept share whose card part is never taken** (the hold expired before it could be taken): the €1 applies only to what was actually paid, so in the middle window up to €1 of the credit that paid for it is kept and the rest goes back; less than 6 hours before kickoff it is all kept.
  - **Choosing credit turns the whole card payment into credit,** the service fee included (€6.45 gives €6.45 credit).
  - **Only payments taken by card count toward the booker's €1 charge.** A share paid entirely with credit doesn't count.
  - **The free hour of a share paid entirely with credit** is the 60 minutes after the player's card was saved.
  - **An unpaid share's open payment is cancelled when the player cancels,** so it can't be paid afterwards.
  - **A player who cancels can't rejoin the same booking** (one spot per player per booking). Letting them rejoin while the spot is still free is a follow-up after launch.
  - **Notifications:** the other players are told when a spot opens up or a game is cancelled (with what they get back and how to choose), and the booker is told if their €1 charge fails.
  - **A 3-D Secure the booker doesn't finish when cancelling isn't notified at once.** The first off-session retry is 6 hours later, and the booker is told if that fails.
  - **The venue's Stripe fee is the fee recorded when the payment was taken** (from its balance transaction).
- **Payouts (decided 7 November):** Stripe Connect with separate charges and transfers. Futty's Stripe account takes every payment; after collection each venue is sent its pitch money minus anything it owes (for example Stripe's fee on its own cancellations), so no money ever has to be pulled back from a venue.
  - **Money the venue took in person is never paid out (decided 13 November):** the ledger kinds `cash_received`, `counter_paid` and `debt_cash_received` (see "Venue dashboard") are left out of payouts by name, because the venue already holds that money.
  - **Decided 16 November (P4d):**
    - **One transfer per booking, once its money is final:** after its collection (each pays); when its collection would run, the match's end plus the collection delay (pay-all); once every Gipedo Pano settlement is done; once a cancelled booking's refunds and card-or-credit choices are done. The transfer is what the ledger says the venue earned on that booking (`venue_cents`) that no transfer has covered yet.
    - **What the venue owes comes off its next transfer** (for example Stripe's fee on its own cancellation, or Futty's part of a debt it settled in person). A venue whose balance is below zero is never charged: it shows on its Payouts screen as owed to Futty and waits for its next booking.
    - **Late money** on a booking already paid out (a debt paid by card, a late top-up) goes in a further transfer on the next run of the payout job.
    - **No transfer until the venue is live (signed) and has finished Stripe onboarding.** Its money waits and goes out on the first run after both. Stripe can't be in test mode for one venue and live for another: switching Stripe to live keys is a separate production step.
    - **Futty's available balance (PR #81 review):** transfers draw on Futty's available Stripe balance, and card money is pending in Stripe for days first. A shortage is waiting, not failure: pending payouts are sent oldest first while they fit in the available EUR balance; one that doesn't fit, or that Stripe refuses for lack of balance, waits for the next run with no attempt counted and no alert. The Payouts screen says the money is waiting for card payments to clear in Stripe. The daily check reports the total waiting and the oldest waiting payout.
    - **Test data at the switch to live keys (PR #81 review):** each venue's Stripe account records its mode (test or live). An account from the other mode is never paid, and onboarding creates a new account in the current mode. **Payouts start at a venue only from its `payouts_from`** (set by Panos when the venue goes live on live keys; nothing while it is empty). Bookings created before it never transfer and are never reported missing; the Payouts screen shows them as "before Futty payouts".
    - **Bank payouts** from the venue's Stripe account follow Stripe's default schedule; the venue sees them in its Stripe Express dashboard, linked from the Payouts screen.
    - **A daily check** alerts the founders to any booking whose books don't balance, and to money that was due before the last payout run that no transfer covered.
- **Credit sits with the venue.** Futty sends the venue its credit money at the next payout and keeps a record of each player's credit there. The decisions doc (#16) still asks for legal advice on this before real money flows.
  - **In the ledger (decided 10 November):** credit money is the venue's from the moment the credit is issued, so it is paid out at the next payout as usual. When a player chooses credit, Futty's service fee goes to the venue with it. Spending, returning or expiring credit later moves no new money to the venue; the ledger only records the change in credit the venue holds. Every booking still balances: venue + Futty + Stripe + refunds = what was taken.

## Short games, top-ups and 6 v 6

If fewer players join than the booking is for, the players who joined split the full pitch price, charged as a top-up after the match. **Agreed.**

**Example:** a 5 v 5 played 4 v 4 = €60 ÷ 8 = €7.50 + €0.45 = **€7.95 each**, so each player gets a **€1.50 top-up**.
- **6 hours before kickoff:** everyone in the booking gets "You're 8 of 10. If nobody else joins, each player pays €1.50 extra after the match." The notice has the buttons to request a player.
- **2 hours after the match**, top-ups are charged to each player's saved card. Someone who joins at the last minute just makes the top-up smaller, with no refunds.
- **Futty absorbs Stripe's fee on top-ups.** That's about €0.27 on €1.50, leaving Futty about €0.18 per player in that game.
- **Cash players' amount goes up** on the venue dashboard: €7.50 instead of €6.00.
- **A cash player already ticked as paid is topped up by card like everyone else (decided 16 November).** They saved a card when joining, so the difference between their pitch part and the cash they paid is charged to it with the other top-ups, with no extra fee. A failed top-up takes the normal path: the booker's hold covers it (responsible mode) or it becomes the player's debt (just my spot). This applies to every short game and to a switch to fewer players. For example, a 5 v 5 played by 9 = €60 ÷ 9 = €6.66 (the booker €6.72): a ticked cash player who paid €6.00 gets a **€0.66 top-up**. A cash player who paid by card in the app after the match already paid what was due then and owes nothing more.
- **A failed top-up:** the player is asked to pay in the app. If they don't, the booker's hold covers it (responsible mode) or it becomes the player's debt (just my spot).
- **Booker pays for everyone:** there are no top-ups, because the booker already paid the full pitch price.
- **Confirmed:** "joined" means everyone who holds a spot in the booking, not who turns up. A no-show still owes their share; a venue-provided player counts as an empty spot.
- **Leftover cents when the booker gave up their spot (decided 10 November):** they go on the share of the first player who joined.
- **A late cancellation's kept money counts toward the pitch price (decided 10 November).** The players who joined pay only what's still missing. For example, 10 players, one cancels less than 6 hours before kickoff and nobody takes the spot: their €6.00 pitch part is kept, so the other 9 owe only the remaining €54 and nobody gets a top-up. The joined players never pay less than their normal share, so under the old policy a late-cancelled spot that gets filled still pays the venue twice (above). Under the venue cancellation policy (8 December) the late canceller gets their share back less the booking's fee once a new player has paid for the spot, and only when that makes nobody pay more (Panos, 9 December), so the venue is paid once (see "A late canceller whose spot is filled").

### 6 v 6 on a 5-a-side pitch
- A venue with a real 6-a-side pitch (English School Central Park) lists it as its own pitch type with its own price. Nothing below applies to it.
- A venue that allows it (Nuevo Campo) turns on **"Allow 6 v 6 on 5-a-side pitches"** in its dashboard. Only then does the booking form show **Players per side: 5 v 5 / 6 v 6**.
- 6 v 6 splits the same €60 between 12 players: **€5.45 each**, or €65.40 when the booker pays for everyone.
- A 6 v 6 game where only 10 players join becomes €6.45 each, through the normal top-up.

**Switching after booking (agreed):** allowed until 6 hours before kickoff.
- **5 v 5 → 6 v 6:** each player who paid €6.45 gets **€1.00 as venue credit**, which costs nothing in Stripe. The booking now has 12 spots.
- **6 v 6 → 5 v 5:** allowed only while 10 or fewer players have joined. Each player then owes €1.00 more, charged with the after-match top-ups.
- **Confirmed:** only the booker can switch, and every player is notified. When the booker paid for everyone, switching moves no money: the fee stays as it was at booking.
- **Decided 16 November (switching):**
  - **The €1.00 is the difference in each player's pitch part** (pitch price ÷ 10 minus pitch price ÷ 12), computed from the booking's price, not a fixed amount. The booker carries the leftover cents, as when paying; when the booker gave up their spot, the first player who joined carries them, as in collection. For example, a €55 pitch: €5.50 → €4.58 is €0.92 credit, and the booker's €5.50 → €4.62 is €0.88.
  - **A share that's held but not yet taken** gets its credit when it is taken. A payment started at the old price that lands after the switch is treated the same way.
  - **A share paid with credit:** the €1.00 goes back to the credit that paid for it first (latest-expiring first, keeping its expiry), as in cancellations; only a card-paid part becomes new 12-month credit.
  - **A cash player not yet ticked as paid** gets no credit: the cash they owe drops from €6.00 to €5.00. A cash player already ticked as paid is treated like a card payment: €1.00 credit.
  - **Premium players** get the pitch-part difference too.
  - **Cancelling after a 5 v 5 → 6 v 6 switch** works from what's left after the credit: the venue cancels, €5.45 goes back to the card and the €1.00 credit stays; the player cancels in the middle window, €4.45 credit; the player cancels late, €5.00 counts toward the pitch price.
  - **A booker who paid for everyone and cancels after a switch** keeps €1 per player counted on the number of players they paid for at booking, since switching never changes what they paid.
  - **One switch per booking,** either direction. A second switch is refused, so credit can't be issued and spent before the top-up is collected.
  - **6 v 6 only on 5-a-side pitches:** a 5 v 5 booked on a bigger pitch can't switch to 6 v 6. Gipedo Pano bookings can't switch.
  - **La Rouleta never switches (Panos, 11 December):** a La Rouleta is 4 teams on two pitches of the same format (see "La Rouleta quick tournaments"), so neither 5 v 5 ↔ 6 v 6 nor 7 v 7 → 5 v 5 applies. The booking page shows no switch, and the server refuses one (`not_switchable`) even when asked directly.
  - **Exactly 6 hours before kickoff is still allowed,** as for cancellations.
  - **6 v 6 → 5 v 5 with a cash player already ticked as paid (decided 16 November):** they are topped up by card like a card player, €1.00 on a €60 pitch (€5.00 paid in cash, €6.00 due), with the normal failed top-up path (see Short games).

### 7 v 7 → 5 v 5 (decided by Panos, 7 and 8 December)
A 7-a-side game is played on two 5-a-side pitches combined (a venue combination, "Pitch 1 + 2"); a 5 v 5 needs one. So switching frees a pitch and changes the price.
- **Who and when:** only the booker on a whole-pitch booking (either captain on a half pitch, below), until 6 hours before kickoff (app_rules' 6 hours, not the venue's cutoff), once per booking, and every player is told.
- **Only on a combination (Panos, 8 December):** a 7 v 7 on a single 7-a-side pitch can't switch.
- **The pitches (Panos, 8 December):** the game keeps the first pitch of the combination (e.g. Pitch 1); the other becomes free to book at once, and the venue's staff are told.
- **The price (Panos, 8 December):** the booking now costs the venue's 5-a-side price for that slot, split between the players still in the booking. Each player whose new part is lower gets the difference back to the card (a credit-paid part to its credit, ticked cash handed back by the venue); a part that is higher is charged with the after-match top-ups. The service fee per player doesn't change. Leftover cents go on the booker's share, as when paying.
- **The extra players:** the booker marks each player above 10 Remove or Bench, and they sort it out between them. A removed player gets a **full refund** (card; credit back to its credit; ticked cash handed back), with Futty bearing Stripe's fee. A benched player stays in the booking and pays an equal share.
- **The booker paid for everyone:** no money moves for removed players; their spots just go (as for 6 v 6). The pitch-price difference goes back to the booker's card.
- **Bookings made before the venue cancellation policy:** a removed player still gets a full refund to the card.
- **Example** (illustrative prices: 7-a-side €100 on Pitch 1 + 2, 5-a-side €60): 14 players paid €7.14 each (the booker €7.18), so the booker marks 4. All 4 removed: 10 players at €6.00, so each gets €1.14 back (the booker €1.18), and the 4 removed get everything back. 2 benched and 2 removed: 12 players at €5.00, €2.14 back each (the booker €2.18). 1 benched and 3 removed: 11 players. Pitch 2 is free from the moment of the switch.
- **Half-pitch bookings (two teams, each paying half; Panos, 8 December).** Today a half-pitch booking can't switch at all; 7 v 7 → 5 v 5 becomes possible:
  - **Who:** either captain, once both teams have joined, until 6 hours before kickoff, once per booking. The captain whose team has more than 5 switches when the other team has 5 or fewer, and marks his own extra players Bench or Remove as above. Both teams are told.
  - **Money:** each team pays half of the venue's 5-a-side price, split between its own players left (5, or more with benched players; leftover cents on the captain's share). With a €60 5-a-side price: €30 a team, €6.00 each with 5. Differences go back to the card or are topped up after the match as above.
  - **A short team (Panos, 8 December):** a half-pitch share is priced at the side's half ÷ 7, so a short side's gap is topped up after the match. A team of 5 on a €70.00 7-a-side paid €5.00 each and would top up €2.00 each; after the switch it tops up €1.00 each to €6.00, and nothing goes back to its cards.
  - **"Pay the whole pitch and play" (Panos, 8 December):** after "Pay the whole pitch and play" the booking can't switch: one team holds both halves.
  - **Refused (P2b):** before team B joins, less than 6 hours before kickoff, a second time, by the captain whose team has 5 or fewer while the other has more, when both teams have more than 5, marking the other team's player (or the captain himself), Losers pay and Gipedo Pano, and a 7 v 7 on a single 7-a-side pitch.

**Worked examples (P2b, half pitch).** 7-a-side €70.00 on Pitch 1 + 2 (€35.00 a team), 5-a-side €60.00 (€30.00 a team); team A 7 players and team B 5, each paid €5.00 + €0.45 (a share is the side's half ÷ 7). Each one is a test in `supabase/tests/pay-switching-7-half-pitch.test.sql`, which also checks the booking balances in the daily money check and that Pitch 2 can be booked at once.

| Case | Team A after the switch | Team B after the switch | Removed players get back | Venue's payout (5-a-side price − €0.05 × players left) |
| :---- | :---- | :---- | :---- | :---- |
| A's captain removes 2 | 5 at €6.00: each tops up €1.00 after the match | 5 at €6.00: each tops up €1.00 after the match (instead of €2.00) | €5.45 each (a Premium player €5.00) | €60.00 − 10 × €0.05 = €59.50 |
| A benches 1 and removes 1 | 6 at €5.00: no change | €1.00 top-up each | €5.45 | €59.45 |
| A benches 2 | 7 at €4.28, the captain €4.32: €0.72 back to each card (the captain €0.68) | €1.00 top-up each | — | €59.40 |
| Both teams 5: either captain switches, nothing to mark | 5 at €6.00: €1.00 top-up each | 5 at €6.00: €1.00 top-up each | — | €59.50 |
| A's captain paid for everyone (€35.00), removes 2 | €5.00 back to the captain's card | €1.00 top-up each | nothing (their spots just go) | €59.50 |
| B's captain paid for everyone (7 places, €35.00); A's captain removes 2 | 5 at €6.00: €1.00 top-up each | €5.00 back to B's captain's card; nothing for B's players | €5.45 | €59.50 |
| 5-a-side €45.55; A's captain removes 2 | €22.77 for 5: €4.55 each, the captain €4.57 (€0.45 back each, the captain €0.43) | the same | €5.45 | €45.55 − 10 × €0.05 = €45.05 (Futty absorbs the odd cent) |

**Worked examples (P2, whole pitch).** 7-a-side €100.00 on Pitch 1 + 2, 5-a-side €60.00; 14 players paid €7.14 + €0.45 each (the booker €7.18 + €0.45). Each one is a test in `supabase/tests/pay-switching-6-seven-to-five.test.sql`, which also checks the booking balances in the daily money check and that Pitch 2 can be booked at once.

| The booker marks | Players left | New part each (booker) | Back to each card (booker) | Each removed player gets back | Venue's payout (5-a-side price − €0.05 × players left) |
| :---- | :---- | :---- | :---- | :---- | :---- |
| 4 removed | 10 | €6.00 (€6.00) | €1.14 (€1.18) | €7.59 (a Premium player €7.14) | €59.50 |
| 2 benched, 2 removed | 12 | €5.00 (€5.00) | €2.14 (€2.18) | €7.59 | €59.40 |
| 1 benched, 3 removed | 11 | €5.45 (€5.50) | €1.69 (€1.68) | €7.59 | €59.45 |
| The booker paid for everyone, 4 removed | 10 | — | €40.00 to the booker | nothing (their spots just go) | €59.50 |

## La Rouleta quick tournaments (decided by Panos, 7 December)
The name is "La Rouleta" (Panos, 7 December; first called Americano).
- **What:** 4 teams, 2 hours, on **two pitches side by side** of the same format. Three rounds of 30 minutes (each team plays every other team once), then 30 minutes for the **final** (1st v 2nd, pitch 1) and the **third-place game** (3rd v 4th, pitch 2). Every team plays 4 games.
- **Points and tie-breaks:** as in any league.
- **Price (corrected by Panos, 9 December):** like any booking. Each team pays half a pitch for each of its 4 games of 30 minutes, so the 4 teams together pay both pitches for 2 hours. On a €60-an-hour 5-a-side: €15 a game, **€60 a team**, and the venue gets €240 (2 pitches × 2 hours × €60). The earlier example of €6.45 each was wrong.
  - **Each player** pays an equal part of the team's amount, with no service fee as every player is Premium: 5 players, **€12.00 each**.
  - **Subs (Panos, 9 December):** a team can have more than 5 players; the team's amount is split between all of them (6 players: €10.00 each). Leftover cents go on the captain's share, as when paying.
- **Public or private,** like any booking, and it follows the venue's cancellation policy.
- **No format switch (Panos, 11 December):** a La Rouleta can never switch format (no 5 v 5 ↔ 6 v 6, no 7 v 7 → 5 v 5): every team plays on two pitches of the same format. See "Switching after booking".
- **Premium only (Panos, 7 December):** only Futty Premium players (Premium or Premium Plus) can book La Rouleta or join one, as for leagues and tournaments. The server checks every player when they book or join; a Basic player is offered Go Premium. Android players can't buy Premium yet (N5), so they can't take part until then.
- **Teams (Panos, 8 December):** each of the 4 teams is a Futty team with a captain, and every player in it has the app (a Futty account) and Premium.
- **Sign-up deadline (Panos, 8 December):** sign-ups close **24 hours before kickoff**, so it is never after a venue's cutoff. With fewer than 4 teams then, the La Rouleta is cancelled and everyone gets everything back (held money released, taken money refunded to the card or credit it came from, as a free cancel). Who carries Stripe's fee on money already taken is not decided yet; P4a should hold payments until the La Rouleta is confirmed where it can.
- **Warning 30 minutes before the deadline (Panos, 8 December):** at 24 hours 30 minutes before kickoff, if teams are still missing, every player already signed up gets a notification that the La Rouleta still needs N teams and will be cancelled at 24 hours unless they join, with the option to cancel now. A captain who cancels his team then gets everything back for the whole team, as at the deadline.
- **A single player cancelling (Panos, 8 December):** a player can cancel his own spot at any time, under the venue's cancellation policy like any other booking (free hour, €0.50 until the cutoff, nothing after). His team stays in and the captain can fill the spot. Only a captain can cancel the whole team, and only the warning above makes that free.
- **The games (Panos, 8 December):**
  - A drawn final or third-place game goes to penalties: 3 each, then sudden death, entered with the score, as tournament knockouts.
  - Teams level after round 3: the league order (points, goal difference, goals scored, head-to-head, then team name).
  - Both captains enter scores as usual. A score counts for filling the finals as soon as either captain enters it; until all 6 group scores are in, the page shows "Waiting for scores". A later dispute can change the stats, not who played the final.
  - **Which score counts (Panos, 9 December):** each group game uses its confirmed score if it has one, otherwise the first score entered, whichever captain entered it. Once all 6 have one, the finals are filled and never change, and the table that decided them stays as it was; a later different score or dispute changes only levels, rankings and stats.
  - **A missing score (Panos, 9 December):** at the finals' start (kickoff + 1 hour 30), a group game still without a score counts as 0–0, and the finals fill from the table. The 0–0 is used only for the table and the finals, not written as the game's result: captains can still enter the real score afterwards for stats, and the finalists don't change. Opening the La Rouleta page from the finals' start fills them at once (for anyone who can see it); the 15-minute match job fills them otherwise.
  - Results count for levels, rankings and stats.
  - Premium is checked only when a player books or joins: no grace period or drop-off, as it is one game already paid for.
- **Booking and money (P4a, decided by Panos, 9 December):**
  - **The two pitches:** any two open pitches at the venue that each host the format, free together for the 2 hours, chosen by the booker; both are booked in one step or neither is.
  - **Price:** the venue's hourly price × 2 pitches × 2 hours (€240.00 on a €60-an-hour 5-a-side); each team pays a quarter (€60.00). Every player is Premium, so there is **no service fee** on his own spot: 5 players pay **€12.00** each, 6 pay **€10.00**, 7 pay **€8.57** (leftover cents on the captain: €8.58). The venue's €0.05 per player applies as on any booking: the venue gets €240.00 less €1.00 for 20 players (€239.00).
  - **A team counts** as one of the 4 once its captain has joined and his card is saved and checked (within the usual 15 minutes, or his slot lapses). The fifth team is refused. Only members of that Futty team can join its slot, up to the team's roster size. **Panos, 11 December:** a Premium player who isn't a member can also join through the team's public post (below), up to the format size.
  - **Cards are saved, not held, when players join.** Each card is held for the player's share (the team's amount ÷ the format size, €12.00) from **7 days before kickoff**, or at once if that has passed; a card that says no is tried again every 6 hours and the player is told once. A card still not held at the 24-hour deadline: his spot is released (no money taken), his captain is told, and the team still counts.
  - **The split is fixed at confirmation** (24 hours before kickoff, with 4 teams): the team's amount ÷ its players then, leftover cents on the captain; that much is taken from each hold and the rest released. A player who fills a released or cancelled spot after that pays the share of the player he replaces; nobody else's share changes.
  - **A team below the format size** at confirmation splits its amount between its players (4 players: €15.00 each); each player's gap over his hold (€3.00) is topped up after the match, like any short game, with his captain's guarantee behind it.
  - **The captain's guarantee** is the team's amount (€60.00), held 72 hours before kickoff as on any booking. A spot cancelled after confirmation that nobody fills: the split stays fixed and the guarantee covers the empty share after the match, as an unpaid spot on "pay for myself".
  - **A single player cancelling in window 2 before his card is held:** €0.50 is charged to his saved card (retried every 6 hours, a debt to Futty at kickoff). Once it is held, the €0.50 is taken from the hold and the rest released.
  - **Cancelled for missing teams:** every hold is released and every €0.50 still due is cancelled; a €0.50 already taken from a player who cancelled his own spot earlier stays, as that cancel was his own.
  - **When a captain joins** the app tells him "Your team pays €60.00 for the La Rouleta, split between its players. With fewer than 5, each pays more after the match." (the server gives the amounts).
  - **No whole-team cancel after confirmation (Panos, 9 December):** once the La Rouleta is confirmed, a captain can't cancel his whole team (the server refuses with `team_cancel_closed`). Each player can still cancel his own spot under the venue's policy; a spot nobody fills is covered by the captain's guarantee after the match. The venue gets its full amount and the games go ahead with 4 teams.

- **Teams, posts and the booking page (Panos, 11 December):**
  - **One team per player:** a player can be in only one team in a La Rouleta; the server refuses a second join (`already_in_la_rouleta`).
  - **A public post per team:** a captain whose team is short can make a public post for his team's missing places, counted by the server (the team's places, never the booking's 20); any other post on a La Rouleta is refused (`la_rouleta_team_post_only`). Only Premium players can join from it (the same check as the rest of La Rouleta; a Basic player gets Go Premium). They join at once, play for that team in this La Rouleta only, are not added to the Futty team itself, and pay the team's per-player share like any teammate: before confirmation the share per place that is held (€12.00), after it the share of the player they replace. The post's price is that amount.
  - **Up to the format size:** a team takes joiners from its post only up to the format size (5 on a 5-a-side). Subs still come only from the team's own members, up to its roster size.
  - **The booking page** counts teams ("1 of 4 teams", then each team with its players), not places. The ordinary invites (invite a player, invite all friends, invite a team) are hidden; in their place, a link to the La Rouleta page, where the booker invites teams while places are free. Each captain finds players for his own team there.
  - **Cancel team:** hidden once the La Rouleta is confirmed (`team_cancel_closed`), with one line that the team can no longer be cancelled. Before then it stays as above (captain only).

## Cash, debt and venue credit

Debt and credit are between the player and the venue, and the venue manages them in its dashboard. Futty records them and enforces the rules. **Agreed.**

### Cash at the venue
- **Booking v2 (20 November; answered 23 November):** cash is offered on a whole-pitch booking only, as a "Pay the pitch in cash" switch. It works per player, as today: each player pays the €0.45 service fee in the app and their pitch part in cash at the venue, and unticked cash is taken from the booker's guarantee 2 hours after the match. The rules below are today's, and still apply to bookings made before Booking v2.
- A player who picks cash still **pays the €0.45 service fee by card** when joining.
- The venue dashboard lists every player in each booking with their payment choice and status: *paid in app*, *cash – not yet paid*, *cash – paid*. Staff tick cash players as they pay in person.
- After the match, an unticked cash player gets: **"Pay €6.00 by card now, or remain in debt to \[venue\]."**
  - **Decided 10 November:** that wording is for just-my-spot mode. When the booker is responsible, it's **"Pay €6.00 by card now, or \[booker name\] will be charged for your spot."**
- Unpaid at collection time (2 hours after the match): the booker's hold pays (responsible mode) and the player settles with the booker outside the app. Otherwise the player goes into debt to the venue (just my spot).

### Debt
- **A player in debt to any venue can't book, join a booking or choose cash anywhere on Futty** until it's cleared. Paying off the debt is always allowed.
- Debt is cleared by paying it in the app by card, or by the venue marking it settled in its dashboard.
  - **Decided 10 November:** when the venue marks settled a debt that includes Futty's service fee (for example €6.45 = €6.00 pitch + €0.45 fee), the player's debt is fully cleared and Futty's part is owed by the venue: it comes off the venue's next payout.
- The player sees how much they owe and to which venue. The venue sees everyone who owes it.
- **Decided 10 November:** a debt can be owed to a venue or to Futty (for example the booker's unpaid €1-per-player charge for cancelling the whole team). Both block booking everywhere on Futty, and both are paid with "Pay what I owe".
- **Confirmed:** paying a debt adds no new fee. Futty absorbs Stripe's cost, about €0.34 on €6.00, because the fee was already paid at booking.
- **Confirmed:** a cash player who cancels follows the normal timings, but only the €0.45 fee is at stake: the hold is cancelled in the first hour; after that the fee is kept.

### Deleting an account (decided 19 November)
A player can delete their account from Settings, except while either of these is true. The server checks them in this order, before anything is deleted (and, for a Sign in with Apple account, before Apple is asked to revoke anything):
1. **Upcoming games:** a card hold or charge on an upcoming game, or an upcoming app booking they made (not a walk-in they added as venue staff, nor an owner's training block). The app shows the message with a button to My bookings.
2. **Money owed:** any unsettled debt, to a venue or to Futty (see "Debt"; a failed payment that is still owed is one of these debts). The message is "You owe €X.XX. Pay it from Payments, then try again.", with the server's total of those debts in cents, the same total the Payments "You owe" screen shows. The app shows it with a button to Payments.

### Venue credit
- Credit comes from cancelling in the middle window, a venue cancellation (if the player chooses credit), or a 5 v 5 → 6 v 6 switch.
- **It can only be spent at the venue that issued it and can't be cashed out**, like Playtomic's club wallets.
- ~~Credit pays the pitch part of a share with no service fee. A shortfall is paid by card plus €0.80.~~ **Replaced 2 December** (below).
- The venue dashboard shows each player's credit with that venue.
- **Expiry:** credit expires 12 months after it's issued (agreed 7 Nov), subject to the legal advice in decisions doc \#16.
- **Decided 10 November (credit):**
  - Credit is used only with a card payment, never with cash.
  - **The booker paying for everyone can pay with credit too.** ~~If credit covers the whole pitch price, no service fee is charged. Otherwise the card pays the rest plus the normal €0.55 per player (a Premium booker's own spot stays fee-free). For example, €50 credit on a €60 pitch: €10.00 + €5.50 = **€15.50** by card.~~ **Replaced 2 December:** credit pays the per-player fee too (a Premium booker's own spot stays fee-free). €50 credit on a €60 pitch: €50.00 credit + **€14.50** by card; credit of **€64.50** or more pays it all (a Premium booker: €64.05; amounts at the €0.45 fee of 4 December).
  - A Premium player paying a shortfall pays no service fee. **(2 December:** the card still pays at least €0.50: €5.90 credit on a €6.00 share is €5.50 credit + **€0.50** by card.**)**
  - ~~When credit covers the whole pitch part, nothing is charged and the player's card is saved instead (every player paying in the app saves a card).~~ **Replaced 2 December:** when credit covers the whole share, its fee included (**€6.45**; €6.00 for a Premium player), nothing is charged and the player's card is saved instead (every player paying in the app saves a card).
  - **Credit set aside for a payment that's never finished goes back:** when that payment is cancelled, when the booking expires, or when it isn't completed within 15 minutes. A player's credit never stays locked.
  - **A payment undone after it was held (decided 10 November):** when the payment is cancelled at Stripe just as the player confirmed it, the hold is undone, the credit comes back and the player is asked to pay again. If it was the booker's payment, the booking goes back to waiting for payment with a new 15-minute payment window from that moment, and the booker is told to pay again within it. If they don't, the booking is cancelled and its pitches released, as for any unpaid booking.
  - **Only the 15-minute release can reopen a booking (decided 10 November).** Undoing a payment as above, and reopening the booking, happens only when Futty cancelled the payment because it wasn't finished within 15 minutes. Any other cancellation of a held payment, such as a hold expiring after 7 days or a cancel in the Stripe dashboard, never reopens or cancels a confirmed booking: the money for that share is released or returned (credit goes back as above), the booking stays as it is, and the founders get an admin alert. The same whether the share was paid by card, credit or both.
    - **Telling the player (decided 10 November):** if the game hasn't kicked off yet, the player gets a payment-due notification that opens the payment screen: "Your payment for [venue, day, time] didn't go through. Pay €X to keep your spot." €X is what the share costs now, priced without the credit, which has gone back. From kickoff on, the player isn't notified: collection handles it.
  - **Nobody is asked to pay again on a cancelled booking (decided 10 November).** A held payment on a booking that's already cancelled is released with the booking, and its credit comes back; the player isn't told to pay again.
  - **Expired credit stays with the venue.** The expiry check runs with the payment jobs, not once a day: it only ever expires credit past its date, once.
  - **A share paid entirely with credit is judged non-refundable when the card is saved,** as a card payment is when it's held: saved less than 6 hours before kickoff, the player must have accepted the "This booking is non-refundable" notice, otherwise nothing is used and they're asked to pay again.
- **Legal check before real money:** the terms must spell out the debt block across all venues and the credit rules.

### Credit pays the service fee; adding credit (decided by Panos, 2 December)
Replaces "Credit pays the pitch part with no service fee" and the credit bullets of 10 November that follow from it (the booker's €0.55 per player, a Premium shortfall, credit covering the whole pitch part). Everything else about credit stays.

- **Paying with credit costs the same as paying by card.** Credit pays the share **and its service fee**: €0.45 per share, €0.45 per player when the booker pays for everyone, nothing for a Premium player. It applies to all credit, bought or from a cancellation or a switch.
  - **Example:** €20.00 credit, a €6.45 share: €6.45 comes off the credit, **€13.55** is left.
  - **A shortfall:** the card pays the rest of the same total, with no second fee. €5.00 credit on a €6.45 share: €5.00 credit + **€1.45** by card.
  - **The booker paying for everyone:** €50 credit on a €60 pitch (€60 + €4.50 = €64.50): €50.00 credit + **€14.50** by card. Credit of €64.50 or more pays it all.
  - **The card pays at least €0.50** (Stripe's minimum; decided by Panos, 2 December): as much credit is used as leaves €0.50 for the card, unless credit pays it all. €6.50 credit on a €6.45 share: €5.95 credit + **€0.50** by card, and **€0.55** credit stays. The same for a Premium shortfall (€5.90 credit on €6.00: €5.50 + €0.50). The €0.50 is in `app_rules`.
  - **Which part is the fee (decided by Panos, 2 December):** credit pays the pitch part first, the card pays the fee first. So the fee part paid from credit is whatever credit pays above the pitch part. On a €6.45 share (€6.00 + €0.45): €5.00 credit + €1.45 card → none (the card paid the €0.45); €5.95 credit + €0.50 card → none (credit paid only pitch); €6.45 all from credit → **€0.45**.
  - **Futty's fee out of credit:** credit money is the venue's from the moment it's issued (10 November), so the fee part of a credit payment is Futty's money held by the venue. The ledger records it with its reason and it comes off the venue's next payout. Every booking still balances.
    - **When the credit goes back (decided by Panos, 2 December),** whatever the reason (the free hour, a payment undone or released after 15 minutes, the venue cancelling, a refund-or-credit choice), the fee part goes back with it and what the venue owed for it is cancelled.
    - **Middle window:** the owed fee is cancelled and the €1 is kept as today, so for a share paid fully with credit the venue owes Futty exactly **€1** in total.
    - **Less than 6 hours before kickoff:** nothing comes back and the venue still owes the fee part.
    - **A 5 v 5 → 6 v 6 switch** gives the €1.00 of pitch back to the credit; the share still paid its fee, so the venue still owes it.
- **Adding credit.** A player can buy credit at a venue, from Payments (Add credit) or the venue's page.
  - **Per venue only**, like the rest of credit: spent only at that venue, never cashed out.
  - **Amounts:** €10, €20, €50 or €100, or another amount from **€10 to €200** (decided by Panos, 2 December).
  - **No service fee when adding.** The fee is paid when the credit is spent (above), so it is never charged twice.
  - **Stripe's fee on the purchase is the venue's**, as when a venue cancels: the venue gets the credit money at its next payout minus Stripe's real fee on that payment (about €1.00 on €50 with a standard EEA card). The venue's Payouts screen shows it.
  - Card, Apple Pay or Google Pay; no cash; no Premium discount.
  - **Expiry:** 12 months after it's bought, like all credit.
  - **Off for real money until the legal check** (decisions doc #16): the terms, and whether unused bought credit must be refundable under EU consumer law, are checked by the lawyer before buying credit is switched on in production.
- **Seeing your money (Payments).** The player sees their total credit and the credit at each venue with its expiry, and one activity list of every movement: shares paid, top-ups after a short game, credit added, spent, returned or expired, and debts paid. A booking shows what the player paid for it in total (for example a €6.45 share + a €54.00 top-up = €60.45).

### Refunds and disputes on bought credit (decided by Panos, 7 December)
Closes the gap R7b left (a refund or dispute of a credit purchase only raised an admin alert) before buying credit is switched on. Whether unused bought credit must be refundable by law is still the lawyer's (above).

1. **A refund** (Stripe's `charge.refunded` on a credit purchase, full or partial; Futty refunds in the Stripe dashboard). Stripe sends the total refunded so far: only what is new since the last refund applied is applied, so a repeated or out-of-order event never takes credit back twice.
   - **Only unspent credit is taken back:** the purchase's credit loses the new refunded amount, up to what is left of it. Credit set aside for a payment still in progress counts as spent.
   - **More than what's left:** what's left is taken back, and the founders get an admin alert with the amount that couldn't be taken back. Nothing else happens automatically for it: the founders settle it by hand. The ledger records the real Stripe refund; the part not taken back is on Futty's side, marked not recovered, until then.
2. **The venue pays back what was taken back.** It was paid the purchase at its payout, less Stripe's fee (the venue's). What decision 1 took back is owed by the venue, with its own reason, and comes off its next payout like any venue payable. Stripe doesn't return its fee on the original purchase, so the fee stays the venue's. If the purchase hasn't been paid out yet, the payout still to come is reduced instead: credit taken back is never paid out. A purchase counts as paid out once its payout is made, even while it waits to be sent.
   - **A full refund before the payout:** the purchase's payout is €0.00 with no transfer, and Stripe's fee is owed from the venue's next payout, with its own reason, so the venue ends at −€1.00 as when paid out.
3. **A dispute opens** (`charge.dispute.created`): the unspent part of the purchase's credit is frozen. Frozen credit can't be spent anywhere and doesn't expire while frozen. Credit set aside for a payment in progress stays set aside; if it comes back, it comes back frozen. The player's Payments shows it with an "on hold" pill, outside the spendable total.
4. **A dispute ends** (`charge.dispute.closed`):
   - **won by Futty:** the credit is unfrozen, as it was, and its expiry moves later by exactly the time it was frozen;
   - **lost:** handled as a refund of the disputed amount (decisions 1 and 2), and Stripe's dispute fee (from the dispute's balance transactions, never a typed amount) is also owed by the venue, with its own reason, from its next payout.
5. **Ledger:** every step is a ledger row with its reason, and the purchase still balances: what the player paid = credit spent + credit taken back + credit expired + credit still held; the venue's side = what it was paid − what it owes back − the dispute fee if lost.
6. **Notices,** through the usual notification and push path, the server writing the amounts. Each is sent once per Stripe event; a repeated or out-of-order event sends nothing new. All six are always sent. The amount is what was actually taken back (example C: €20.00 to the player and to the staff); when nothing can be taken back, nobody is told: only the admin alert.
   - The player:
     - a refund: "€20.00 of your credit at [venue] was refunded to your card."
     - a dispute opens: "€40.00 of your credit at [venue] is on hold while your bank reviews a payment."
     - won: "Your €40.00 credit at [venue] can be used again."
     - lost: "€40.00 of your credit at [venue] was removed after your bank's decision."
   - The venue's staff:
     - a refund: "A €20.00 credit purchase was refunded. It comes off your next payout."
     - lost: "A €50.00 credit purchase was lost in a card dispute. €40.00 and Stripe's €20.00 fee come off your next payout."
   - The venue's Payouts screen shows each amount owed back with its reason.

**Worked examples** (Stripe's fee on a €50.00 purchase is €1.00):
- **A.** €50.00 bought, nothing spent, fully refunded after the payout: **€0.00** credit left; the venue owes **€50.00** from its next payout; across purchase and refund the venue is **−€1.00** (Stripe's fee). The player is told €50.00 was refunded; the staff get the refund notice for €50.00.
- **B.** €50.00 bought, nothing spent, €20.00 refunded: **€30.00** left; the venue owes **€20.00**.
- **C.** €50.00 bought, €30.00 spent, €50.00 refunded: **€20.00** taken back, €0.00 left; the venue owes **€20.00**; an admin alert for **€30.00** not taken back (on Futty's side, not recovered); the player's and the staff's notices say €20.00.
- **D.** The same refund event twice, then an older one: nothing changes and nothing new is sent after the first.
- **E.** €50.00 bought, €10.00 spent, a dispute opens: **€40.00** frozen (it can't pay a share), the on-hold notice for €40.00. Won after 10 days: €40.00 can be spent again, its expiry **10 days** later, the released notice. Lost with a €20.00 dispute fee: **€40.00** taken back, the venue owes **€40.00 + €20.00**, the player is told €40.00 was removed and the staff get the dispute-lost notice.
- **F.** Refunded before the purchase's payout: €20.00 refunded, the payout is **€29.00**, nothing owed; fully refunded, the payout is **€0.00** (no transfer) and **€1.00** is owed from the next payout, so the venue ends at −€1.00 as in A.

### Card disputes on every other payment (decided by Panos, 16 December)
Closes release-checklist section 10. Bought credit keeps its own rule (above): there the venue pays back a lost dispute, because credit money is the venue's from the moment it's bought. For every other card payment Futty takes (a share, a booking paid for everyone, a top-up, a move difference, a tournament entry, an order), as Playtomic does:

1. **Futty bears it.** The disputed amount and Stripe's dispute fee come out of Futty's Stripe balance. The venue keeps its payout: nothing is taken back from it, before or after its transfer.
2. **Futty answers the dispute** with evidence in the Stripe dashboard: the booking (venue, day, time), the attendance if it was marked, and the Terms and any "This booking is non-refundable" notice the player accepted.
3. **The player owes it.** When Futty loses the dispute, the disputed amount becomes the player's debt to Futty (see "Debt"): it blocks booking everywhere on Futty and is paid with "Pay what I owe".
   - **Still to decide when the debt is built:** whether the debt also includes Stripe's dispute fee.
4. **Until the debt is built** (a prompt after launch), the webhook does nothing new for these disputes: the founders answer each one from the Stripe dashboard and follow up with the player by hand. That prompt also writes a lost dispute and its fee to the money ledger, each with its reason.

## Gipedo Pano

**Booking v2 (20 November):** for new bookings Gipedo Pano is **"Losers pay"**, a way to pay on a half-pitch booking where each side keeps its own way to pay (see "Losers pay" under "Booking modes"). Its timings (5 days ahead, the 24-hour result window, the no-opponent choice at 24 hours and the free cancel at 6 hours) are the ones below. The rest of this section is how Gipedo Pano works for bookings made before Booking v2.

**Players never see the name "Gipedo Pano" (Panos, 16 December):** everywhere a player can read it (screens, notifications, error lines, the Terms of Use and the website) it is "Losers pay" in English and «Πληρώνουν οι χαμένοι» in Greek. Internal names (`gipedo_*` rules, the `gipedo_pano` mode, functions, columns and files) stay.

In Gipedo Pano, the losing team pays for the pitch. **Agreed.**
- **Each team's card is held for the full pitch price.** Today the code holds only half, which is a bug to fix.
- After the match, players confirm the result. **The loser's hold is taken in full; the winner's is released.**
- **A draw or a dispute splits it 50/50:** half of each team's hold is taken (Stripe partial capture), and the rest released free.
- **Only for games within 5 days** (6 days when agreed; changed to 5 by decision 5 below, to be confirmed), because holds expire after about 7. Choosing a date further ahead shows: "Gipedo Pano can only be booked up to 5 days ahead."
- The scheduled job that settles results gets switched on.
- A cost for disputing is left to the venue's and player's discretion. The risk: a losing team pays less by disputing. We accept that at launch and watch the dispute rate.

**Confirmed:**
- **Fee:** each hold is the pitch price plus €0.45 for each of the 10 players (€64.50 on a €60 pitch). The loser pays €64.50; in a draw, each team pays €32.25.
- **Confirming the result:**
  - each team's captain enters it within 24 hours of the match;
  - the captains agree = settled; they disagree = dispute (50/50);
  - only one captain enters a result = after 24 hours that result stands, so a losing team can't avoid paying by staying silent;
  - nobody enters a result = 50/50.
- **No opponent 24 hours before kickoff:** the booking team chooses to play it as a normal booking (normal prices), or cancel free with its hold released.
- **A team pulls out:**
  - more than 6 hours before kickoff: €1 per player is taken from its hold, and the rest released;
  - less than 6 hours before kickoff: it counts as the losing team and pays in full.

**Decided by Dimitris 12–13 November, to be confirmed by Panos and Anghelo (P8).** These are not yet agreed by the founders or in the Google Doc. P8 is built to them; any that changes on review changes the code with it.

12 November:
1. **No opponent, "play as normal"** means the booker pays for everyone, taken from the hold already placed (a Premium captain €64.05, the rest released). If the captain hasn't chosen by 6 hours before kickoff, the booking is cancelled free and the hold released. The opposition post closes 24 hours before kickoff.
2. **Pull-out more than 6 hours before kickoff:** the €1 per player goes to Futty, and the matched game is called off. If the opponent pulls out, the post reopens (it stays closed from 24 hours before kickoff), the booking team keeps its hold and gets the same choice at 24 hours. If the booking team pulls out, the booking is cancelled, the slot freed and the opponent's hold released free.
3. **An expired hold:** whatever should have been taken from it becomes that captain's debt to the venue, as with the guarantee hold. A winner's expired hold owes nothing.
4. **All formats:** the fee is €0.45 × the players in the booking. An odd cent in a 50/50 split goes on the booking team: the pitch price is split exactly, and the two holds' fees together are halved, rounded up, with the opponent paying half its own fee rounded down (a Premium opponent's €64.05 hold: the booking team pays €32.26, the opponent €32.02). A Premium captain's own spot is fee-free, as when the booker pays for everyone.

13 November:
5. **5 days, not 6:** kickoff is at most 120 hours away when it is booked (changed from 144 hours on 13 November). A hold is placed at booking and Stripe keeps it for about 7 days (168 hours). With 144 hours, a game of up to 2 hours and the 24-hour result window, settlement could come 170 hours after the hold, so the loser's hold had often expired and the venue got a debt instead of the money. With 120 hours it comes at most 146 hours after, so every hold is still there. A hold that expires anyway still becomes a debt (decision 3), as the fallback.
6. **Gipedo Pano is refused less than 24 hours before kickoff**, so there is time to find an opponent.
7. **After "play as normal"** the booking cancels under the pay-for-everyone rules.
8. **A pull-out fee that can't be taken** (the hold expired) is a debt owed to Futty.
9. **An opponent captain's offer lapses** if their hold isn't placed within 15 minutes; the post reopens.
10. **Card only:** no cash and no venue credit, for either team's hold.
11. **The booking team leaving before any opponent's hold is placed** is a free cancel: the booking is cancelled and the hold released.

Also built into P8, from the review of 13 November:

12. **Exactly 6 hours before kickoff** a pull-out pays the €1 per player, not the forfeit, as for cancellations ("exactly 6 hours is not less than 6 hours").
13. **A captain who pulled out can't offer again** for the same game (`cannot_rejoin`), as a player who cancels can't rejoin.
14. **A player already in the booking can't be its opponent captain** (`already_in_booking`).
15. **The pull-out fee is capped at the hold.** At €1 per player it never reaches it, but no hold is ever asked for more than it holds.
16. **No pull-out after kickoff.** From kickoff the result decides who pays.
17. **A forfeit settles at once:** a pull-out less than 6 hours before kickoff confirms the match as that team's loss straight away, so its hold is taken and the other team's released before the game.
18. **Cancelling while a settlement waits:** when the booker cancels the whole team (after "play as normal") or the venue cancels, a "play as normal" or pull-out settlement not yet carried out is stood down and the normal cancellation rules decide what the hold pays. While one is being carried out at Stripe, cancelling waits ("Try again in a minute"). Once one is carried out, its money is treated as any payment already taken: "play as normal" cancels under the pay-for-everyone rules, and a pull-out fee stays with Futty, as the €1 from an earlier middle-window cancellation does.

**How it's built (P8):** Gipedo Pano is the fourth booking mode, chosen at checkout by a team's captain for that team. Each captain's hold is never taken at +60 minutes, and the booking is left out of the 2-hour collection. The settlement runs every minute in `run-payment-jobs`: the loser's hold is taken in full, the winner's released, and a 50/50 split takes half of each hold with a partial capture. A pull-out less than 6 hours before kickoff is recorded as that team's forfeit, so it settles as the loser. A hold Stripe lets expire is marked expired (the captain isn't asked to pay again) and settles as gone: what it should have paid becomes the debt of decision 3 or 8. Bookings whose Gipedo Pano was chosen on the squad post before this keep the old logic and its own job (`settle-gipedo-pano`).

## Weather, condition warnings and blocking pitches

Players see the forecast for their match. Venues can warn about bad conditions or close pitches to new bookings. **Agreed.**

### Forecast for players
- Shown on the venue page, on the booking screen and on each upcoming game: rain, wind and temperature for the match hours.
- When conditions look bad, a banner names the reason and then says **"The venue may cancel this booking."** It only warns and never promises a cancellation. The reasons (decided 16 November):
  - rain chance or heavy rain: **"Heavy rain forecast."**
  - wind: **"Strong wind forecast."**
  - thunderstorms: **"Thunderstorms forecast."**
  - heat: **"Extreme heat forecast."**

  When several are met, all their reasons appear on one line, in that order and each once, e.g. "Strong wind forecast. Extreme heat forecast. The venue may cancel this booking."
- **Data: Apple WeatherKit**, called from Futty's server so it works on Android too.
  - Futty's Apple Developer membership already includes 500,000 free calls a month.
  - Each venue's forecast is fetched at most once an hour and cached.
  - Apple requires its "Weather" mark and a data-sources link next to the forecast.
  - Open-Meteo's free tier is for non-commercial use only, so it isn't an option without paying.
- **Confirmed thresholds:**
  - rain chance of 60% or more, or heavy rain, in the match hours;
  - wind of 40 km/h or more;
  - thunderstorms;
  - 38°C or hotter.

The forecast only reaches about 10 days ahead. Further out, the app shows "Forecast available closer to the date".

### Venue condition warning
- The venue flags a day or time slot as **"conditions may be unsuitable"** (waterlogged, storm coming). Every player booked then is notified.
- Normal cancellation rules apply. The point is that players hear in time to cancel before the 6-hour cutoff and keep €5.45 as credit.
- **Confirmed:** the dashboard nudges the venue when the forecast for one of its booked slots is bad, at least 12 hours before kickoff, so warnings come early enough to use.

### Blocking pitches
- The venue picks a day, or a time range on a day, and marks pitches **unavailable**. Nobody can book them.
- **Games already booked in the slot (decided 18 November, Dimitris; for Panos to confirm; this replaces "Blocking stops new bookings only"):** before the block is saved, staff see every booking it clashes with on that pitch, including a booking on a combination that contains the pitch. For an app booking they see the booker, the players joined and the payment state. For a walk-in or phone booking they see the contact's name and phone.
  - **Move to another pitch:** staff can move an app booking to a free pitch, or combination, of the same size that hosts its format, at the same time. The booking keeps its players, shares, payments and match. Everyone in it is told once: "Your game moved to [pitch]" (`booking_pitch_moved`, always sent).
  - **On confirming, every app booking still clashing is cancelled by the venue**, through the venue-cancels rule: the whole share back, by card refund or venue credit, chosen within 48 hours, and the venue pays Stripe's €0.35 per player. Before confirming, staff see "Stripe's fees on these payments: €X.XX", the same figure as the venue's cancel quote. Its players get the venue cancellation's notice. A Gipedo Pano booking is cancelled the same way: any settlement not yet carried out is stood down, and the captains' holds are released.
  - **Walk-ins and phone bookings still clashing are cancelled too**, as the dashboard's own cancel does them. Staff see "Call them: [name], [phone]". When one was paid at the counter, staff also see "They paid €X.XX at the counter — refund it."
  - **A game that has already kicked off stays on,** because nothing can be cancelled once a game has started. It is listed as already started, the block is still saved, and its players aren't told anything.
  - **Owner blocks** (staff's own training slots) aren't listed or touched.
  - **Told once, the right thing:** a moved player gets only the move notice, and a cancelled player only the cancellation notice. Neither also gets "has closed new bookings".
  - **No "slot freed" alert:** a cancel made by saving a block doesn't send saved-search alerts, because the slot is now blocked.
  - **Changed meanwhile:** if anything in the list changes before staff confirm (a player pays, a game is added or kicks off), nothing is saved. The list is shown again.
  - **How it's built:** `venue_block_clashes` (the list), `venue_move_booking` and `venue_add_block` (cancels and saves the block in one transaction). Blocks are created only through `venue_add_block`: since the clash sheet shipped, signed-in users can no longer insert or update `venue_blocks` (removing a block stays a delete of the venue's own row).
- **Joining (decided 9 November):** players can still join a game that was booked before the block. The join screen shows the venue's notice that it has closed new bookings.
- **Removing a block (decided 14 November, Dimitris; for Panos to confirm):** staff can remove a block their venue added. It only reopens the slot to new bookings and never touches existing bookings, their players or their money.

## Bookings and their match (decided 11 November)

Every game booking has one match record (docs/specs/match-record.md, section 6.1).

- **Which bookings:** only bookings with a payment mode (made since P4a) get a match. Owner blocks and older bookings never do.
- **Created or re-synced** when a booking is confirmed, when it is moved (day, time or venue), and when a player joins or leaves.
- **Cancelled:** a cancelled booking voids its match.
- **A failure never blocks money:** if the match sync fails, the booking, payment or cancellation still goes through and is never rolled back. The error is caught and a retry is queued.
- **Retries** run after 1, 5 and 15 minutes, then every 60 minutes, until the sync succeeds or the booking's match is void.
- **Alert:** the founders get the existing admin alert once, at the third failure.

## Venue pages and the venue data import (decided 11 November)

Venues are loaded from the Futty Venue Data sheet by an import script (`scripts/import-venues`). Its rules:

- **Not live:** every venue is imported with `is_live = false`. Going live is a separate step, after the venue signs.
- **Photos need permission:** a photo is imported only when `photo_permission_given` is yes. Without permission the venue is still imported, with no photos.
- **Never guess:**
  - blank cells stay empty, and a price, hours or a pitch is never guessed;
  - a close of "00:00" is the end of that day;
  - a close after midnight (e.g. "01:00") isn't supported yet, so that day's hours are skipped and listed in the import's report.
- **Amenities:**
  - "yes" counts, keeping a note in brackets such as "(free)" but not a source note such as "(per activeplanet.com)";
  - "no" isn't shown;
  - anything else (e.g. "equipment rental listed") is skipped and reported.
- **Pitches, combinations and prices come from their own tabs (decided 22 November, F8):** the sheet has a **Pitches** tab (one row per pitch: `venue_id`, `pitch_name` exactly as the venue names it, `size`, `formats` it hosts alone, `surface`, `indoor_or_outdoor`, `confirmed_by_venue`, `notes`), a **Combinations** tab (one row per combination: `venue_id`, `format`, `pitch_names` joined with "+", e.g. "Pitch 1 + Pitch 2", `confirmed_by_venue`, `notes`) and a **Prices** tab (one price per format: `venue_id`, `format`, `price_eur_per_hour`, `confirmed_by_venue`).
  - Only rows with `confirmed_by_venue` = yes are imported; every other row is reported and skipped.
  - Nothing is derived from the Venues tab's free-text pitch description (still kept for Futty's own use only, never shown) or its old price columns, and a blank is never filled.
  - A pitch is matched on its exact name at that venue. A pitch that holds a game that hasn't ended keeps its size and formats. A pitch is never deleted: one missing from the tab is reported and kept.
  - A combination names pitches of that venue on the Pitches tab, at least two different ones, and its format must be bigger than every pitch in it; otherwise it's reported and skipped. An identical combination isn't added twice.
  - A price is above €0, in cents from the text.
- **Coordinates:** the Venues tab has `latitude` and `longitude` (decimal degrees), used by the weather and the map. Both or neither, inside Cyprus; anything else is reported and left empty. They are never looked up from the address.
- **No price, no booking:** a venue with no price can't be booked.
- **Food and drink:** items are imported with their price, offer price and dietary tags.
- **Same result every time:** the import is idempotent, keyed on `venue_id` (V001...). An existing venue is matched only through an optional mapping file (`venue_id` -> existing venue id), never by name.
- **A re-import never changes `is_live`:** a venue the import creates is not live, but a venue that already exists (already imported, or named in the mapping file) keeps its setting. Re-running the import never switches a live venue off, or on.
- **A blank `active` cell** imports the item as not active, and the report lists it.
- **An item removed from the sheet** is switched off, not deleted.
- **Withdrawn photo permission:** the venue's photo rows are removed and its files are deleted from storage. A photo file can be read only while a photo row (or an item's photo) points to it.

**Who sees a venue:**
- A venue that isn't live is hidden from discovery: it's not in the Book list, and a player with nothing there can't reach its page. It can't be booked.
- It isn't hidden from players who already hold a booking, a debt or credit there. They still see the venue on their bookings (name, address, their booking details) and its page, with the Book bar off. Its owner always sees it.
- A live venue with no price shows its page with the Book bar off and "Not taking bookings yet".
- **Directions:** on iPhone, "Directions" offers Apple Maps or Google Maps. On Android it opens Google Maps.

## Booking screens (decided 12 November)

The booking screens (P5) show only amounts the server computes: `booking_quote` for checkout, `venues_free_at` for the Book list, `booking_detail` for a booking, `my_owed` and `my_credit` for debt and credit.

**Booking v2 (20 November):** new bookings follow "Booking modes": the pitch list after choosing a time, "Whole pitch | Half pitch", the ways to pay for that kind, and the invites after paying. The words on those screens are set in B2 and B3. The rules below are today's.

- **Game length and start times:** the Book flow offers games of 60, 90 or 120 minutes (60 by default), starting every half hour from 07:00 to 23:30, Cyprus time. A start time is offered only if the game ends by midnight. The server still checks every slot against the venue's opening hours.
- **Players per side:** the Book flow picks the format before the venue. "Players per side: 5 v 5 / 6 v 6" shows after 5-a-side is picked, only when at least one live venue allows 6 v 6 on 5-a-side pitches. Picking 6 v 6 lists only those venues. Coming from a venue page, it shows only if that venue allows it.
- **Cash:** offered by the server's rules only, in the two each-pays modes. Never with venue credit, and never to a player in debt. There is no venue setting for cash; every venue accepts it.
- **Who sees the roster:** everyone in a booking sees each player's name and paid state (in app, cash, cash paid, unpaid). Only the booker sees everyone's amounts; the other players see only their own.
- **"Need players" / "Need opposition" posts:** a new post made from a booking offers no payment choice and no Gipedo Pano; the players who join pay by the booking's own mode. Gipedo Pano comes back as a checkout mode in P8. Posts made before this keep working as they are.
- **Testing a booking end to end:** the SQL tests run `book_slot` in each of the three modes through to a confirmed booking against the local database. The app's Jest tests check that the chosen mode reaches `book_slot`; they don't need a database.

## Demo venue (decided by Panos, 1 December)

One demo venue, so Apple's reviewer (and, for now, every player) can go through a whole booking with no money moving. It replaces the 16 November decision "no hidden test venue" (docs/release-checklist.md). These rules apply only to the demo venue; every other venue is unchanged.

- **The venue:** `venues.is_demo`, at most one, set only by the service role (`scripts/release/demo-venue.mjs`). It is live and has no owner, no staff, no Stripe account and no payouts. Its name says it's a demo.
- **Who sees it:** `app_rules.demo_venue_visibility`. `'everyone'` (the default): every signed-in player sees and books it like any live venue. `'review'`: only the App Review account (`profiles.app_review`, service role only) and app admins; for everyone else it's like a venue that isn't live, and it is never "Coming soon".
- **Paying:** whole pitch only. Each player, the booker and every player who joins, pays their own pitch part with Pay at venue (on screen: Pay for myself, the pitch in cash at the venue): no service fee, no card, no saved card and no guarantee. Premium keeps its 14-day booking window there; no fee applies to anyone.
- **No money moves, and the server enforces it:** no cash prompt, tick, collection, top-up, debt, refund, credit, payout or money ledger row, and no Stripe call of any kind. Booking, joining and cancelling are free at any time.
- **Refused there** with one line, "Not available at the demo venue.": half pitch, Losers pay, Pay for everyone, venue credit, posts, opposition search, Gipedo Pano and the venue's offered players. Inviting friends or a team into the booking works as usual.
- **Games there don't count:** no XP, stats, levels, ratings, man of the match, leaderboards or Team of the Week.
- **Release:** `release_check` passes with a signed live venue or the demo venue, and checks the demo account reaches its payment screen with Pay at venue as the only way to pay. `release_unlive_unsigned` never switches it off.

### Book before venues are signed (decided by Panos, 16 December)

For launch with no signed venues. It **replaces the 1 December "Coming soon" list** (every venue that isn't live shown greyed in Book, from `coming_soon_venues`): Book never shows a venue that isn't live, greyed or otherwise.

- **What Book names:** only the venues the player can book, from `book_venues()`: the live venues, and the demo venue only when it's open to the player (under `'review'`, the App Review account and app admins). It never has a venue that isn't live, even one the player owns or has a booking at, and under `'review'` never the demo venue for anyone else, even a player who booked it before. The server decides; the app doesn't guess from the `venues` table.
- **Nothing to book:** when `book_venues()` is empty, Book shows only "Venues coming soon" / «Τα γήπεδα έρχονται σύντομα», with "We're adding pitches across Cyprus. Check back soon." / «Προσθέτουμε γήπεδα σε όλη την Κύπρο. Ξαναδές σύντομα.». No venue cards, no venue names; the search, date, format, filters and View map are greyed and take no taps. If the list can't be read, Book works as before.
- **Once a venue is live for the player:** Book works as before, with no coming-soon cards and no coming-soon rows in the search.
- `coming_soon_venues()` stays on the server; the app no longer calls it.

## Venue dashboard (decided 13 November, Dimitris; for Panos to confirm)

The dashboard (P6) records the money a venue takes in person, so revenue by source can be read from the ledger's `venue_cents`.

- **Walk-in and phone bookings:** staff add them at the counter. They hold real pitches, so the app can never double-book them, and they're refused on blocked pitches, outside opening hours and once the game has ended.
  - **Price:** the server fills in the venue's price for that slot; staff may change it (for example a discount for regulars). Both the venue price and the amount charged are kept, and revenue shows when they differ. Both are kept only with the walk-in's own details: the booking's `amount_cents`, which app players are priced from, is always 0, so the amount staff typed can never be charged by card.
  - This money never goes through Futty or Stripe, so working rule 2 (the server computes every amount) doesn't apply to the amount charged.
  - Staff mark it paid by **cash or card at the counter**: one `counter_paid` ledger row for the amount charged (nothing for a free booking).
  - **A paid walk-in can be cancelled** up to kickoff: a reversing `counter_paid` row takes the amount back off the venue's revenue.
  - Walk-ins and phone bookings have no match, no players, no payment mode and no collection. Their booker is the staff member who added them, so every path that trusts the booker (cancelling, quotes, invites, squad posts, booking detail, adding players) refuses them; only the dashboard's own cancel cancels them. Only that venue's staff are told a booking is a walk-in; anyone else asking for a cancellation quote gets the same answer as for someone else's app booking. The old 3-hour auto-cancel for unpaid shares never touches them, and they (like an owner's training blocks) don't count as the staff member's upcoming games when deleting their account.
  - **Customers:** a phone number is stored in one form (`+357XXXXXXXX` for Cyprus; other countries keep their `+` code), so a caller is one customer however the number was typed. When a known number books again, the name given that time is kept.
- **Ticking cash:** when staff tick an app player's cash as paid, the share's pitch part at that moment (e.g. €6.00) is recorded once as a `cash_received` ledger row.
  - **Ticked cash in a cancellation (decided 13 November, Dimitris; corrected the same day; for Panos to confirm):** ticked cash follows the cancellation rules exactly as if the player had paid it by card. The card part alone goes through Stripe; the cash is worked out beside it, in the same quote.
    - **Handed back** only when a card player would get money back: the venue cancels (including a share already forfeited by a late cancel, as for a card player), a player cancels in the free hour, or the booker cancels the whole team more than 6 hours before kickoff. One reversing `cash_received` row takes it back off the venue's revenue.
    - **Middle window** (after the free hour, more than 6 hours before kickoff): as for a card player, €1 is kept over card and cash together and the rest becomes credit at the venue. Example: a cash player paid €0.45 by card and €6.00 cash; €0.45 of card and €0.55 of cash are kept, and €5.45 becomes credit. The venue keeps the cash (credit money is the venue's from the moment it's issued) and the share is credited.
    - **Late** (inside 6 hours, by the player or the whole team): nothing comes back, so the venue keeps the cash.
- **A debt settled at the venue (decided 13 November, Dimitris; for Panos to confirm):** when staff mark a debt settled, the player paid the venue in person, so the whole debt is recorded once as a `debt_cash_received` ledger row (`venue_cents` = the debt, e.g. €6.45). Futty's part is still owed by the venue (the `venue_payable` row), so revenue nets €6.00. A debt paid by card in the app stays a Stripe payment.
- **`cash_received`, `counter_paid` and `debt_cash_received` are excluded by name** from P4d's payouts and from the daily balance check.
- **Condition warning words:** "[Venue] says conditions may be unsuitable on [day, time]. Normal cancellation rules apply: cancel at least 6 hours before kickoff to keep your money as credit at [venue]." Sent as `venue_condition_warning` to every player still in each game the flag covers that hasn't ended, the booker included only while still in (a free game has no shares, so its booker is told). Each player is warned once per game, however many flags overlap it.
- **Still in a game** (everywhere on the dashboard: warnings, the roster, the joined count): a share that is pending, authorized, paid or covered, as the cancellation rules count it. A player who left with credit, by forfeit or for a refund isn't.
- **Revenue (P6b):** dated by when the money moved, as a Cyprus date; weeks run Monday to Sunday. Revenue sums the ledger's `venue_cents`, never `amount_cents`: a reversal (a cancelled paid walk-in, cash handed back) has a positive `amount_cents` and a negative `venue_cents`.
  - **Sources (decided 13 November, Dimitris; for Panos to confirm):** *app card* is every row that went through Stripe or moves money between Futty and the venue (captures, refunds, transfers, venue payables). *App cash* is ticked cash (`cash_received`, with its reversal) and debts settled at the venue (`debt_cash_received`), with Futty's part of that debt (the `venue_payable` for it), so a settled €6.45 debt shows €6.00. *Walk-in* and *phone* are `counter_paid`, by the walk-in's source. Rows that move no money (holds, credit and debt records) aren't revenue.
  - **Fees:** Futty's fee and Stripe's fee are shown separately, as the ledger has them (`futty_cents`, `stripe_fee_cents`). On a €6.45 share that is €6.00 venue, €0.10 Futty and €0.35 Stripe. **The venue's fee (4 December)** is its own row: a `venue_payable` with reason `venue_app_fee`, the venue's −€0.05 for each player and Futty's +€0.05, so a 10-player booking's revenue nets €39.50 on a €40 pitch.
  - **The CSV** has the same rows and totals as the screen: Cyprus dates, amounts in euros with two decimals. Walk-in and phone rows show the venue's price and the amount charged. It is built from one server response (the rows, each source's total and the total, read at the same moment), ends with each source's total and the total, and starts with a UTF-8 byte order mark so Excel reads Greek names (commas separate the columns). The Futty column is the ledger's `futty_cents`, so it is headed "Futty", not "Futty fee": it also holds what the venue owes Futty and what Futty keeps from a cancellation. **(Decided 17 November, Dimitris; for Panos to confirm)** Before sharing, the app checks the export's period, each source's figures and the totals against the screen's; if anything differs (money moved since the screen loaded), it shares nothing, says so and reloads the screen, so staff never get a file that disagrees with what they saw.
    - **The payouts CSV (decided 17 November, Dimitris; for Panos to confirm)** sits next to it on the Money screen ("Export payouts CSV", for the same day, week or month), so the venue's owner can match Futty's transfers against their Stripe Express dashboard. A payout belongs to the period by when it was sent (`sent_at`, as a Cyprus date). It has one line per payout and booking: the sent date and time (Cyprus), the payout, its Stripe transfer id, its status (sent or reversed), the booking, its day and kickoff, and what that payout sent for the booking (its `venue_payout_items.venue_cents`, which can be below zero when the payout took back money the venue owed). Then each payout's total (`venue_payouts.amount_cents`), the total sent and the total reversed. Every amount is read from `venue_payouts` and `venue_payout_items` in one server response; the app refuses a file whose totals aren't its lines. Payouts not sent yet are left out (the Payouts screen shows them). A reversed payout stays in the period it was sent in. A partially reversed payout is still "sent" there, as on the Payouts screen; only a payout reversed in full counts in the total reversed. Above the button: "Stripe pays your bank on its own schedule, so one bank deposit can hold several transfers. Your Stripe dashboard shows which."
  - **Who** is the player whose share, debt or guarantee the money is, or the walk-in's contact. Money that is the venue's own (no player behind it) has no name.
  - **Price overrides** are walk-in and phone bookings marked paid in the period at a price other than the venue's, a free one included (it moves no money, so it is read from the walk-in's own details, not the ledger).
  - **A debt the venue settled before `debt_cash_received` existed** gets its row once, dated when it was settled.
- **Customers (decided 13 November, Dimitris; for Panos to confirm):** app players are anyone with a share, debt or credit at the venue, **and (decided 14 November, Dimitris; for Panos to confirm) the booker of any game booked there**, so the booker of a free game (which has no shares) is listed. Staff see their name and their bookings, debt and credit at that venue only, never their email or phone. Walk-in and phone contacts show the name and phone staff entered. A customer at one venue is never listed at another.
  - **Booking counts (decided 14 November, Dimitris; for Panos to confirm)** count the bookings still on, as everywhere on the dashboard: for a player, a game they're still in (or, in a game they booked without a share, while it isn't cancelled); for a contact, a walk-in or phone booking that isn't cancelled. A customer's own page still lists all their bookings with each one's status.
- **Bookings list (decided 14 November, Dimitris; for Panos to confirm):** the venue's app, walk-in and phone bookings by booking day, filtered by source and status. It opens on Cyprus today and the next six days, and a range is at most **31 days, both ends counted**. This is a limit on the dashboard query, not a booking rule, so it isn't in `app_rules`: the app refuses a longer range before asking, and `venue_bookings_list` refuses it too (`range_too_long`).
- **Debt and credit lists:** debt at a venue is what's owed to that venue (a debt owed to Futty isn't listed); credit is what the player can still spend there.

## Venue setup (decided 17 November, Dimitris; for Panos to confirm)

Staff edit their venue's opening hours, closures, prices and pitches from the dashboard (P6e). Only that venue's staff can, and only through the server's setup functions: the app can't write these tables directly. Games already booked are never changed.

- **Prices:** staff can change a format's one price ("Pitch prices") at any time. The new price applies to new bookings and quotes only. A game already booked keeps the price it was booked at, and so does every player who joins it later. Removing a format's price means that format can't be booked there ("No price, no booking"). Every price is more than €0. A €0 price would make free games by mistake. *(19 November, Panos: one price per format replaces the peak and weekend prices and hours this section allowed on 17 November.)*
- **Closures and opening hours:** a closure (a range of days) or shorter hours stop new bookings only (unlike a block since 18 November, which cancels or moves the games it clashes with). Games already booked stay on, and every player still in them is told that the venue has closed new bookings, with the same message as for a block. Removing a closure reopens new bookings only, as removing a block does. A closure that ended before today can't be added.
- **Told once per change:** a block tells its players once per block. In the same way, players are told once per closure, once per hours change and once per pitch closure. A new closure over the same game tells them again, even after an earlier one was removed. An hours change tells the players of each game it newly puts outside the hours, so saving the same hours again tells nobody. Closing a pitch again after reopening it tells them again.
- **Pitches:** a pitch that holds a game (past or future; a cancelled game holds none) can't be deleted, only closed. A closed pitch gets no new bookings, alone or combined; games already on it stay on, and every player still in a game on it that hasn't ended is told, with the same message as for a block. Its size and formats can't change while it holds a game that hasn't ended. Its name, surface, indoor or outdoor, description and order can always change. Deleting an unused pitch removes the combinations it was part of. Removing a combination never moves a game already booked.

## Venue photos, amenities and menu (decided 17 November, Dimitris; for Panos to confirm)

Staff edit their venue's photos, amenities and food and drink menu from the dashboard (P6e), only through the server's functions, as for the rest of venue setup.

- **Photo permission:** before the first upload, a staff member confirms once: "These are our photos and Futty may show them in the app." Who confirmed and when are kept. Photos staff upload carry this permission; the sheet's `photo_permission_given` governs imported photos only.
- **Photos:** at most **10** venue photos, in the order staff set. The first is the cover (Book card, booking detail, Home, venue page). Pitch photos come later. Before uploading, the app resizes each photo to 1600 px on the long edge and saves it as JPEG.
- **Storage:** the `venue-photos` bucket stays private and takes JPEG, PNG and WebP (what the import uploads) up to 5 MB. Staff files are `<venue id>/photos/<uuid>.jpg` and `<venue id>/items/<uuid>.jpg`. Only the venue's staff can upload into its folders, and a file can't be replaced. Players read a file only while a photo or an item points to it and they can see the venue; once nothing points to it, its staff can delete it.
- **Amenities:** from the fixed list (parking, changing rooms, showers, lockers, café or bar, floodlights, bibs, ball hire, first aid, Wi-Fi, restaurant, vending machines, shop, other; restaurant, vending machines and shop added on 24 November, S5A), each with an optional note of up to 60 characters. "Other" needs a note.
- **Menu:** each item has a name (unique at the venue), an optional category and description, and a **price above €0** in cents. A post-match offer may have an offer price, above €0 and **below the price**, and offer text. Days and a time window as for post-match offers. Staff can switch an item off, reorder or delete it; deleting keeps its post-match codes and redemptions.
- **What players see:** the venue page shows the active items under "Food and drink", by category, then in the staff's order. Post-match offers show as before.
- **The import:** once staff have edited a venue's photos, its amenities or its menu in the app, a re-import leaves that part alone and still loads the rest. If the sheet then withdraws photo permission, the sheet's own photos are removed and the ones staff uploaded stay.

## Venue notifications (decided 17 November, Dimitris; for Panos to confirm)

A venue's staff (its owner today) are told about their own venue only, through `send_notification`. Staff can turn each kind off; none is always sent.

- **New booking:** an app booking is confirmed (the booker has paid, or it was free). Walk-ins, phone bookings and owner blocks tell nobody, because staff added them.
- **Booking cancelled:** only when the booker cancels the whole booking. A player leaving their spot, or the venue's own cancel, tells nobody.
- **Short game:** when the 6-hour check finds a game short ("Short game: 8 of 10"), counted as the players' warning counts it, so the venue can offer a player.
- **Daily summary at 20:00 Cyprus time,** for tomorrow: each pitch's games in time order; for app games, players joined vs needed (still in, as everywhere on the dashboard); cash expected, as two figures: app players' cash not yet ticked, and walk-in or phone bookings not yet marked paid (which may still be paid by card at the counter); blocks (including owner blocks) and condition flags. **Nothing is sent on a day with no game, block or flag.** Every venue with staff gets it, live or not.
- **Once each:** every notice and each day's summary is sent once per staff member, however often the job runs. A summary missed at 20:00 is sent at the next run that evening, never after midnight. Nothing from before this feature is sent.
- **Cyprus time:** every day and time in the text is Cyprus time, never UTC (a 19:00 game in winter reads 19:00).
- **Venue players in staff counts (decided 18 November, Dimitris):** what staff see counts accepted venue players as joined: the summary reads "10 of 10 (1 venue player)", a game is short only when app players and venue players together are fewer than it's for, and no short-game notice is sent when venue players fill the gap. A booking cancelled before staff were told about it tells them nothing. Players' amounts, their 6-hour warning and collection still count a venue player as an empty spot ("Short games").

## In-app orders from the venue's menu (decided by Panos, 7 December)
Mockups: the "Futty new features" design canvas, row 3.
- **The menu:** staff upload a photo or PDF of their menu; the app reads the items and prices and staff check every one before it is published. Items are `venue_menu_items`. A "Menu" button shows on the venue page and in the booking flow, and opens the menu as a vending-machine-style page.
- **Who can order:** only a player with a booking at that venue that day. They pick "Before kickoff" or "After the match".
- **Paying:** in the app, at the venue's own prices, plus **one service fee that covers Stripe's cost** (1.5% + €0.25 of the whole payment: €0.33 on €5.00). Futty takes nothing. It is a service fee, not a card fee: surcharges on consumer cards are banned in the EU (see "Prices and fees").
- **The venue:** gets a notification and the order on its dashboard, and decides how it gets to the pitch.
- **Cancelling:** an order follows the booking's cancellation policy (the venue's cutoff). A cancelled game refunds its orders.
- **Stripe's fee on a full refund (Panos, 7 December):** when an order is refunded in full (in its free hour, or because the game was cancelled), the venue owes Stripe's fee, taken from its next payout.
- **No alcohol in the app (Panos, 7 December):** staff mark an item as alcohol; it shows on the menu but can't be ordered in the app. The app has players under 18 and their ages are self-declared, so selling alcohol through it waits for legal advice.
- **An order that never arrives (Panos, 7 December):** staff have "Refund order" on the dashboard. It refunds the player in full (items and service fee) to the card, and the venue owes Stripe's fee on it, taken from its next payout as for its own cancellations.
- **Open, for the accountant:** who is the seller for VAT on food and drink paid through Futty's Stripe account and passed to the venue. The same question applies to pitch bookings and bought credit.

## Post-match offers (decided 17 November, Dimitris; for Panos and Anghelo to confirm)

Spec 05, "Food and drink after the game". No money moves: the player pays at the counter, so nothing goes in the ledger.

- **Who sees them, and where:** every player in the match (not one who left) sees them on the match screen once a score is in: a result was submitted, or the match is confirmed. A rejected or disputed score counts as entered (decided 17 November, Dimitris): the players are still at the venue. Anyone else who can open the match (a booker or captain who isn't playing, the venue's staff) sees nothing. A void match, or one with no venue, has no offers. On Home, a submit or accept the server took opens the match screen only when it has offers to show; otherwise Home stays as it is. Matches made since A2 only, not the older score forms.
- **Which offers:** the venue's items that are active and marked as post-match offers, available at that moment in Cyprus time. Their days are ISO weekdays (1 = Monday), and their window runs from `available_from` up to `available_to`. An item with no days or no window is on every day or all day.
- **How long:** from when a score is in until 2 hours after the match's end, or midnight Cyprus time on the match day, whichever comes first. The match day is the day of kickoff. Codes for that day can't be used after midnight, so no new code is made after it.
- **Price:** the offer price, with the normal price struck through when both exist and differ; otherwise whichever price there is. Both come from the server.
- **The code:** tapping an offer shows "Show this at the counter" with a 6-character code, with no 0/O or 1/I. Each player gets one code per offer per match; opening the offer again shows the same code. A code is valid until midnight Cyprus time on the match day. A code issued while the item was available is honoured until then, even after the item's window has closed.
- **Redeeming:** on the venue dashboard, staff type the code, check what it's for, and confirm. Only staff of that venue can redeem its codes. A code is redeemed once, and never by the player who holds it.
- **What's recorded:** one view per code (the first time the player opens that offer's code sheet; opening it again adds none), and each redemption (when, and by which staff member), per venue. Codes and redemptions stay when the player's account or the menu item is deleted, so the venue's counts don't drop; such a code can no longer be redeemed.

## Venue-offered players (decided 17 November, Dimitris; for Panos to confirm)

A venue can offer a player to a team that's short (05 §12, item 11a); the booker accepts or declines it ("Booking modes").

- **Who:** staff type the player's name (1 to 40 characters). He has no Futty account, so he isn't notified. He plays in the booking's match as a guest.
- **Which games:** a confirmed app booking in an each-pays mode (booker responsible or just my spot) with an empty spot, until kickoff. Spots taken are the players still in, the accepted venue players and the offers not yet answered. Not a pay-for-everyone booking, a Gipedo Pano booking, a walk-in or phone booking, or a cancelled one.
- **The booker answers** from the booking, until kickoff. An offer still unanswered at kickoff lapses. Staff can withdraw an offered or accepted player, and the booker can remove an accepted one, both until kickoff.
- **He takes a spot:** while he is accepted, app players can join only up to the booking's size minus the accepted venue players. Accepting and joining are checked one at a time, so only one of them gets the last spot.
- **Who pays: the team's top-up covers his spot, and the venue never charges him. Never both.** He plays free and counts as an empty spot ("Short games"). He has no share, and offering, accepting, withdrawing or removing him moves no money. Example: a €60 5 v 5 with 8 app players and 1 venue player: €60 ÷ 8 = €7.50 each, a **€1.50 top-up** for each of the 8, exactly as without him. The 6-hour warning still says "You're 8 of 10…", with €1.50.
- **A booking with no match** (its match couldn't be made yet) keeps him with the booking only, and he's shown from there. A match made later doesn't add him.
- **Notifications:**
  - **To the booker:**
    - the offer: "[Venue] offered a player", "[name] for [day] at [time]. [name] plays free; the team's amounts don't change.", with Accept and Decline;
    - a withdrawal: "[Venue] withdrew [name] from [day] at [time]."
  - **To staff,** once each:
    - accepted: "[booker] accepted [name] for [day] at [time]. [name] plays free; the team's amounts don't change.";
    - declined: "[booker] declined [name] for [day] at [time].";
    - removed: "[booker] removed [name] from [day] at [time]."
  - Each kind can be turned off.
- **Who sees him:**
  - staff see every offer on the booking's roster;
  - the booker sees open and accepted offers;
  - the other players see accepted venue players by name.

## No-shows (decided 17 November, Anghelo and Dimitris; for Panos to confirm)

Spec 05 §10 and §12 item 7: the venue's no-show record. **No money moves:** a no-show still owes their share, as "Short games" says. Nothing here touches shares, the ledger, debts, credit or Stripe.

- **Who is a no-show (Anghelo, 17 November; closes match-record.md question 9):** a player who held a spot in the booking (their share is still in: pending, authorized, paid or covered, and they haven't left the match) and didn't check in (no `match_attendance` row: ticked by their captain or ticked by the venue; QR check-in is removed, decided by Panos, 30 November, and older QR rows still count). An opposing squad member who held no spot never counts. Neither does a venue-offered player, who has no share. A cancelled (void) game has no no-shows.
- **When it's final:** until 1 hour after the end the player hasn't checked in *yet*. From then until the result deadline (24 hours after the end, when the captain's ticking also closes) they **didn't check in**, and the venue can still tick them. At the deadline they're a final **no-show**. "Exactly at the deadline" counts as past it.
- **Staff can tick a player who came** ("Mark arrived"), from 60 minutes before kickoff until the result deadline, for players holding a spot only. A venue tick counts as a check-in like any other: form, stats, man of the match and ratings (match-record.md decision 1b.2). A player ticked while man-of-the-match voting is open is told once, as for a captain's tick.
- **Undo:** staff can undo only a venue tick, in the same window, and never an older QR check-in or a captain's tick. An undo is refused once the player has used the check-in: they voted for man of the match (and, from A5, rated a player).
- **What staff see:**
  - each player on the booking's roster shows *Checked in*, *Ticked by venue*, *Not checked in yet*, *Didn't check in* or *No-show*;
  - each player shows how many final no-shows they have at this venue;
  - a customer's page shows their no-show count at this venue and marks each booking where they didn't show.

  A no-show at one venue is never shown to another venue.
- **No forfeit:** a whole side not showing isn't recorded as a forfeit here. Who may record a `no_show` forfeit stays open (match-record.md question 10.1), because in Gipedo Pano a forfeit decides who pays. The side that turned up can enter the result, and it stands at the deadline.
- **No notifications** about no-shows, to players or staff.

## Saved searches (decided 18 November)

A player saves a search from the booking search and hears when it comes up. **Free for every player.**
- **A search is:** one date or one weekday, a time window (Cyprus time), a game length (prefilled from the search screen), a format or any, and a whole city (every area in it), one exact area, or anywhere.
- **At most 5 saved searches per player** (decided 18 November), checked on the server. The number lives in `app_rules` (`saved_searches_max`).
- **A dated search is at most the player's own booking window ahead** (7 days, or 14 for Premium; `rule_window_days`), and is removed once its day has passed.
- **What it hears about:**
  - a bookable slot freeing up: a booking cancelled (an unpaid booking cancelled when its payment window closes counts like any other) or a block removed. It matches only when a free slot of the search's length and format fits inside both the freed range and the search's time window, and the day is inside the player's booking window;
  - a game inside the search asking for players (a squad post).
- **One notification per saved search per Cyprus day**, as `saved_search_match`, which the player can turn off ("Community"). Quiet hours hold its push.
- **Never about something the player caused:** their own cancellation, block removal or squad post.
- **The player can delete a saved search at any time.** Deleting the account deletes its searches.
- **How it's built:** triggers on cancellations, block removals and new squad posts only queue the event; the 5-minute venue notifications job matches the queue. No booking, cancellation or block function changes.

## Rules in one place (decided 15 November)

Every number in this document lives once, in `public.app_rules`: the service fees (€0.45 however you pay, Premium €0, Gipedo Pano and Losers pay €0.45; 4 December), the venue's fee per player booked in the app (€0.05, `venue_fee_per_player_cents`), the booking windows (7 and 14 days), the free hour (60 minutes, which is also when a share is taken), the €1 kept, the 6-hour refund cutoff, the 48 hours to choose venue credit after the booker or the venue cancels, the 15-minute payment window, the guarantee hold (72 hours before kickoff, retried every 6 hours), collection (2 hours after the match), credit expiry (12 months), the least a card pays beside credit (€0.50), Gipedo Pano's limits (at most 5 days ahead, at least 24 hours before kickoff), the Premium price labels (Premium €4.99, Premium Plus €7.99), the weather thresholds, the number of saved searches a player can keep (5) and the no-opponent reminder (2 hours before the 6-hour cut-off). The database, the Edge Functions, the app and the Futty AI all read it; none keeps its own copy.

- **Only Futty changes a rule** (service role), and every change is kept with what it was before.
- **A change applies at once.** Rules are read when they're used, so a new cutoff also applies to bookings already made. What a booking already stored (its pitch price, its service fee per player and its venue fee per player) doesn't change, and neither does a deadline already set: when a held share is taken, when the guarantee hold is placed, the deadline to choose venue credit, and when credit expires keep the value in force when they were set. A quote the player saw is checked again when they confirm, so nobody is charged on an old rule.
- **The app keeps the last rules it fetched** for when it's offline; a phone that has never fetched them shows a placeholder, never a guessed number.
- **The Futty AI's answers come from the same rules (decided 16 November).** It describes only what players can do in the app today: 6 v 6 switching and weather forecasts are "coming soon" until P12 and P11 ship, and each adds its own lines to the prompt then.

## Server-side checks that make it airtight

The app can be tampered with, so every rule that involves money or availability is checked on Futty's server. The app only displays the result.
- **Prices come from the venue's data on the server,** never from the app.
- **Player numbers are checked:** 10 / 14 / 18 / 22 per format, and 12 only where the venue allows 6 v 6. *Today the server accepts any number, so a booking for "100 players" would cost €0.60 each.*
- **Booking windows:** 7 days for standard accounts and 14 for Premium (both paid plans). Premium status and the plan come only from Apple's verified purchase.
- **Gipedo Pano** is refused more than 5 days (120 hours) ahead.
- **Cyprus time:** "in the past" and every cutoff are measured in Cyprus time. *Found 7 Nov: the code compared against UTC, so in winter a slot that started up to 2 hours ago could still be booked (3 hours in summer). Fixed in pull request \#20.*
- **A sensible slot:** the end is after the start, within opening hours; pitches between 1 and what the venue has; a format the venue offers.
- **Blocked pitches** are refused for new bookings; a game booked before the block can still be joined. **Unsigned venues (the live/not-live switch) and players in debt** are refused when booking, joining and choosing cash.
- **Only a venue's own staff** can tick cash, settle debt, block pitches, flag conditions or cancel that venue's bookings. Only the booker can cancel the whole team or switch 5 v 5 / 6 v 6; switching closes 6 hours before kickoff.
- **Every money movement happens once.** Each Stripe call carries an idempotency key, and each movement is written to a ledger with its reason.
- **The books always balance:** for every booking, venue + Futty + Stripe + refunds = what was taken. Credit isn't added in (decided 10 November): credit money is already in the venue's share when it's issued, and the credit rows only record what the venue holds for players. A daily check flags any booking where they don't. The check leaves out `cash_received`, `counter_paid` and `debt_cash_received` by name (decided 13 November): that money never went through Stripe.
- Stripe webhooks are signature-checked and scheduled jobs need the cron secret (already live).

**Tests (decisions doc: no PR without them):**
- **Database tests** for every rule above. They run in CI against a fresh local database on every pull request.
- **Edge Function tests** with Stripe in test mode, or mocked, for:
  - holding and taking payments;
  - refunds and credit;
  - top-ups;
  - the booker's hold;
  - Gipedo Pano settlement.
- Each worked example in this document becomes a test case with that exact amount.

## Confirmed rules and build order

Every rule below was ticked by the founders on 7 November 2026.
- ✓ Premium booker paying for everyone: only their own spot is fee-free
- ✓ a failed payment becomes the booker's debt (the whole unpaid amount if responsible, their own share if not); the booking stays on
- ✓ Booker cancels the whole team: €1 for each player who paid; the others get everything back
- ✓ Booker paid for everyone and cancels in the middle window: €1 per player kept
- ✓ the whole team can be cancelled less than 6 hours before kickoff, with no refunds, and the slot becomes free for others to book
- ✓ "Joined" means holding a spot, not turning up
- ✓ Only the booker can switch 5 v 5 / 6 v 6; no money moves when the booker paid for everyone
- ✓ Debt payments add no new fee
- ✓ Cash player cancelling: the €0.45 fee is kept after the first hour
- ✓ Credit expires after 12 months (pending legal advice)
- ✓ Gipedo Pano: €0.45 per player fee (€0.55 until 4 December), result confirmation, no-opponent and pull-out rules
- ✓ Weather thresholds, and the venue nudge at least 12 hours before kickoff

### Build order

Each step is one pull request with its tests. The safety base comes first because everything else depends on it. The step-by-step Claude Code prompts are in 14 Futty – Claude Code Prompts.
1.  **Test setup in CI, plus the server checks:** player numbers, 7/14-day windows, Cyprus time, slot checks, the live/not-live switch.
2.  **The three booking modes and fees:** €0.55 / €0.80 / Premium €0 (since 4 December €0.45 however you pay); taking money at +1 hour; non-refundable late bookings; the booker's guarantee hold.
3.  **Cancellations:** the timings, the venue-credit record, venue cancellations, and the record of what Futty owes each venue.
4.  **Collection 2 hours after the match:** top-ups, the booker's hold, debt and the debt block. The 3-hour auto-cancel is removed.
5.  **The venue dashboard:**
    - the cash roster and ticking;
    - debt and credit views;
    - blocking pitches;
    - condition warnings;
    - the 6 v 6 setting.
6.  **6 v 6 on the booking form**, and switching.
7.  **Gipedo Pano fixes**, and switching settlement on.
8.  **Weather** with WeatherKit.
9.  **Premium:** €4.99 (decided 22 November), 14 / 7 days, updated in the app and in the Futty AI's answers.

**Timing risk:** this is about two weeks of focused work, and code-complete is Friday 20 November. If it slips, steps 8 and 6 (weather, switching) can follow straight after the App Store submission without touching any money rules.

### Founder tasks that unblock the build
- ☐ Panos: create a WeatherKit key in Apple Developer (Certificates, Identifiers & Profiles, Keys)
- ☐ Panos: set the Premium subscription to €4.99 in App Store Connect and Google Play (decided 22 November)
- ☐ Panos: fix the live Stripe account details before any real payment
- ☐ Owner to name: legal advice on venue credit and the terms (decisions doc \#16, G)
