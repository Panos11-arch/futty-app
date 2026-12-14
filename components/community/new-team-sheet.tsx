// S7 and S20A: New team from Community: a name, a town, a kit colour and
// friends to invite, with the same roster defaults as the Leagues form.
// create_my_team checks everything on the server (friends only, blocks,
// A4); each friend gets an invite and joins when they accept.
// R4e: a team name exists once in all of Futty, so a taken name says so under
// Team name (the live check, or the server's team_name_taken) and Create waits.
// The form scrolls inside the sheet (Panos, 5 December): with the keyboard up
// the sheet is shorter than the form, which spilled under Create team.
import { router } from 'expo-router';
import { useState } from 'react';
import { Dimensions, ScrollView, View } from 'react-native';

import { TeamBadge } from '@/components/match/team-badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { ListRow } from '@/components/ui/list-row';
import { SectionHeader } from '@/components/ui/section-header';
import { Sheet } from '@/components/ui/sheet';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { space, type KitColourName } from '@/constants/futty-theme';
import { avatarLook } from '@/lib/avatar';
import { FRIENDS_HREF } from '@/lib/friends';
import { haptic } from '@/lib/haptics';
import { cityLabel } from '@/lib/city-label';
import { t as word, useTranslation } from '@/lib/i18n';
import { teamHref } from '@/lib/messages';
import {
  createMyTeam,
  describeTeamError,
  KIT_COLOURS,
  ROSTER_SIZE_PRESETS,
  TEAM_CITIES,
  teamNameTaken,
  useTeamNameCheck,
} from '@/lib/teams';
import { makeStyles, useTheme } from '@/lib/theme';
import { useFriends } from '@/lib/use-friends';

/** The Leagues form's defaults when no format is chosen. */
export const NEW_TEAM_ROSTER_SIZE = ROSTER_SIZE_PRESETS[3];
export const NEW_TEAM_SUBSTITUTES = 0;

/** "kitSky" -> "Sky": the colour's English id (testIDs). */
export function kitLabel(kit: KitColourName) {
  return kit.slice(3);
}

/** The colour's name on screen, in the app's language ("Sky", "Γαλάζιο"). */
export function kitName(kit: KitColourName): string {
  return word(`community.newTeam.kits.${kit}`);
}

export function NewTeamSheet({
  visible,
  onClose,
  onCreated,
  onDismissed,
}: {
  visible: boolean;
  onClose: () => void;
  /** Once the sheet has left the screen: a sheet that follows opens here. */
  onDismissed?: () => void;
  /** S10A: tournament registration stays where it is with the new team; otherwise the team page opens. */
  onCreated?: (teamId: string) => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [city, setCity] = useState<string>(TEAM_CITIES[0]);
  const [kit, setKit] = useState<KitColourName>(KIT_COLOURS[0]);
  const [members, setMembers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameCheck = useTeamNameCheck(name);
  // create_my_team said team_name_taken for this name (until it changes).
  const [takenByServer, setTakenByServer] = useState<string | null>(null);
  const nameTaken = nameCheck?.taken === true || (takenByServer !== null && takenByServer === name.trim());

  function close() {
    setName('');
    setTakenByServer(null);
    setMembers([]);
    setError(null);
    onClose();
  }

  function toggle(profileId: string) {
    setMembers((m) => (m.includes(profileId) ? m.filter((id) => id !== profileId) : [...m, profileId]));
  }

  async function create() {
    if (!name.trim() || nameTaken || busy) return;
    setBusy(true);
    setError(null);
    const typed = name.trim();
    const { data, error: createError } = await createMyTeam({
      name: typed,
      city,
      kitColour: kit,
      rosterSize: NEW_TEAM_ROSTER_SIZE,
      substituteSlots: NEW_TEAM_SUBSTITUTES,
      memberIds: members,
    });
    setBusy(false);
    const teamId = (data as { id?: string } | null)?.id;
    if (createError || !teamId) {
      haptic.error();
      if (createError?.message === 'team_name_taken') setTakenByServer(typed);
      else setError(describeTeamError(createError));
      return;
    }
    haptic.success();
    close();
    if (onCreated) onCreated(teamId);
    else router.push(teamHref(teamId));
  }

  return (
    <Sheet
      visible={visible}
      onClose={close}
      onDismissed={onDismissed}
      title={t('community.newTeam.title')}
      primaryAction={{
        label: t('community.newTeam.create'),
        onPress: create,
        loading: busy,
        disabled: !name.trim() || nameTaken,
        testID: 'new-team-create',
      }}>
      <ScrollView
        testID="new-team-scroll"
        style={styles.scroll}
        contentContainerStyle={styles.form}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag">
        <View style={styles.preview}>
          <TeamBadge name={name.trim() || t('community.newTeam.title')} kitColour={kit} size={space.xxl + space.lg} />
        </View>
        <TextField
          testID="new-team-name"
          label={t('community.newTeam.name')}
          value={name}
          onChangeText={setName}
          maxLength={40}
          error={nameTaken ? teamNameTaken() : undefined}
        />
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={t('community.newTeam.town')}>
          {TEAM_CITIES.map((c) => (
            <Chip key={c} testID={`new-team-city-${c.toLowerCase()}`} label={cityLabel(c)} selected={city === c} onPress={() => setCity(c)} />
          ))}
        </View>
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={t('community.newTeam.kit')}>
          {KIT_COLOURS.map((k) => (
            <Chip
              key={k}
              testID={`new-team-kit-${kitLabel(k).toLowerCase()}`}
              label={kitName(k)}
              selected={kit === k}
              onPress={() => setKit(k)}
            />
          ))}
        </View>
        <SectionHeader title={t('community.newTeam.addFriends')} />
        <FriendPicker selected={members} onToggle={toggle} onFindFriends={() => {
          close();
          router.push(FRIENDS_HREF);
        }} />
        {error ? (
          <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

function FriendPicker({
  selected,
  onToggle,
  onFindFriends,
}: {
  selected: string[];
  onToggle: (profileId: string) => void;
  onFindFriends: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { state, reload } = useFriends();

  if (state.status === 'loading') {
    return (
      <View testID="new-team-friends-skeleton">
        <SkeletonText lines={3} />
      </View>
    );
  }
  if (state.status === 'error') {
    return (
      <View style={styles.inline}>
        <Text variant="callout" tone="danger">
          {state.message}
        </Text>
        <Button label={t('ui.tryAgain')} variant="plain" onPress={reload} />
      </View>
    );
  }
  const friends = state.rows.filter((r) => r.kind === 'friend');
  if (friends.length === 0) {
    return (
      <View style={styles.inline}>
        <Text variant="callout" tone="inkMuted">
          {t('community.newTeam.noFriends')}
        </Text>
        <Button label={t('community.newTeam.findFriends')} variant="plain" onPress={onFindFriends} testID="new-team-find-friends" />
      </View>
    );
  }
  return (
    <ScrollView style={styles.friends} nestedScrollEnabled>
      {friends.map((f) => {
        const checked = selected.includes(f.profile_id);
        return (
          <ListRow
            key={f.profile_id}
            testID={`new-team-friend-${f.profile_id}`}
            title={f.name}
            leading={{ avatar: { name: f.name, kit: avatarLook(f) } }}
            trailing={
              checked ? <IconSymbol name="checkmark.circle.fill" size={space.xl} color={colors.ink} /> : null
            }
            onPress={() => {
              haptic.tap();
              onToggle(f.profile_id);
            }}
            accessibilityRole="checkbox"
            accessibilityState={{ checked }}
            accessibilityLabel={f.name}
          />
        );
      })}
    </ScrollView>
  );
}

const useStyles = makeStyles(() => ({
  // Shrinks to what's left above the keyboard and scrolls (as Filters does).
  scroll: { flexShrink: 1 },
  form: { gap: space.md },
  preview: { alignItems: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  inline: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm },
  // The friends list scrolls on its own, within a third of the screen.
  friends: { maxHeight: Dimensions.get('window').height / 3 },
}));
