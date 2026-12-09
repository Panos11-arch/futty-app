// Match found (Futty Redesign 2, R4b): Community's score block (both team
// circles and names, "vs" in the small night pill) or "Pitch booked", then
// the venue, city, day and time as grey pills, one fact each.
import { View } from 'react-native';

import { ScorePill } from '@/components/competition/score-pill';
import { factsOf } from '@/components/match/competition-row';
import { Avatar } from '@/components/ui/avatar';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { keepLastWords } from '@/lib/community-feed';
import { makeStyles } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';

function TeamBadge({ name }: { name: string }) {
  const styles = useStyles();
  return (
    <View style={styles.badgeCol}>
      <Avatar name={name} size={controlSize.circle.quick} />
      <Text variant="headline" style={styles.center}>
        {keepLastWords(name)}
      </Text>
    </View>
  );
}

/** "Team A vs Team B" (a matched "need opposition" post, or an 'agreed'
 *  league fixture) or a plain booking's venue/format — same screen either
 *  way ("Match found" / Fixture Confirmed). */
export function FixtureConfirmedCard({
  teamAName,
  teamBName,
  bookingFormat,
  venueName,
  whenLabel,
  paymentModeLabel,
}: {
  /** Both set → team-vs-team fixture. Neither set → plain booking, shows
   *  bookingFormat instead. */
  teamAName?: string | null;
  teamBName?: string | null;
  bookingFormat?: string | null;
  /** "Arena · Nicosia": shown as two pills. */
  venueName?: string | null;
  /** "Sat 12 Dec · 19:00": shown as two pills. */
  whenLabel?: string | null;
  /** "Gipedo Pano: loser pays the full pitch" — squad-matched opposition
   *  posts only (see supabase/gipedo-pano-payments.sql); null/undefined for
   *  a normal split-payment match, which gets no extra callout here. */
  paymentModeLabel?: string | null;
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  const isFixture = !!teamAName && !!teamBName;
  const facts = [...factsOf(venueName ?? ''), ...factsOf(whenLabel ?? '')];

  return (
    <View style={styles.wrap}>
      {isFixture ? (
        <View style={styles.matchupRow}>
          <TeamBadge name={teamAName!} />
          <ScorePill text={t('match.fixtures.vs')} accessibilityLabel={t('match.fixtures.versus')} testID="fixture-confirmed-vs" />
          <TeamBadge name={teamBName!} />
        </View>
      ) : (
        <View style={styles.bookingBlock}>
          <Text variant="title" style={styles.center}>
            {t('match.found.pitchBooked')}
          </Text>
          {bookingFormat ? <StatusPill label={bookingFormat} size="sm" testID="fixture-confirmed-format" /> : null}
        </View>
      )}

      {paymentModeLabel ? (
        <StatusPill label={paymentModeLabel} tone="info" size="sm" testID="fixture-confirmed-payment-mode" />
      ) : null}

      {facts.length > 0 ? (
        <View style={styles.details} testID="fixture-confirmed-facts">
          {facts.map((fact, i) => (
            <StatusPill key={`${i}-${fact}`} label={fact} size="sm" testID="fixture-confirmed-fact" />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  wrap: { alignItems: 'center', gap: space.lg, alignSelf: 'stretch' },
  matchupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    alignSelf: 'stretch',
    padding: space.md,
    borderRadius: radius.card,
    backgroundColor: colors.fill,
  },
  badgeCol: { alignItems: 'center', gap: space.sm, flex: 1 },
  center: { textAlign: 'center' },
  bookingBlock: { alignItems: 'center', gap: space.sm },
  details: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.xs },
}));
