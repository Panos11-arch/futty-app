// The venue dashboard's Credits list (P6d; docs/specs/13-payments-bookings.md
// "Venue credit"): each player's credit they can still spend at this venue,
// as venue_credit_list returned it, and each credit's amount left and its
// expiry as a Cyprus date. By name only. R5b (like 16 Payments): a row per
// player with their circle in front and the credit at the end in the
// positive colour, each credit's amount and expiry as a small pill. No total:
// the server sends none, and the app adds nothing up. R7b: credit a player
// bought here says so ("bought").
import { useCallback } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { Avatar, Banner, EmptyState, SkeletonBlock, Text } from '@/components/ui';
import { FactPill, FactRow } from '@/components/venue/venue-parts';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { t } from '@/lib/i18n';
import { spokenEuros } from '@/lib/payments-activity';
import { makeStyles } from '@/lib/theme';
import { useLoad } from '@/lib/booking-search';
import { formatEuros } from '@/lib/money/format';
import { cyprusDateOf, describeMoneyError, fetchCredits, formatDay, type CreditListItem } from '@/lib/venue-money';

// S22 (b): onOpen opens a player in the venue's customer screen.
export function CreditsView({ venueId, onOpen }: { venueId: string; onOpen?: (kind: 'player', id: string) => void }) {
  const load = useCallback(async () => {
    const { data, error } = await fetchCredits(venueId);
    if (error || !data) throw new Error(describeMoneyError(error?.message ?? ''));
    return data as CreditListItem[];
  }, [venueId]);
  const { state, reload } = useLoad(venueId, load);
  const styles = useStyles();

  return (
    <ScrollView contentContainerStyle={styles.content}>
      {state.status === 'loading' ? <SkeletonBlock width="100%" height={space.xxl * 8} /> : null}
      {state.status === 'error' ? (
        <Banner tone="danger" message={state.message} action={{ label: t('venueToday.sheet.tryAgain'), onPress: reload }} />
      ) : null}
      {state.status === 'ready' && state.data.length === 0 ? (
        <EmptyState icon="creditcard.fill" message={t('venueMoney.credits.empty')} />
      ) : null}
      {state.status === 'ready'
        ? state.data.map((p) => (
            <Pressable
              key={p.profile_id}
              testID={`credit-${p.profile_id}`}
              disabled={!onOpen}
              accessibilityRole={onOpen ? 'button' : undefined}
              onPress={onOpen ? () => onOpen('player', p.profile_id) : undefined}
              accessibilityLabel={
                onOpen
                  ? t('venueMoney.credits.openSpoken', { name: p.name, amount: spokenEuros(p.available_cents) })
                  : `${p.name}, ${spokenEuros(p.available_cents)}`
              }
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
              <View style={styles.head}>
                <Avatar name={p.name} size={controlSize.circle.md} />
                <Text variant="headline" style={styles.name}>
                  {p.name}
                </Text>
                <Text variant="headline" tone="positive" tabular>
                  {formatEuros(p.available_cents)}
                </Text>
              </View>
              <FactRow>
                {p.credits.map((c) => (
                  <FactPill
                    key={c.credit_id}
                    testID={`credit-${c.credit_id}`}
                    label={creditPill(c)}
                  />
                ))}
              </FactRow>
            </Pressable>
          ))
        : null}
    </ScrollView>
  );
}

/** "€3.00 · expires Fri 1 Jan 2027"; bought here: "€50.00 · bought · expires …". */
export function creditPill(c: CreditListItem['credits'][number]): string {
  const expires = t('venueMoney.credits.expires', { day: formatDay(cyprusDateOf(c.expires_at)) });
  const bought = c.source === 'purchased' ? t('venueMoney.credits.bought') : null;
  return [formatEuros(c.remaining_cents), bought, expires].filter(Boolean).join(' · ');
}

const useStyles = makeStyles(({ colors }) => ({
  content: { padding: space.lg, gap: space.md, paddingBottom: space.xxl * 2 },
  row: { backgroundColor: colors.surface, borderRadius: radius.card, padding: space.md, gap: space.sm },
  pressed: { backgroundColor: colors.fill },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap' },
  name: { flex: 1, minWidth: space.xxl * 3 },
}));
