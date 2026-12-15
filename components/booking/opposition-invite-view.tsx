// Side B's accept screen (B3; spec 13 "Invites, after payment"): what,
// when, where and side B's price or hold, from my_opposition_invites; then
// "Accept as captain" and the way side B pays. Paying (or holding) within the
// payment window makes the acceptance stick; the screen does that.
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { ChoiceCard } from '@/components/booking/checkout-choice';
import { payLabel } from '@/components/booking/checkout-parts';
import { TeamNameLink } from '@/components/match/name-links';
import { FactPill, FactRow, formatFact } from '@/components/booking/booking-pills';
import { Banner, Button, EmptyState, SkeletonBlock, SkeletonText, StickyActionBar, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';
import type { OppositionInvite } from '@/lib/booking-opposition';
import { sideBPriceText } from '@/lib/booking-posts';
import { slotLabel, type LoadState } from '@/lib/booking-search';
import { guaranteeLine, wayLine, type WayToPay } from '@/lib/booking-v2';
import { t as translate, useTranslation } from '@/lib/i18n';
import { hoursWords, ruleText } from '@/lib/rules';
import { formatEuros } from '@/lib/money/format';

type Mode = 'pay_all' | 'each_pays_responsible';

export type OppositionInviteViewProps = {
  state: LoadState<OppositionInvite>;
  onRetry: () => void;
  onPay: (mode: Mode) => void;
  paying: boolean;
  error: string | null;
  /** The server already made him side B's captain: the way to pay is fixed. */
  accepted: boolean;
};

// N4b-4b: each way's title is a key (the glossary's «Πληρωμή για όλους» and
// «Πληρωμή μόνο για μένα»).
const WAYS: { way: WayToPay; mode: Mode; titleKey: string; testID: string }[] = [
  { way: 'pay_all', mode: 'pay_all', titleKey: 'stats.opponent.offer.payAll', testID: 'opposition-way-pay-all' },
  { way: 'pay_for_myself', mode: 'each_pays_responsible', titleKey: 'stats.opponent.offer.payMine', testID: 'opposition-way-each-pays' },
];

export function OppositionInviteView(props: OppositionInviteViewProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { state } = props;
  if (state.status === 'loading') {
    return (
      <View style={styles.screen}>
        <View style={styles.content}>
          <SkeletonText lines={2} variant="headline" />
          <SkeletonBlock width="100%" height={120} />
        </View>
      </View>
    );
  }
  if (state.status === 'error') {
    return (
      <View style={styles.screen}>
        <EmptyState
          icon="exclamationmark.circle.fill"
          message={state.message}
          action={{ label: t('ui.tryAgain'), onPress: props.onRetry }}
        />
      </View>
    );
  }
  return <InviteReady {...props} invite={state.data} />;
}

function InviteReady({ invite, onPay, paying, error, accepted }: Omit<OppositionInviteViewProps, 'state' | 'onRetry'> & { invite: OppositionInvite }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [accepting, setAccepting] = useState(accepted);
  const [mode, setMode] = useState<Mode | null>(null);
  // B1d: on a Losers pay game side B's prices are its holds.
  const losers = invite.losers_pay === true;
  const allCents = losers ? (invite.losers_pay_all_cents ?? 0) : invite.pay_all_cents;
  const eachCents = losers ? (invite.losers_each_pays_cents ?? 0) : invite.each_pays_cents;
  const amount = mode === 'pay_all' ? allCents : mode ? eachCents : null;
  const choose = (m: Mode) => {
    if (!accepted) setMode(m);
  };

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.group}>
          <Text variant="title" accessibilityRole="header">
            {invite.venue_name}
          </Text>
          <Text variant="body" tone="inkMuted" tabular>
            {slotLabel(invite.booking_day, invite.start_time, invite.end_time)}
          </Text>
          {/* R5a: one fact per grey pill. Re-check N7: the pitch, then the
              booking detail's format pill («5x5», «5x5 · 6x6» for 6 a side
              on a 5-a-side pitch), each keyed by what it is, not its words. */}
          <View testID="opposition-invite-facts">
            <FactRow>
              {invite.pitch_label ? <FactPill key="pitch" testID="opposition-fact-pitch" label={invite.pitch_label} /> : null}
              <FactPill key="format" testID="opposition-fact-format" label={formatFact(invite.format, invite.side_players)} />
            </FactRow>
          </View>
          {/* S22 (b): side A's team opens its page; with no id it stays text. */}
          {invite.side_a_team_name && invite.side_a_team_id ? (
            <TeamNameLink
              teamId={invite.side_a_team_id}
              name={t('booking.opposition.against', { team: invite.side_a_team_name })}
              testID="opposition-side-a-team"
            />
          ) : invite.side_a_team_name ? (
            <Text variant="body" testID="opposition-side-a-team">
              {t('booking.opposition.against', { team: invite.side_a_team_name })}
            </Text>
          ) : null}
          {/* Bug hunt 15 December, bug 7: the same price, said the same way,
              as the post's card on Posts (the fee in, and per person). */}
          <Text variant="body" tabular testID="opposition-price">
            {sideBPriceText({ pay_all_cents: allCents, each_pays_cents: eachCents })}
          </Text>
        </View>

        {losers ? (
          <View testID="opposition-losers-pay">
            <Banner tone="info" title={t('push.codes.mode.losers_pay')} message={losersPaySettle()} />
          </View>
        ) : null}

        {invite.found && !accepted ? (
          <Banner tone="info" message={t('booking.opposition.found')} />
        ) : !accepting ? (
          <Button
            testID="opposition-accept"
            label={losers ? t('stats.opponent.offer.acceptLosersPay') : t('booking.opposition.acceptCaptain')}
            onPress={() => setAccepting(true)}
            fullWidth
          />
        ) : (
          <View style={styles.section}>
            <View style={styles.row}>
              {WAYS.map((w) => (
                <ChoiceCard
                  key={w.way}
                  testID={w.testID}
                  title={t(w.titleKey)}
                  price={formatEuros(w.way === 'pay_all' ? allCents : eachCents)}
                  line={wayLine('half', w.way)}
                  selected={mode === w.mode}
                  locked={accepted}
                  onPress={() => choose(w.mode)}
                />
              ))}
            </View>
            {mode === 'each_pays_responsible' && !losers ? (
              <Text variant="callout" tone="inkMuted">
                {guaranteeLine(invite.guarantee_cents)}
              </Text>
            ) : null}
            {losers && mode ? (
              <Text testID="opposition-losers-hold" variant="callout" tone="inkMuted">
                {losersPayHoldLine(invite, mode)}
              </Text>
            ) : null}
          </View>
        )}

        {error ? (
          <View testID="opposition-error">
            <Banner tone="danger" message={error} />
          </View>
        ) : null}
      </ScrollView>
      {accepting && !(invite.found && !accepted) ? (
        <StickyActionBar
          actionTestID="opposition-pay"
          totalCents={amount ?? undefined}
          actionLabel={amount !== null ? payLabel(amount) : t('booking.opposition.chooseWhoPays')}
          loading={paying}
          disabled={mode === null || paying}
          onPress={() => {
            if (mode) onPay(mode);
          }}
        />
      ) : null}
    </View>
  );
}

/** B1d (spec 13 "Losers pay", "Settlement as today"): the losing side's
 *  holds are taken, the winner's released, a draw or dispute takes half of
 *  every hold. S23a: one line of at most 10 words. */
export function losersPaySettle(): string {
  return translate('booking.opposition.settle');
}

/** B1d: side B sees its hold before accepting, from the server's amounts
 *  (the way's price shows each player's hold). One line, under the ways. */
export function losersPayHoldLine(invite: OppositionInvite, mode: Mode): string {
  if (mode === 'pay_all') return translate('booking.v2.losersAll', { amount: formatEuros(invite.losers_pay_all_cents ?? 0) });
  const spot = formatEuros(invite.losers_spot_cents ?? 0);
  return ruleText(
    (r) => translate('booking.opposition.holdSpot', { hours: hoursWords(r.gipedo_opponent_hours), amount: spot }),
    translate('booking.opposition.holdSpotAny', { amount: spot }),
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg, gap: space.xl, paddingBottom: space.xxl },
  section: { gap: space.md },
  group: { gap: space.xs },
  row: { flexDirection: 'row', gap: space.md },
}));
