// Home's "Featured event" (Futty Redesign 2, 04 Home): the one night panel for the event
// lib/featured-event.ts picks. A tournament (S10B) shows its team count,
// format and entry fee (the server's cents, shown only), and the server's
// sign-up status (the same field the tournament page shows): "Coming soon"
// until sign-up opens and "Join" after; a league shows its format and start
// day, with Join. Both go through featuredEventRoute. Hidden while loading,
// on an error and when there is none: it is never an empty card.
//
// Home polish (Panos, 11 December; spec 15 section 0.2.1): the type
// (Tournament, League) is a leagues pill on its Soft and the sign-up status a
// plain grey fact pill: one fact per pill. The trophy circle takes the leagues
// tone and the section header the events circle; green stays only on Join.
//
// Android bug hunt 12 Dec (bug 10): a tap anywhere on the card opens the
// event (the same route as Join), not only the button.
import { router } from 'expo-router';
import { View } from 'react-native';

import { FactPill, FactRow } from '@/components/booking/booking-pills';
import { useReloadOn } from '@/components/home/refresh';
import { FeaturePill } from '@/components/home/tint-circle';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FEATURE_LOOK } from '@/components/ui/feature-colours';
import { ICON } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { SectionHeader } from '@/components/ui/section-header';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { cyprusWallTime } from '@/lib/calendar/cyprus-time';
import { type FeaturedEvent as Event, featuredEventRoute } from '@/lib/featured-event';
import { formatMatchDate } from '@/lib/match/format';
import { entryFeeAmount, signUpLabel } from '@/lib/match/tournament-api';
import { t, useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { gameFormatLabel } from '@/lib/i18n/game-format';
import { makeStyles, useTheme } from '@/lib/theme';
import { useFeaturedEvent } from '@/lib/use-featured-event';

function kindLabel(event: Event): string {
  return t(event.kind === 'league' ? 'home.featured.league' : 'home.featured.tournament');
}

/** A league is featured only in sign-up; a tournament shows the server's status. */
function statusLabel(event: Event): string {
  return signUpLabel(event.kind === 'league' ? 'open' : event.signUp);
}

/** A league: the format (in the language shown) and the Cyprus start day. A tournament: "16 teams",
 *  the format and "€12 per player", without the fee when there is none. */
export function featuredEventFacts(event: Event): string[] {
  if (event.kind === 'tournament') {
    // No team limit (the EFEK tournament): no teams pill, never "null teams".
    const parts = [...(event.maxTeams === null ? [] : [tCount('home.featured.teams', event.maxTeams)]), gameFormatLabel(event.format)];
    if (event.entryFeeCents > 0) parts.push(entryFeeAmount(event.entryFeeCents));
    return parts;
  }
  return [gameFormatLabel(event.format), formatMatchDate(cyprusWallTime(event.startDate, '12:00').toISOString())];
}

export function FeaturedEvent({ refreshSignal }: { refreshSignal: number }) {
  const styles = useStyles();
  const { colors } = useTheme();
  useTranslation();
  const featured = useFeaturedEvent();

  useReloadOn(refreshSignal, featured.reload);

  if (featured.status !== 'ready' || !featured.event) return null;
  const event = featured.event;
  const open = () => router.push(featuredEventRoute(event));
  const comingSoon = event.kind === 'tournament' && event.signUp === 'not_open';

  return (
    <View style={styles.section}>
      <SectionHeader title={t('home.featured.title')} feature="events" icon="flag.fill" />
      {/* Bug hunt 12 Dec (bug 10): the whole card opens the event, as Join does. */}
      <Card
        testID="home-featured-event"
        tone="night"
        style={styles.card}
        onPress={open}
        accessibilityLabel={t('home.featured.cardLabel', { name: event.name, kind: kindLabel(event), status: statusLabel(event) })}>
        <View style={styles.top}>
          <View style={styles.words}>
            <View style={styles.pills}>
              <FeaturePill testID="home-featured-kind" label={kindLabel(event)} feature="leagues" />
              <FactPill testID="home-featured-status" label={statusLabel(event)} onNight wrap />
            </View>
            <Text variant="title" tone="onNight">
              {event.name}
            </Text>
          </View>
          <View
            testID="home-featured-mark"
            style={[styles.mark, { backgroundColor: colors[FEATURE_LOOK.leagues.soft] }]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants">
            <IconSymbol name="trophy.fill" size={ICON.large} color={colors[FEATURE_LOOK.leagues.ink]} />
          </View>
        </View>
        <FactRow>
          {featuredEventFacts(event).map((fact) => (
            <FactPill key={fact} label={fact} onNight />
          ))}
        </FactRow>
        <View style={styles.action}>
          {comingSoon ? (
            // Image 01: an outline on night, not the green main action.
            <View style={styles.outline}>
              <Button
                testID="home-featured-coming-soon"
                label={t('home.featured.comingSoon')}
                variant="dark"
                onPress={open}
                accessibilityHint={event.name}
              />
            </View>
          ) : (
            <Button testID="home-featured-join" label={t('home.featured.join')} onPress={open} accessibilityHint={event.name} />
          )}
        </View>
      </Card>
    </View>
  );
}

const useStyles = makeStyles(({ colors, hairline }) => ({
  section: { gap: space.md },
  card: { gap: space.md, borderRadius: radius.hero, padding: space.xl },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  words: { flex: 1, gap: space.sm },
  pills: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  mark: {
    width: controlSize.circle.quick,
    height: controlSize.circle.quick,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  action: { flexDirection: 'row', marginTop: space.xs },
  outline: { borderWidth: hairline * 2, borderColor: colors.onNightMuted, borderRadius: radius.pill },
}));
