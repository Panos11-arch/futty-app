// A6 "Share" on the match page (docs/specs/05-product.md section 6). Only a
// confirmed match with a score has cards (shareCardData decides; nothing is
// shown otherwise). Share opens a sheet with the result card, the
// man-of-the-match card once voting has closed, and (A6b) the viewer's own
// hat-trick card when the server counted 3+ goals for him. Each shares as a
// 1080 x 1920 PNG through the phone's share sheet, opened over ours; ours
// closes after (components/match/use-card-share.ts). Every card carries the Book on
// Futty QR and the venue's @handle when it has one.
// Share cards (Panos, 11 December): the PNG is captured from a hidden
// full-size copy of each card (FullSizeCopies), never from the preview.
import { useMemo, useRef, useState, type RefObject } from 'react';
import { StyleSheet, View } from 'react-native';

import { FullSizeCopies, fullSizeWidth, HatTrickCard, MotmCard, ResultCard } from '@/components/match/share-card';
import { useCardShare } from '@/components/match/use-card-share';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { space } from '@/constants/futty-theme';
import { t, useTranslation } from '@/lib/i18n';
import type { MatchPage } from '@/lib/match/page';
import { canShareMotm, shareCardData } from '@/lib/match/share-card';
import { useHatTrickCard, useVenueInstagram } from '@/lib/match/use-share-cards';
import { useTextScale } from '@/lib/use-text-scale';

/** Each preview's on-screen width; they sit side by side in the sheet. */
export const PREVIEW = space.xxl * 4;

type CardKind = 'result' | 'motm' | 'hattrick';

/** N4b-5a: each card's words, read when shown, in the language shown then. */
const CARDS: Record<CardKind, { readonly button: string; readonly spoken: string; readonly title: string; testID: string }> = {
  result: {
    // Android re-check (12 December): the verb alone on the button, which
    // wrapped in its column; the whole phrase for screen readers.
    get button() {
      return t('match.share.resultShort');
    },
    get spoken() {
      return t('match.share.resultButton');
    },
    get title() {
      return t('match.share.resultTitle');
    },
    testID: 'share-result',
  },
  motm: {
    get button() {
      return t('match.share.motmButton');
    },
    get spoken() {
      return t('match.share.motmButton');
    },
    get title() {
      return t('match.share.motmTitle');
    },
    testID: 'share-motm',
  },
  hattrick: {
    get button() {
      return t('match.share.hatTrickButton');
    },
    get spoken() {
      return t('match.share.hatTrickButton');
    },
    get title() {
      return t('match.share.hatTrickTitle');
    },
    testID: 'share-hattrick',
  },
};

export type MatchShareProps = { page: MatchPage };

/** Share on the match page: the button and its sheet. */
export function MatchShare({ page }: MatchShareProps) {
  const { t } = useTranslation();
  const data = useMemo(() => shareCardData(page), [page]);
  const [open, setOpen] = useState(false);
  if (!data) return null;
  return (
    <>
      <Button label={t('ui.icons.share')} variant="secondary" onPress={() => setOpen(true)} testID="match-share" />
      <MatchShareSheet page={page} visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** The sheet with the cards to share (S7: the feed's result card opens it too); a failed write or share shows in it. */
export function MatchShareSheet({ page, visible, onClose }: MatchShareProps & { visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const data = useMemo(() => shareCardData(page), [page]);
  const hatTrick = useHatTrickCard(page, visible);
  const instagram = useVenueInstagram(data?.venueId, visible);
  const refs = { result: useRef<View>(null), motm: useRef<View>(null), hattrick: useRef<View>(null) };
  const cards = useCardShare<CardKind>(onClose);
  // Android re-check (12 December): from 120% the cards stack and each button
  // spans the sheet, so its word stays on one line at 200%.
  const { large } = useTextScale();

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

  /** A card at `width`; the full-size copy also takes the ref the PNG is captured from. */
  const card = (kind: CardKind, width: number, ref?: RefObject<View | null>) =>
    kind === 'result' ? (
      <ResultCard data={data} width={width} instagram={instagram} ref={ref} />
    ) : kind === 'motm' ? (
      <MotmCard data={data} width={width} instagram={instagram} ref={ref} />
    ) : hatTrick ? (
      <HatTrickCard data={hatTrick} width={width} instagram={instagram} ref={ref} />
    ) : null;

  return (
    <>
      <Sheet visible={visible} onClose={close} title={t('match.share.sheetTitle')}>
        <FullSizeCopies>
          {kinds.map((kind) => (
            <View key={kind}>{card(kind, fullSizeWidth(), refs[kind])}</View>
          ))}
        </FullSizeCopies>
        <View style={styles.cards} testID="share-card-previews">
          {kinds.map((kind) => (
            <View key={kind} style={large ? styles.cardWide : styles.card} accessible={false} testID={`share-card-column-${kind}`}>
              <View accessible accessibilityRole="image" accessibilityLabel={CARDS[kind].title}>
                {card(kind, PREVIEW)}
              </View>
              <Button
                label={CARDS[kind].button}
                accessibilityLabel={CARDS[kind].spoken}
                variant="secondary"
                onPress={() => share(kind)}
                loading={cards.busy === kind}
                disabled={cards.busy !== null && cards.busy !== kind}
                // Bug hunt 12 Dec (bug 29): the card column's width, busy or
                // not, so the spinner sits in the middle and nothing moves.
                fullWidth
                testID={CARDS[kind].testID}
              />
            </View>
          ))}
        </View>
        {cards.writeError ? (
          <Banner
            tone="danger"
            message={cards.writeError.message}
            action={{ label: t('ui.tryAgain'), onPress: () => share(cards.writeError!.kind) }}
          />
        ) : null}
        {cards.shareError ? (
          <Banner tone="danger" message={cards.shareError.message} action={{ label: t('ui.tryAgain'), onPress: cards.shareError.retry }} />
        ) : null}
      </Sheet>
    </>
  );
}

export const shareSheetStyles = StyleSheet.create({
  cards: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, justifyContent: 'center' },
  card: { width: PREVIEW + space.xxl * 2, gap: space.sm, alignItems: 'center' },
  cardWide: { width: '100%', gap: space.sm, alignItems: 'center' },
});
const styles = shareSheetStyles;
