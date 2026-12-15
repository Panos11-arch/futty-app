import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { FixtureConfirmedCard } from '@/components/fixture-confirmed-card';
import { PopupModal } from '@/components/popup-modal';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { SkeletonBlock, SkeletonText } from '@/components/ui/skeleton';
import { space } from '@/constants/futty-theme';
import { cyprusWallTime } from '@/lib/calendar/cyprus-time';
import { formatFixtureWhen, getFixture } from '@/lib/fixtures';
import { cityLabel } from '@/lib/city-label';
import { t as translate, useTranslation } from '@/lib/i18n';
import { formatMatchWhen } from '@/lib/match/format';
import { describePaymentMode } from '@/lib/squads';
import { supabase } from '@/lib/supabase';

type CardState =
  | { status: 'loading' }
  | { status: 'error'; message: string; canRetry: boolean }
  | {
      status: 'ready';
      teamAName: string | null;
      teamBName: string | null;
      bookingFormat: string | null;
      venueName: string | null;
      whenLabel: string | null;
      paymentModeLabel: string | null;
    };

/** "Sat 14 Nov · 19:00" in Cyprus time, from a booking's Cyprus day and
 *  start time (Postgres "HH:MM:SS"), whatever the phone's time zone. */
function bookingWhenLabel(day: string, time: string): string | null {
  try {
    return formatMatchWhen(cyprusWallTime(day, time).toISOString());
  } catch {
    return null;
  }
}

/** "Match found" — shown for a matched "need opposition" squad post
 *  (kind=squad), an 'agreed' league fixture (kind=league), or a plain
 *  booking (kind=booking, no opponent). Reached from a notification tap
 *  (app/notifications.tsx), right after booking/joining completes, or a
 *  direct link elsewhere; all render through the same PopupModal shell as
 *  every other popup (items 1 & 2). Times are Cyprus time (Asia/Nicosia),
 *  whatever the phone's time zone. */
export default function FixtureConfirmedScreen() {
  const { t } = useTranslation();
  const { kind, id } = useLocalSearchParams<{ kind: string; id: string }>();
  const [state, setState] = useState<CardState>({ status: 'loading' });
  // Bumped by "Try again" to run the same load again.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const fail = (message: string) => setState({ status: 'error', message, canRetry: true });

    async function load() {
      if (!id) {
        // Nothing to load, so nothing to retry.
        setState({ status: 'error', message: translate('match.found.missingBooking'), canRetry: false });
        return;
      }

      if (kind === 'league') {
        const { data, error } = await getFixture(id);
        if (!active) return;
        if (error || !data) {
          fail(error?.message ?? translate('match.found.fixtureNotFound'));
          return;
        }
        setState({
          status: 'ready',
          teamAName: data.home_team?.name ?? translate('match.found.homeTeam'),
          teamBName: data.away_team?.name ?? translate('match.found.awayTeam'),
          bookingFormat: null,
          venueName: data.venue ? `${data.venue.name} · ${cityLabel(data.venue.city)}` : null,
          whenLabel: formatFixtureWhen(data),
          paymentModeLabel: null,
        });
        return;
      }

      if (kind === 'booking') {
        const { data: booking, error: bookingError } = await supabase
          .from('venue_bookings')
          .select('venue_id, booking_day, start_time, format')
          .eq('id', id)
          .maybeSingle();

        if (!active) return;

        if (bookingError || !booking) {
          fail(bookingError?.message ?? translate('match.found.bookingNotFound'));
          return;
        }

        const { data: venue } = await supabase
          .from('venues')
          .select('name, city')
          .eq('id', booking.venue_id)
          .maybeSingle();

        if (!active) return;

        setState({
          status: 'ready',
          teamAName: null,
          teamBName: null,
          bookingFormat: booking.format,
          venueName: venue ? `${venue.name} · ${cityLabel(venue.city)}` : null,
          whenLabel: bookingWhenLabel(booking.booking_day, booking.start_time),
          paymentModeLabel: null,
        });
        return;
      }

      // kind === 'squad' — a "need opposition" post that's been matched.
      const { data: post, error: postError } = await supabase
        .from('squad_posts')
        .select('team_id, matched_team_id, venue_id, scheduled_at, format, payment_mode')
        .eq('id', id)
        .maybeSingle();

      if (!active) return;

      if (postError || !post || !post.team_id || !post.matched_team_id) {
        fail(postError?.message ?? translate('match.found.fixtureNotFound'));
        return;
      }

      const [{ data: teams }, { data: venue }] = await Promise.all([
        supabase.from('teams').select('id, name').in('id', [post.team_id, post.matched_team_id]),
        post.venue_id
          ? supabase.from('venues').select('name, city').eq('id', post.venue_id).maybeSingle()
          : Promise.resolve({ data: null as { name: string; city: string } | null }),
      ]);

      if (!active) return;

      const teamName = (teamId: string) => teams?.find((t) => t.id === teamId)?.name ?? translate('match.found.team');

      setState({
        status: 'ready',
        teamAName: teamName(post.team_id),
        teamBName: teamName(post.matched_team_id),
        bookingFormat: null,
        venueName: venue ? `${venue.name} · ${cityLabel(venue.city)}` : null,
        // scheduled_at is a timestamptz instant; shown in Cyprus time.
        whenLabel: post.scheduled_at ? formatMatchWhen(post.scheduled_at) : null,
        paymentModeLabel: describePaymentMode(post),
      });
    }

    load();
    return () => {
      active = false;
    };
  }, [kind, id, attempt]);

  function retry() {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }

  return (
    <PopupModal
      visible
      onClose={() => router.back()}
      title={t('match.found.title')}
      // R4c: the one main action at the bottom: a full-width 52 pt pill.
      footer={<Button label={t('match.found.viewBooking')} size="lg" fullWidth onPress={() => router.replace('/my-bookings')} />}>
      <View style={styles.center}>
        {state.status === 'loading' ? (
          <View testID="fixture-confirmed-skeleton" style={styles.skeleton}>
            <SkeletonBlock width={space.xxl * 2} height={space.xxl * 2} rounded="pill" />
            <SkeletonText lines={3} />
          </View>
        ) : null}
        {state.status === 'error' ? (
          <Banner
            tone="danger"
            message={state.message}
            action={state.canRetry ? { label: t('ui.tryAgain'), onPress: retry } : undefined}
          />
        ) : null}
        {state.status === 'ready' ? (
          <FixtureConfirmedCard
            teamAName={state.teamAName}
            teamBName={state.teamBName}
            bookingFormat={state.bookingFormat}
            venueName={state.venueName}
            whenLabel={state.whenLabel}
            paymentModeLabel={state.paymentModeLabel}
          />
        ) : null}
      </View>
    </PopupModal>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: space.xl,
  },
  skeleton: { alignSelf: 'stretch', alignItems: 'center', gap: space.lg },
});
