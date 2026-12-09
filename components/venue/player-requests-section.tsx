// N2: teams that asked the venue for a player (spec 13 "Booking modes": "ask
// the venue for a player"). The dashboard has no to-do list, so this section
// stands in for one (Anghelo, 6 December; Panos to confirm): each open
// request, soonest first, with "Offer a player", which opens that booking's
// sheet with the name field open. An offer against an open request is
// accepted at once (decision 4). Nothing here shows or sends an amount.
import { View } from 'react-native';

import { FactPill, FactRow } from '@/components/booking/booking-pills';
import { useTextScale } from '@/components/games/use-text-scale';
import { Button, ListRow, SectionHeader } from '@/components/ui';
import { radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { dayTitle, hhmm, playerRequestFacts, type OpenPlayerRequest } from '@/lib/venue-today';

export type PlayerRequestsSectionProps = {
  requests: OpenPlayerRequest[];
  /** Cyprus today, for "Today" / "Tomorrow". */
  today: string;
  onOffer: (request: OpenPlayerRequest) => void;
};

export function PlayerRequestsSection({ requests, today, onOffer }: PlayerRequestsSectionProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  // From 120% text the button moves under the name, so the name never squeezes.
  const { large } = useTextScale();
  if (requests.length === 0) return null;
  return (
    <View style={styles.section} testID="player-requests">
      <SectionHeader title={t('venueToday.requests.title')} />
      {requests.map((request) => {
        const offer = (
          <Button
            testID={`offer-for-request-${request.id}`}
            label={t('venueToday.requests.offer')}
            variant="secondary"
            size="sm"
            accessibilityLabel={t('venueToday.requests.offerToLabel', { name: request.requested_by })}
            onPress={() => onOffer(request)}
          />
        );
        return (
          <View key={request.id} style={styles.card} testID={`player-request-${request.id}`}>
            <ListRow
              variant="pill"
              title={request.requested_by}
              leading={{ icon: 'person.fill' }}
              trailing={large ? undefined : offer}
            />
            <FactRow>
              <FactPill label={dayTitle(request.booking_day, today)} />
              <FactPill label={`${hhmm(request.start_time)}–${hhmm(request.end_time)}`} />
              {playerRequestFacts(request).map((fact) => (
                <FactPill key={fact} label={fact} />
              ))}
            </FactRow>
            {large ? (
              <View style={styles.under} testID={`player-request-under-${request.id}`}>
                {offer}
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  section: { gap: space.sm },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: space.md, gap: space.sm },
  under: { flexDirection: 'row' },
}));
