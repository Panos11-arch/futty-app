// The next booking on Home (docs/specs/15-design.md section 5): venue photo,
// day and time in Cyprus time, format, who's in and who hasn't paid, and a
// weather chip slot; S5A adds small amenity icons and "After-game offers"
// when the venue has entered them.
//
// Contract 5 in docs/specs/06-coding.md: P5 rebuilt U3's placeholder here,
// keeping the export names and props, so Home needs no change. Who's in and
// who hasn't paid come from booking_detail(booking.id): names and paid state
// only, never amounts. If that can't load, the card shows without them.
// Tapping opens the booking's detail (/booking/{id}) unless the caller passes
// its own onPress. R2 (Futty Redesign 2, 04 Home): the same look as Games
// needing players: a circle, the venue, a grey pill per fact.
//
// P4b-HOME: a confirmed La Rouleta adds a "Games and table" row at the
// bottom that opens the La Rouleta page (as the booking and match pages do).
// The row sits next to the card's pressable, never inside it, so each tap
// goes to one of them on iPhone and Android, and VoiceOver reaches both
// (my call). Any other booking, and while the check loads or if it fails:
// the card as before.
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useCallback, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { FactPill } from '@/components/booking/booking-pills';
import { TintCircle } from '@/components/home/tint-circle';
import { WhenPill } from '@/components/home/when-pill';
import { initials } from '@/components/ui/avatar';
import { AvatarStack, type AvatarStackPerson } from '@/components/ui/avatar-stack';
import { Card } from '@/components/ui/card';
import type { Feature } from '@/components/ui/feature-colours';
import { ListRow } from '@/components/ui/list-row';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { AmenityIcons } from '@/components/venue/venue-extras';
import { radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';
import { openBookingDetail } from '@/lib/booking-navigation';
import type { AvatarLook } from '@/lib/avatar';
import { fetchBookingRoster, useLoad, whoHasntPaid, type RosterEntry } from '@/lib/booking-search';
import { cyprusWallTime } from '@/lib/calendar/cyprus-time';
import { cityLabel } from '@/lib/city-label';
import { t as translate, useTranslation } from '@/lib/i18n';
import { gameFormatLabel } from '@/lib/i18n/game-format';
import { formatKickoff, formatMatchDate } from '@/lib/match/format';
import { useBookingLaRouletaConfirmed } from '@/lib/match/use-match-la-rouleta';
import { fetchVenueExtras } from '@/lib/venue-extras';
import type { MyBooking } from '@/lib/use-my-bookings';

export type NextBookingCardProps = {
  booking: Pick<MyBooking, 'id' | 'venue_id' | 'booking_day' | 'start_time' | 'end_time' | 'format'>;
  /** Null while venues load or when the venue isn't found. */
  venue: { name: string; city: string; photoUrl?: string | null } | null;
  /** What a tap does. Without it, the booking's detail opens. */
  onPress?: () => void;
  /** Weather chip slot (P11). Nothing renders until one is passed in. */
  weather?: ReactNode;
  /** The venue photo block (or its initials). Home turns it off (image 01;
   *  asked by Dimitris, 26 November); every other screen keeps it. */
  showPhoto?: boolean;
  testID?: string;
  /** A feature's hairline on the card (Home's Upcoming matches: pitches). */
  feature?: Feature;
  /** The player's own name and avatar look, for their avatar in who's in
   *  (Home passes it from the profile). Without it: their name's initial. */
  me?: { name: string | null; kit: AvatarLook | null } | null;
};

/** Who's in, for the avatar stack. My row shows my name and my avatar look,
 *  never "You" (community polish: Home drew a "Y"). */
export function rosterPeople(
  players: Pick<RosterEntry, 'share_id' | 'is_me' | 'name' | 'username'>[],
  me?: NextBookingCardProps['me'],
): AvatarStackPerson[] {
  return players.map((p) => ({
    id: p.share_id,
    name: p.name ?? p.username ?? (p.is_me ? me?.name : null) ?? translate('venuePage.player'),
    kit: p.is_me ? (me?.kit ?? null) : null,
  }));
}

/** "Sat 14 Nov · 19:00–20:00" in Cyprus time, whatever the phone's zone. */
export function bookingWhen(booking: Pick<MyBooking, 'booking_day' | 'start_time' | 'end_time'>): string {
  const start = cyprusWallTime(booking.booking_day, booking.start_time).toISOString();
  const end = cyprusWallTime(booking.booking_day, booking.end_time).toISOString();
  return `${formatMatchDate(start)} · ${formatKickoff(start)}–${formatKickoff(end)}`;
}

export function NextBookingCard({ booking, venue, onPress, weather, showPhoto = true, testID, me, feature }: NextBookingCardProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const name = venue?.name ?? t('home.logScore.bookedVenue');
  const when = bookingWhen(booking);
  const loadRoster = useCallback(() => fetchBookingRoster(booking.id), [booking.id]);
  const roster = useLoad(booking.id, loadRoster);
  const players = roster.state.status === 'ready' ? roster.state.data : [];
  const unpaid = whoHasntPaid(players);
  // S5A: the venue's amenities and whether it has after-game offers; the
  // card shows without them if they can't load.
  const loadExtras = useCallback(() => fetchVenueExtras(booking.venue_id), [booking.venue_id]);
  const extras = useLoad(`extras:${booking.venue_id}`, loadExtras);
  const atVenue = extras.state.status === 'ready' ? extras.state.data : null;
  const rouleta = useBookingLaRouletaConfirmed(booking.id);
  const open = onPress ?? (() => openBookingDetail(booking.id, router));
  const label = t('booking.nextGame.label', { name, when });

  const content = (
    <>
      {!showPhoto ? null : venue?.photoUrl ? (
        <Image source={{ uri: venue.photoUrl }} contentFit="cover" accessibilityLabel={t('ui.photoOf', { name })} style={styles.photo} />
      ) : (
        <View testID="next-game-photo-placeholder" style={[styles.photo, styles.placeholder]}>
          <Text variant="display" tone="inkMuted">
            {initials(name)}
          </Text>
        </View>
      )}
      <View style={styles.body}>
        <View style={styles.titleRow}>
          <TintCircle icon="soccerball" tone="night" />
          <Text variant="headline" style={styles.titleText}>
            {name}
          </Text>
          {weather ? <View testID="next-game-weather">{weather}</View> : null}
        </View>
        <View testID="next-game-facts" style={styles.facts}>
          <WhenPill label={when} />
          <FactPill label={gameFormatLabel(booking.format)} />
          {/* Android retest (14 December): a city is never cut; at large text it wraps. */}
          {venue?.city ? <FactPill label={cityLabel(venue.city)} wrap /> : null}
        </View>
        {atVenue && (atVenue.amenities.length > 0 || atVenue.hasAfterGameOffers) ? (
          <View style={styles.rosterRow}>
            <AmenityIcons testID="next-game-amenities" amenities={atVenue.amenities.map((kind) => ({ kind }))} max={4} />
            {atVenue.hasAfterGameOffers ? (
              <Text variant="caption" tone="inkMuted">
                {t('booking.nextGame.afterGame')}
              </Text>
            ) : null}
          </View>
        ) : null}
        {players.length > 0 ? (
          <View testID="next-game-roster" style={styles.roster}>
            <AvatarStack people={rosterPeople(players, me)} />
            <Text variant="callout" tone="inkMuted" tabular>
              {t('booking.nextGame.playersIn', { players: players.length })}
            </Text>
          </View>
        ) : null}
        {unpaid.length > 0 ? (
          <View testID="next-game-unpaid" style={styles.rosterRow}>
            <StatusPill status="unpaid" />
            <Text variant="callout" style={styles.titleText}>
              {t('booking.nextGame.notPaid', { names: unpaid.join(', ') })}
            </Text>
          </View>
        ) : null}
      </View>
    </>
  );

  if (!rouleta) {
    return (
      <Card testID={testID} padded={false} onPress={open} accessibilityLabel={label} feature={feature}>
        {content}
      </Card>
    );
  }
  return (
    <Card padded={false} feature={feature}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={open}
        style={({ pressed }) => pressed && styles.pressed}
      >
        {content}
      </Pressable>
      <View style={styles.rouleta}>
        <ListRow
          variant="pill"
          title={t('laRouleta.games.row')}
          leading={{ icon: 'trophy.fill' }}
          chevron
          onPress={() => router.push({ pathname: '/la-rouleta-games', params: { bookingId: booking.id } })}
          testID="next-game-la-rouleta-row"
        />
      </View>
    </Card>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  photo: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
  },
  placeholder: { backgroundColor: colors.canvas, alignItems: 'center', justifyContent: 'center' },
  body: { padding: space.lg, gap: space.md },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  titleText: { flex: 1 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  // The player circles, "4 in" under them.
  roster: { alignItems: 'flex-start', gap: space.sm },
  rosterRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  // P4b-HOME: the La Rouleta row under the body, inside the card's padding.
  rouleta: { paddingHorizontal: space.sm, paddingBottom: space.sm },
  // The same pressed look as Card's.
  pressed: { opacity: 0.9 },
}));
