// A6 "Share" on the match page (docs/specs/05-product.md section 6). Only a
// confirmed match with a score has cards (shareCardData decides; nothing is
// shown otherwise). Share opens a sheet with the result card, the
// man-of-the-match card once voting has closed, and (A6b) the viewer's own
// hat-trick card when the server counted 3+ goals for him. Each shares as a
// 1080 x 1920 PNG through the phone's share sheet, opened once our sheet has
// closed (components/match/use-card-share.ts). Every card carries the Book on
// Futty QR and the venue's @handle when it has one.
import { useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type Svg from 'react-native-svg';

import { HatTrickCard, MotmCard, ResultCard } from '@/components/match/share-card';
import { useCardShare } from '@/components/match/use-card-share';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { space } from '@/constants/futty-theme';
import type { MatchPage } from '@/lib/match/page';
import { canShareMotm, shareCardData } from '@/lib/match/share-card';
import { useHatTrickCard, useVenueInstagram } from '@/lib/match/use-share-cards';

/** Each preview's on-screen width; they sit side by side in the sheet. */
export const PREVIEW = space.xxl * 4;

type CardKind = 'result' | 'motm' | 'hattrick';

const CARDS: Record<CardKind, { button: string; title: string; testID: string }> = {
  result: { button: 'Share result card', title: 'Result card', testID: 'share-result' },
  motm: { button: 'Share man of the match card', title: 'Man of the match card', testID: 'share-motm' },
  hattrick: { button: 'Share hat-trick', title: 'Hat-trick card', testID: 'share-hattrick' },
};

export type MatchShareProps = { page: MatchPage };

/** Share on the match page: the button and its sheet. */
export function MatchShare({ page }: MatchShareProps) {
  const data = useMemo(() => shareCardData(page), [page]);
  const [open, setOpen] = useState(false);
  if (!data) return null;
  return (
    <>
      <Button label="Share" variant="secondary" onPress={() => setOpen(true)} testID="match-share" />
      <MatchShareSheet page={page} visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** The sheet with the cards to share (S7: the feed's result card opens it too), and a failed share's line under it. */
export function MatchShareSheet({ page, visible, onClose }: MatchShareProps & { visible: boolean; onClose: () => void }) {
  const data = useMemo(() => shareCardData(page), [page]);
  const hatTrick = useHatTrickCard(page, visible);
  const instagram = useVenueInstagram(data?.venueId, visible);
  const refs = { result: useRef<Svg>(null), motm: useRef<Svg>(null), hattrick: useRef<Svg>(null) };
  const cards = useCardShare<CardKind>(onClose);

  if (!data) return null;

  const share = (kind: CardKind) =>
    cards.share(kind, refs[kind].current, `futty-${kind}-${data.matchId}.png`, CARDS[kind].title);

  const close = () => {
    cards.clearWriteError();
    onClose();
  };

  const kinds: CardKind[] = [
    'result',
    ...(canShareMotm(data) ? (['motm'] as const) : []),
    ...(hatTrick ? (['hattrick'] as const) : []),
  ];

  return (
    <>
      {cards.shareError ? (
        <Banner tone="danger" message={cards.shareError.message} action={{ label: 'Try again', onPress: cards.shareError.retry }} />
      ) : null}
      <Sheet visible={visible} onClose={close} onDismissed={cards.onDismissed} title="Share the match">
        <View style={styles.cards}>
          {kinds.map((kind) => (
            <View key={kind} style={styles.card} accessible={false}>
              <View accessible accessibilityRole="image" accessibilityLabel={CARDS[kind].title}>
                {kind === 'result' ? (
                  <ResultCard data={data} width={PREVIEW} instagram={instagram} ref={refs.result} />
                ) : kind === 'motm' ? (
                  <MotmCard data={data} width={PREVIEW} instagram={instagram} ref={refs.motm} />
                ) : hatTrick ? (
                  <HatTrickCard data={hatTrick} width={PREVIEW} instagram={instagram} ref={refs.hattrick} />
                ) : null}
              </View>
              <Button
                label={CARDS[kind].button}
                variant="secondary"
                onPress={() => share(kind)}
                loading={cards.busy === kind}
                disabled={cards.busy !== null && cards.busy !== kind}
                testID={CARDS[kind].testID}
              />
            </View>
          ))}
        </View>
        {cards.writeError ? (
          <Banner
            tone="danger"
            message={cards.writeError.message}
            action={{ label: 'Try again', onPress: () => share(cards.writeError!.kind) }}
          />
        ) : null}
      </Sheet>
    </>
  );
}

export const shareSheetStyles = StyleSheet.create({
  cards: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, justifyContent: 'center' },
  card: { width: PREVIEW + space.xxl * 2, gap: space.sm, alignItems: 'center' },
});
const styles = shareSheetStyles;
