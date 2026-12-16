// S20C: the "You've been matched" card as a pop-up inside Home (image 06),
// once per offer (lib/match/use-opponent-offer-popup.ts). A Modal of Home's
// own, so app/_layout.tsx doesn't change. Moving on to another screen waits
// for the Modal to go on iOS, which can't push under a Modal.
import { usePaymentSheet } from '@stripe/stripe-react-native';
import { router, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { space } from '@/constants/futty-theme';
import type { PaymentSheet } from '@/lib/booking-checkout';
import type { BookingNavigator } from '@/lib/booking-navigation';
import { useNow } from '@/lib/booking-search';
import { useOpponentOffer } from '@/lib/match/use-opponent-offer';
import { useOpponentOfferPopup } from '@/lib/match/use-opponent-offer-popup';
import { makeStyles } from '@/lib/theme';
import { useScreenCover } from '@/lib/screen-covers';

import { OpponentOfferCard } from './opponent-offer-card';

/** I1: onBusyChange(true) while it checks for an offer or shows one, and
 *  false once its Modal has gone (onClosed), so Home's invite pop-up waits:
 *  iOS shows one Modal at a time. */
export function OpponentOfferPopup({ onBusyChange }: { onBusyChange?: (busy: boolean) => void } = {}) {
  const { offerId, checking, dismiss } = useOpponentOfferPopup();
  const busy = checking || offerId !== null;
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  if (!offerId) return null;
  return <OfferModal offerId={offerId} onClosed={dismiss} />;
}

function OfferModal({ offerId, onClosed }: { offerId: string; onClosed: () => void }) {
  useScreenCover(true);
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { initPaymentSheet, presentPaymentSheet } = usePaymentSheet();
  const sheet: PaymentSheet = useMemo(
    () => ({ init: (p) => initPaymentSheet(p), present: () => presentPaymentSheet() }),
    [initPaymentSheet, presentPaymentSheet],
  );
  const next = useRef<Href | null>(null);
  const [visible, setVisible] = useState(true);

  const finish = useCallback(() => {
    const href = next.current;
    next.current = null;
    onClosed();
    if (href) router.push(href);
  }, [onClosed]);

  // Close, then go: on iOS once the Modal has gone (onDismiss), elsewhere at once.
  const goAfterClose = useCallback(
    (href: Href | null) => {
      next.current = href;
      setVisible(false);
      if (Platform.OS !== 'ios') finish();
    },
    [finish],
  );

  const nav: BookingNavigator = useMemo(() => ({ push: (h) => goAfterClose(h), replace: (h) => goAfterClose(h) }), [goAfterClose]);
  const close = useCallback(() => goAfterClose(null), [goAfterClose]);
  const offer = useOpponentOffer(offerId, sheet, nav, close);
  const now = useNow().getTime();

  return (
    <Modal
      transparent
      visible={visible}
      animationType="fade"
      onRequestClose={close}
      onDismiss={Platform.OS === 'ios' ? finish : undefined}
      testID="opponent-offer-popup">
      <View style={styles.scrim}>
        <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + space.xl, paddingBottom: insets.bottom + space.xl }]}>
          <OpponentOfferCard
            state={offer.state}
            now={now}
            busy={offer.busy}
            error={offer.error}
            waiting={offer.waiting}
            onRetry={offer.reload}
            onDecline={offer.decline}
            onAccept={offer.accept}
            onPay={offer.payNow}
            onOpenTeam={(teamId) => goAfterClose({ pathname: '/team-profile', params: { teamId } })}
            onClose={close}
          />
        </ScrollView>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  scrim: { flex: 1, backgroundColor: colors.scrim },
  content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: space.lg },
}));
