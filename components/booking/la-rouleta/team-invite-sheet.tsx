// La Rouleta's "Invite teams" sheet: search Futty teams and invite them. The
// booking screen collects its choices before Continue; the join page (the
// booker, while places are free) invites at once (Panos, 11 December). The
// screen says what each team's pill does; the server checks every invite.
import { useRef, useState } from 'react';

import { Button, ListRow, Sheet, Text, TextField } from '@/components/ui';
import type { TeamResult } from '@/lib/booking-opposition';
import { cityLabel } from '@/lib/city-label';
import { useTranslation } from '@/lib/i18n';

export type InviteSheetAction = { label: string; onPress: () => void; disabled?: boolean };

export type LaRouletaTeamInviteSheetProps = {
  visible: boolean;
  onClose: () => void;
  searchTeams: (query: string) => Promise<TeamResult[]>;
  /** Teams never offered (the booker's own, the teams already in). */
  excludeIds: string[];
  /** "Invited: Pafos Wolves, ..." under the search, or null. */
  caption: string | null;
  actionFor: (team: TeamResult) => InviteSheetAction;
  /** A line under the results (an invite refused), or null. */
  error?: string | null;
};

export function LaRouletaTeamInviteSheet({
  visible,
  onClose,
  searchTeams,
  excludeIds,
  caption,
  actionFor,
  error,
}: LaRouletaTeamInviteSheetProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<TeamResult[]>([]);
  const searchRequest = useRef(0);

  async function search(text: string) {
    setQuery(text);
    const request = ++searchRequest.current;
    const found = text.trim() ? await searchTeams(text).catch(() => []) : [];
    if (request !== searchRequest.current) return;
    const excluded = new Set(excludeIds);
    setResults(found.filter((team) => !excluded.has(team.id)));
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('laRouleta.inviteTeams')}
      primaryAction={{ label: t('laRouleta.done'), onPress: onClose }}>
      <TextField
        label={t('laRouleta.searchTeams')}
        hideLabel
        variant="search"
        value={query}
        onChangeText={search}
        placeholder={t('laRouleta.searchTeams')}
      />
      {caption ? (
        <Text variant="caption" tone="inkMuted">
          {caption}
        </Text>
      ) : null}
      {results.map((team) => {
        const action = actionFor(team);
        return (
          <ListRow
            key={team.id}
            title={team.name}
            subtitle={team.city ? cityLabel(team.city) : undefined}
            leading={{ avatar: { name: team.name } }}
            trailing={
              <Button
                testID={`la-rouleta-invite-${team.id}`}
                label={action.label}
                size="sm"
                variant="secondary"
                disabled={action.disabled}
                onPress={action.onPress}
              />
            }
          />
        );
      })}
      {error ? (
        <Text variant="callout" tone="danger">
          {error}
        </Text>
      ) : null}
    </Sheet>
  );
}
