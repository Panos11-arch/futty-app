// Pitches and combinations (P6e; spec 13 "Venue setup"; spec 05 section 12,
// item 2): every pitch, closed ones too; tap one to edit, open or close, or
// delete it. Below, which pitches combine for a format, each removed with
// one tap (games already booked keep their own pitches).
import { useState } from 'react';

import { Banner, EmptyState, IconButton, ListRow, SectionHeader } from '@/components/ui';
import { CombinationSheet } from '@/components/venue/combination-sheet';
import { IconCircle } from '@/components/venue/icon-circle';
import { PitchSheet } from '@/components/venue/pitch-sheet';
import { SetupFrame } from '@/components/venue/setup-parts';
import { t, useTranslation } from '@/lib/i18n';
import { useVenueSetup } from '@/lib/use-venue-setup';
import {
  addPitchCombination,
  deletePitch,
  removePitchCombination,
  savePitch,
  setPitchOpen,
  type Combination,
  type SetupPitch,
} from '@/lib/venue-setup';
import { formatLabel } from '@/lib/venue-today';

/** "Closed · 5-a-side · takes 5-a-side, 6-a-side · 3G · Indoor"; the surface
 *  is what staff typed. */
function pitchLine(p: SetupPitch): string {
  const plays =
    p.formats.length === 1 && p.formats[0] === p.size
      ? null
      : t('venueSetup.pitches.takes', { formats: p.formats.map(formatLabel).join(', ') });
  return [
    p.is_open ? null : t('venueSetup.closed'),
    formatLabel(p.size),
    plays,
    p.surface,
    p.indoor ? t('venueSetup.indoor') : t('venueSetup.outdoor'),
  ]
    .filter(Boolean)
    .join(' · ');
}

function combinationTitle(c: Combination, pitches: SetupPitch[]): string {
  const names = c.pitch_ids.map((id) => pitches.find((p) => p.id === id)?.name ?? t('venueSetup.pitches.removedPitch'));
  return t('venueSetup.pitches.combinationTitle', { format: formatLabel(c.format), names: names.join(' + ') });
}

export function PitchesView({ venueId }: { venueId: string }) {
  const { t } = useTranslation();
  const { state, write, retry } = useVenueSetup(venueId);
  /** The pitch open in the sheet: 'new' to add one. */
  const [editing, setEditing] = useState<string | null>(null);
  const [addingCombination, setAddingCombination] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function removeCombination(id: string) {
    setBusy(id);
    setNotice(null);
    const refusal = await write(removePitchCombination(id));
    setBusy(null);
    if (refusal) setNotice(refusal);
  }

  return (
    <SetupFrame state={state} retry={retry}>
      {(setup) => {
        const pitch = editing && editing !== 'new' ? (setup.pitches.find((p) => p.id === editing) ?? null) : null;
        return (
          <>
            <SectionHeader title={t('venueToday.dashboard.setup.pitches')} action={{ label: t('venueSetup.pitches.add'), onPress: () => setEditing('new') }} />
            {setup.pitches.length === 0 ? (
              <EmptyState icon="sportscourt.fill" message={t('venueSetup.pitches.empty')} />
            ) : null}
            {setup.pitches.map((p) => (
              <ListRow
                variant="pill"
                key={p.id}
                testID={`pitch-${p.id}`}
                title={p.name}
                subtitle={pitchLine(p)}
                leading={{ circle: <IconCircle icon="sportscourt.fill" tone="pitches" testID={`pitch-${p.id}-icon`} /> }}
                chevron
                onPress={() => setEditing(p.id)}
              />
            ))}

            <SectionHeader
              title={t('venueSetup.pitches.combinations')}
              action={{ label: t('venueSetup.pitches.addCombination'), onPress: () => setAddingCombination(true) }}
            />
            {notice ? <Banner tone="danger" message={notice} /> : null}
            {setup.combinations.map((c) => {
              const title = combinationTitle(c, setup.pitches);
              return (
                <ListRow
                  variant="pill"
                  key={c.id}
                  title={title}
                  trailing={
                    <IconButton
                      icon="trash.fill"
                      tone="danger"
                      accessibilityLabel={t('venueSetup.pitches.removeCombination', { title })}
                      disabled={busy === c.id}
                      onPress={() => removeCombination(c.id)}
                    />
                  }
                />
              );
            })}

            {editing !== null && (editing === 'new' || pitch) ? (
              <PitchSheet
                key={editing}
                pitch={pitch}
                onClose={() => setEditing(null)}
                onSave={(input) => write(savePitch(venueId, pitch?.id ?? null, input))}
                onSetOpen={(open) => write(setPitchOpen(pitch!.id, open))}
                onDelete={() => write(deletePitch(pitch!.id))}
              />
            ) : null}
            {addingCombination ? (
              <CombinationSheet
                pitches={setup.pitches}
                onClose={() => setAddingCombination(false)}
                onAdd={(format, ids) => write(addPitchCombination(venueId, format, ids))}
              />
            ) : null}
          </>
        );
      }}
    </SetupFrame>
  );
}
