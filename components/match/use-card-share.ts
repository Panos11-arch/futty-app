// A6b: sharing a card from one of our sheets. iOS can't show the phone's
// share sheet over our Modal (PRs 283 and 285), so a share first writes the PNG
// while the card is still on screen, then closes our sheet, and opens the
// share sheet from Sheet's onDismissed, once ours has left the screen.
// A failed write shows in our sheet; a failed share shows under the button
// that opened it, with "Try again" sharing the same file.
import { useRef, useState } from 'react';
import type Svg from 'react-native-svg';

import { haptic } from '@/lib/haptics';
import { SHARE_CARD_FAILED, shareCardFile, writeCardPng, type CardSvg } from '@/lib/match/share-export';

type Pending = { uri: string; title: string };

export function useCardShare<K extends string>(onClose: () => void) {
  const pending = useRef<Pending | null>(null);
  const [busy, setBusy] = useState<K | null>(null);
  const [writeError, setWriteError] = useState<{ kind: K; message: string } | null>(null);
  const [shareError, setShareError] = useState<(Pending & { message: string }) | null>(null);

  const send = async (item: Pending) => {
    setShareError(null);
    const result = await shareCardFile(item.uri, item.title);
    if (result.status === 'error') {
      haptic.error();
      setShareError({ ...item, message: result.message });
    }
  };

  /** Writes the card, then closes the sheet; the share opens once it has gone. */
  const share = async (kind: K, svg: Svg | null, fileName: string, title: string) => {
    haptic.tap();
    setWriteError(null);
    setShareError(null);
    if (!svg) {
      haptic.error();
      setWriteError({ kind, message: SHARE_CARD_FAILED });
      return;
    }
    setBusy(kind);
    const file = await writeCardPng(svg as unknown as CardSvg, fileName);
    setBusy(null);
    if (file.status === 'error') {
      haptic.error();
      setWriteError({ kind, message: file.message });
      return;
    }
    pending.current = { uri: file.uri, title };
    onClose();
  };

  /** For the sheet's onDismissed. */
  const onDismissed = () => {
    const item = pending.current;
    pending.current = null;
    if (item) void send(item);
  };

  return {
    share,
    onDismissed,
    busy,
    writeError,
    clearWriteError: () => setWriteError(null),
    shareError: shareError ? { message: shareError.message, retry: () => send(shareError) } : null,
  };
}
