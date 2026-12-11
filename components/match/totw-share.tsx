// A6b: Share on Rankings → Team of the Week, under the Player of the week
// (image 15 has no share control; placed there by Anghelo, 29 November).
// Anyone can share the whole team; a player the server picked can also share
// "I made Team of the Week". The team_of_the_week notification opens this
// team, so that is where the picked player finds his card. Every name is as
// the server sent it (A5: first name only for under-18s). Shared as a
// 1080 x 1920 PNG through the phone's share sheet, over ours (components/match/use-card-share.ts),
// captured from a hidden full-size copy of the card, never the preview
// (share cards, Panos, 11 December).
import { useMemo, useRef, useState, type RefObject } from 'react';
import { View } from 'react-native';

import { PREVIEW, shareSheetStyles as styles } from '@/components/match/match-share';
import { FullSizeCopies, fullSizeWidth, TotwPlayerCard, TotwTeamCard } from '@/components/match/share-card';
import { useCardShare } from '@/components/match/use-card-share';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { useAuth } from '@/lib/auth';
import { totwPlayerCardData, totwTeamCardData } from '@/lib/match/share-card';
import { t, useTranslation } from '@/lib/i18n';
import type { TeamOfTheWeek, TeamOfTheWeekPlayer } from '@/lib/match/stats-api';
import { useVenueInstagram } from '@/lib/match/use-share-cards';

type CardKind = 'player' | 'team';

/** N4b-5d: each word is read when shown (a getter), in the language shown then. */
const CARDS: Record<CardKind, { readonly button: string; readonly title: string; testID: string }> = {
  player: {
    get button() {
      return t('games.totw.shareMyPick');
    },
    get title() {
      return t('games.totw.iMadeIt');
    },
    testID: 'share-totw-player',
  },
  team: {
    get button() {
      return t('games.totw.shareTeam');
    },
    get title() {
      return t('games.totw.title');
    },
    testID: 'share-totw-team',
  },
};

export type TotwShareProps = { team: TeamOfTheWeek; players: TeamOfTheWeekPlayer[] };

export function TotwShare({ team, players }: TotwShareProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const viewerId = user?.id ?? null;
  const teamCard = useMemo(() => totwTeamCardData(team, players), [team, players]);
  const playerCard = useMemo(() => totwPlayerCardData(team, players, viewerId), [team, players, viewerId]);
  const [open, setOpen] = useState(false);
  const instagram = useVenueInstagram(teamCard?.venueId, open);
  const refs = { player: useRef<View>(null), team: useRef<View>(null) };
  const cards = useCardShare<CardKind>(() => setOpen(false));

  if (!teamCard) return null;

  const share = (kind: CardKind) =>
    cards.share(kind, refs[kind].current, `futty-totw-${kind}-${team.id}.png`, CARDS[kind].title);

  const close = () => {
    cards.clearWriteError();
    setOpen(false);
  };

  const kinds: CardKind[] = playerCard ? ['player', 'team'] : ['team'];

  /** A card at `width`; the full-size copy also takes the ref the PNG is captured from. */
  const card = (kind: CardKind, width: number, ref?: RefObject<View | null>) =>
    kind === 'player' && playerCard ? (
      <TotwPlayerCard data={playerCard} width={width} instagram={instagram} ref={ref} />
    ) : (
      <TotwTeamCard data={teamCard} width={width} instagram={instagram} ref={ref} />
    );

  return (
    <>
      <Button label={t('ui.icons.share')} variant="secondary" onPress={() => setOpen(true)} testID="totw-share" />
      <Sheet visible={open} onClose={close} title={t('games.totw.shareCard')}>
        <FullSizeCopies>
          {kinds.map((kind) => (
            <View key={kind}>{card(kind, fullSizeWidth(), refs[kind])}</View>
          ))}
        </FullSizeCopies>
        <View style={styles.cards} testID="share-card-previews">
          {kinds.map((kind) => (
            <View key={kind} style={styles.card} accessible={false}>
              <View accessible accessibilityRole="image" accessibilityLabel={CARDS[kind].title}>
                {card(kind, PREVIEW)}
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
