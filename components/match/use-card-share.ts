// A6b: sharing a card from one of our sheets. The PNG is written while our
// sheet is up, from the card's hidden full-size copy (share cards, Panos,
// 11 December: never the preview), then the phone's share sheet opens over ours.
//
// Panos, 5 December: it used to close our sheet first and open the share
// sheet from Sheet's onDismissed, and on his iPhone the share sheet never
// appeared. expo-sharing presents from the top view controller, which at that
// moment was our Modal while iOS was still taking it away, and iOS doesn't
// present over a controller that is being dismissed. Our sheet is a normal
// presented controller while it is up, so the share sheet opens over it; ours
// closes once the share sheet has (shared, saved or cancelled).
//
// A failed write or share shows in our sheet; "Try again" on a failed share
// shares the same file again.
import { useState } from 'react';

import { haptic } from '@/lib/haptics';
import { shareCardFailed, shareCardFile, writeCardPng, type CardView } from '@/lib/match/share-export';

export function useCardShare<K extends string>(onClose: () => void) {
  const [busy, setBusy] = useState<K | null>(null);
  const [writeError, setWriteError] = useState<{ kind: K; message: string } | null>(null);
  const [shareError, setShareError] = useState<{ kind: K; uri: string; title: string; message: string } | null>(null);

  const send = async (kind: K, uri: string, title: string) => {
    setShareError(null);
    setBusy(kind);
    const result = await shareCardFile(uri, title);
    setBusy(null);
    if (result.status === 'error') {
      haptic.error();
      setShareError({ kind, uri, title, message: result.message });
      return;
    }
    onClose();
  };

  /** Writes the card from its full-size copy, then opens the phone's share sheet over ours. */
  const share = async (kind: K, card: CardView | null, fileName: string, title: string) => {
    haptic.tap();
    setWriteError(null);
    setShareError(null);
    if (!card) {
      haptic.error();
      setWriteError({ kind, message: shareCardFailed() });
      return;
    }
    setBusy(kind);
    const file = await writeCardPng(card, fileName);
    setBusy(null);
    if (file.status === 'error') {
      haptic.error();
      setWriteError({ kind, message: file.message });
      return;
    }
    await send(kind, file.uri, title);
  };

  return {
    share,
    busy,
    writeError,
    /** Our sheet is closing: forget a failed write or share. */
    clearWriteError: () => {
      setWriteError(null);
      setShareError(null);
    },
    shareError: shareError
      ? { message: shareError.message, retry: () => void send(shareError.kind, shareError.uri, shareError.title) }
      : null,
  };
}
