// S21: Share on a dream team, like the player card (lib/player-card-share.ts):
// the team is captured as a PNG and handed to the phone's share menu. An
// adult owner's link (futty.app/p/<username>/dream/<n>) goes with it on
// iPhone, or as text when Android can't share a file. A minor shares the
// image only (A5, decided 28 November), so `link` is null for them.
import type { RefObject } from 'react';
import { Platform, Share, type View } from 'react-native';
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';

import { t } from '@/lib/i18n';

/** N4b-5d: read when it's shown, in the language shown then. */
export function shareTeamFailed(): string {
  return t('games.dream.shareFailed');
}

export type ShareResult = { status: 'shared' } | { status: 'error'; message: string };

export async function shareDreamTeam(team: RefObject<View | null>, link: string | null): Promise<ShareResult> {
  try {
    const uri = await captureRef(team, { format: 'png', quality: 1, result: 'tmpfile' });
    if (Platform.OS === 'ios') {
      // A dismissed menu resolves too: not an error.
      await Share.share(link ? { url: uri, message: link } : { url: uri });
    } else if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: t('games.dream.shareTitle') });
    } else if (link) {
      await Share.share({ message: link });
    } else {
      return { status: 'error', message: shareTeamFailed() };
    }
    return { status: 'shared' };
  } catch {
    return { status: 'error', message: shareTeamFailed() };
  }
}
