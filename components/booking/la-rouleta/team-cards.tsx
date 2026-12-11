// La Rouleta's 4 teams as cards (Panos, 11 December; Futty Redesign 2, image
// 20 "Teams signed up"): each team with its circle, name, captain, players
// x/5 and one small pill ("Join"), and each free place with its own pill for
// a captain ("Join with your team"). Used by the join page, the booking
// screen and the booking page. Display only: what each pill does, and
// whether it shows, is the screen's (the server checks every join).
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, ListRow, StatusPill } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';

export type TeamCardAction = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  testID: string;
};

export type TeamCard =
  | {
      kind: 'team';
      slot: number;
      teamId: string;
      name: string;
      captainName?: string | null;
      /** Players in it now, shown "3/5"; null leaves the pill out. */
      players: number | null;
      size: number;
      /** The viewer plays for it: a filled "Your team" pill. */
      mine?: boolean;
      action?: TeamCardAction;
      /** Under the team's row (the booking page: its players). */
      children?: ReactNode;
    }
  | { kind: 'free'; slot: number; action?: TeamCardAction };

export type LaRouletaTeamCardsProps = {
  cards: TeamCard[];
  onOpenTeam?: (teamId: string) => void;
  testIDPrefix: string;
};

export function LaRouletaTeamCards({ cards, onOpenTeam, testIDPrefix }: LaRouletaTeamCardsProps) {
  const { t } = useTranslation();
  return (
    <Card>
      {cards.map((card) => {
        const action = card.action ? (
          <Button
            testID={card.action.testID}
            label={card.action.label}
            size="sm"
            variant={card.kind === 'free' ? 'dark' : 'secondary'}
            onPress={card.action.onPress}
            disabled={card.action.disabled}
            loading={card.action.loading}
          />
        ) : null;
        if (card.kind === 'free') {
          return (
            <ListRow
              key={`free-${card.slot}`}
              testID={`${testIDPrefix}-free-${card.slot}`}
              title={t('laRouleta.freeSlot')}
              leading={{ icon: 'plus' }}
              trailing={action ?? undefined}
            />
          );
        }
        return (
          <View key={card.teamId} testID={`${testIDPrefix}-team-${card.teamId}`} style={styles.team}>
            <ListRow
              title={card.name}
              subtitle={card.captainName ? t('laRouleta.captainOf', { name: card.captainName }) : undefined}
              leading={{ avatar: { name: card.name } }}
              onPress={onOpenTeam ? () => onOpenTeam(card.teamId) : undefined}
              trailing={
                <View style={styles.trailing}>
                  {card.mine ? <StatusPill label={t('laRouleta.yourTeam')} tone="positive" icon="checkmark" size="sm" /> : null}
                  {card.players !== null ? (
                    <StatusPill
                      testID={`${testIDPrefix}-count-${card.teamId}`}
                      label={t('laRouleta.playersOf', { players: card.players, size: card.size })}
                      size="sm"
                    />
                  ) : null}
                  {action}
                </View>
              }
            />
            {card.children}
          </View>
        );
      })}
    </Card>
  );
}

const styles = StyleSheet.create({
  team: { gap: space.xs },
  trailing: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
});
