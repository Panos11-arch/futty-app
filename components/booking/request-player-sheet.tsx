// N2: the booker asks the venue for players (spec 13 "Booking modes": "ask
// the venue for a player"). He picks how many, 1 up to the empty spots the
// server allows (booking_venue_player_request's max_players); the server
// checks it again. No money line here: the venue hasn't named anyone yet,
// and spec 13's line is shown under the player once he's added (Anghelo, 6
// December). Words "How many players?" and "Send request" are my call.
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { StepButton } from '@/components/match/log-score/step-button';
import { Banner, Sheet, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

export type RequestPlayerSheetProps = {
  visible: boolean;
  /** The most he can ask for, from the server. */
  maxPlayers: number;
  onClose: () => void;
  /** Sends the request; resolves to an error message, or null once sent. */
  onRequest: (players: number) => Promise<string | null>;
};

export function RequestPlayerSheet({ visible, maxPlayers, onClose, onRequest }: RequestPlayerSheetProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [players, setPlayers] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Each time it opens: one player, no old error.
  useEffect(() => {
    if (visible) {
      setPlayers(1);
      setError(null);
    }
  }, [visible]);

  const most = Math.max(1, maxPlayers);

  async function send() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const message = await onRequest(players);
    setBusy(false);
    if (message) setError(message);
    else onClose();
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('booking.detail.askVenue')}
      primaryAction={{
        label: t('booking.playerRequest.send'),
        onPress: () => void send(),
        loading: busy,
        disabled: busy,
        testID: 'request-player-send',
      }}>
      <View style={styles.body} testID="request-player-sheet">
        <Text variant="headline" style={styles.centre}>
          {t('booking.playerRequest.howMany')}
        </Text>
        <View style={styles.stepper}>
          <StepButton
            kind="minus"
            accessibilityLabel={t('booking.playerRequest.fewer')}
            disabled={players <= 1 || busy}
            onPress={() => setPlayers((n) => Math.max(1, n - 1))}
            testID="request-player-minus"
          />
          <Text
            variant="display"
            tabular
            style={styles.number}
            testID="request-player-count"
            accessibilityLabel={t('booking.playerRequest.ofMost', { players, most })}>
            {String(players)}
          </Text>
          <StepButton
            kind="plus"
            accessibilityLabel={t('booking.playerRequest.more')}
            disabled={players >= most || busy}
            onPress={() => setPlayers((n) => Math.min(most, n + 1))}
            testID="request-player-plus"
          />
        </View>
        {error ? <Banner tone="danger" message={error} /> : null}
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles(() => ({
  body: { gap: space.lg, paddingBottom: space.md },
  centre: { textAlign: 'center' },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xl },
  number: { minWidth: space.xxl * 2, textAlign: 'center' },
}));
