// S20A (c): an invite link opened while signed out (app/i/[code].tsx kept
// its code) is redeemed here once he's in: on focus, once, and its line
// shows in a banner he can dismiss.
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { Banner } from '@/components/ui/banner';
import { haptic } from '@/lib/haptics';
import { describeRedeem, redeemInviteLink, savePendingInviteCode, takePendingInviteCode } from '@/lib/invite-links';

type Shown = { line: string; ok: boolean; retryCode: string | null };

const OK = new Set(['request_sent', 'already_requested', 'request_incoming', 'already_friends', 'game_invite_sent']);

export function InviteLinkBanner() {
  const [shown, setShown] = useState<Shown | null>(null);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  const redeem = useCallback(async (code: string) => {
    const r = await redeemInviteLink(code).catch(() => ({ error: 'network' }) as const);
    if (!('error' in r) && r.result === 'needs_dob') {
      // No date of birth yet: kept for the next focus, after it's saved.
      await savePendingInviteCode(code);
      return;
    }
    if (!mounted.current) return;
    if ('error' in r) {
      setShown({ line: describeRedeem('error'), ok: false, retryCode: code });
      return;
    }
    if (r.result === 'request_sent' || r.result === 'game_invite_sent') haptic.success();
    setShown({ line: describeRedeem(r.result), ok: OK.has(r.result), retryCode: null });
  }, []);

  useFocusEffect(
    useCallback(() => {
      void takePendingInviteCode().then((code) => {
        if (code) void redeem(code);
      });
    }, [redeem]),
  );

  if (!shown) return null;
  return (
    <View testID="home-invite-link-banner">
      <Banner
        tone={shown.ok ? 'info' : 'warning'}
        message={shown.line}
        action={
          shown.retryCode
            ? { label: 'Try again', onPress: () => void redeem(shown.retryCode!) }
            : { label: 'Dismiss', onPress: () => setShown(null) }
        }
      />
    </View>
  );
}
