// A12, S18 and S18b: Edit avatar, opened from the Profile header. A player
// builds a footballer (S18b): skin tone, hair, hair colour and facial hair from
// the bundled Avataaars parts, and a shirt we draw in a primary and a second
// colour with a pattern and a number from 1 to 99. Or they use their
// initials. The preview at the top follows every pick; Save writes the
// player's own profiles row, Cancel leaves the old avatar as it was. The
// database checks every value again (match_s18b_avatar_player) and only lets
// the owner change it. Facial hair only for adults, as the server says.
// Old kits and illustrations keep showing until the player saves.
import { router, Stack } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PLAYER_HAIR_HEX, PLAYER_SKIN_HEX } from '@/assets/avatars/player-parts';
import { Avatar } from '@/components/ui/avatar';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { IconButton } from '@/components/ui/icon-button';
import { SkeletonBlock, SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { KIT_COLOUR_NAMES, kitColours, radius, space, type KitColourName } from '@/constants/futty-theme';
import { clampShirtNumber, isShirtNumber, SHIRT_NUMBER_MAX, SHIRT_NUMBER_MIN } from '@/lib/avatar';
import { canPickFacialHair, describeAvatarSaveError } from '@/lib/avatar-builder';
import {
  DEFAULT_PLAYER_NUMBER,
  defaultPlayerAvatar,
  INITIALS_FIELDS,
  facialHairLabel,
  hairColourLabel,
  hairLabel,
  KIT_PATTERNS,
  patternLabel,
  PLAYER_FACIAL_HAIR,
  PLAYER_HAIR_COLOURS,
  PLAYER_HAIR_STYLES,
  PLAYER_SKIN_TONES,
  playerAvatarFields,
  skinLabel,
  type PlayerAvatar,
} from '@/lib/avatar-player';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { type Profile, updateProfile, useProfile } from '@/lib/use-profile';

const PREVIEW_SIZE = space.xxl * 3;
const SWATCH_SIZE = MIN_TOUCH;
/** A kit colour's words key (profile.avatar.kit.*). */
const COLOUR_KEYS: Record<KitColourName, string> = {
  kitRed: 'profile.avatar.kit.red',
  kitBlue: 'profile.avatar.kit.blue',
  kitSky: 'profile.avatar.kit.sky',
  kitGreen: 'profile.avatar.kit.green',
  kitYellow: 'profile.avatar.kit.yellow',
  kitOrange: 'profile.avatar.kit.orange',
  kitBlack: 'profile.avatar.kit.black',
  kitWhite: 'profile.avatar.kit.white',
};

/** The choices the builder edits; the number is typed, so it is kept apart. */
type Draft = Omit<PlayerAvatar, 'number'>;

/** A titled row of choices that scrolls sideways on small phones. */
function ChoiceRow({ title, children }: { title: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <Text variant="headline" accessibilityRole="header">
        {title}
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.choices}>
        {children}
      </ScrollView>
    </View>
  );
}

function Swatch({
  testID,
  label,
  colour,
  selected,
  onPress,
}: {
  testID: string;
  label: string;
  colour: string;
  selected: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.swatchRing, selected && styles.swatchRingSelected]}>
      <View style={[styles.swatch, { backgroundColor: colour }]} />
    </Pressable>
  );
}

function Editor({ profile }: { profile: Profile }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const name = profile.full_name || profile.username || t('profile.player');
  const [start] = useState(() => defaultPlayerAvatar(profile));
  const [mode, setMode] = useState<'player' | 'initials'>('player');
  const [draft, setDraft] = useState<Draft>(() => {
    const { number: _number, ...rest } = start;
    return rest;
  });
  const [numberText, setNumberText] = useState(String(start.number));
  // Null until the server says the player is an adult: facial hair stays hidden.
  const [adult, setAdult] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    canPickFacialHair().then((can) => {
      if (active) setAdult(can);
    });
    return () => {
      active = false;
    };
  }, []);

  const number = numberText === '' ? NaN : Number(numberText);
  const numberValid = isShirtNumber(number);
  const player: PlayerAvatar | null = numberValid ? { ...draft, number } : null;
  const look = mode === 'player' && player ? { player } : null;
  const canSave = mode === 'initials' || numberValid;

  /** Any choice builds the footballer again, after Use my initials. */
  const pick = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setMode('player');
  };

  const step = (by: number) => {
    const from = numberValid ? number : DEFAULT_PLAYER_NUMBER;
    setNumberText(String(clampShirtNumber(from + by)));
    setMode('player');
  };

  const save = async () => {
    if (!canSave || saving) return;
    let fields = INITIALS_FIELDS;
    if (mode === 'player' && player) {
      // An under-18 never sends facial hair; unknown leaves the saved choice to the server's check.
      fields = playerAvatarFields(adult === false ? { ...player, facialHair: 'none' } : player);
    }
    setSaving(true);
    setError(null);
    const { error: saveError } = await updateProfile(profile.id, fields);
    setSaving(false);
    if (saveError) {
      setError(describeAvatarSaveError(saveError.message));
      return;
    }
    haptic.tap();
    router.back();
  };

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Stack.Screen
        options={{
          headerLeft: () => (
            <Pressable
              testID="edit-avatar-cancel"
              accessibilityRole="button"
              accessibilityLabel={t('profile.cancel')}
              onPress={() => router.back()}
              style={styles.headerButton}>
              <Text variant="body">{t('profile.cancel')}</Text>
            </Pressable>
          ),
        }}
      />
      <View style={styles.preview} testID="avatar-preview">
        <Avatar name={name} kit={look} size={PREVIEW_SIZE} />
      </View>

      <Card style={styles.card}>
        <View testID="edit-avatar-style-kit" style={styles.builder}>
          <ChoiceRow title={t('profile.avatar.skinTitle')}>
            {PLAYER_SKIN_TONES.map((v) => (
              <Swatch
                key={v}
                testID={`edit-avatar-skin-${v}`}
                label={t('profile.avatar.skinChoice', { name: skinLabel(v) })}
                colour={PLAYER_SKIN_HEX[v]}
                selected={draft.skin === v}
                onPress={() => pick('skin', v)}
              />
            ))}
          </ChoiceRow>

          <ChoiceRow title={t('profile.avatar.hairTitle')}>
            {PLAYER_HAIR_STYLES.map((v) => (
              <Chip
                key={v}
                testID={`edit-avatar-hair-${v}`}
                label={hairLabel(v)}
                selected={draft.hair === v}
                onPress={() => pick('hair', v)}
              />
            ))}
          </ChoiceRow>

          <ChoiceRow title={t('profile.avatar.hairColourTitle')}>
            {PLAYER_HAIR_COLOURS.map((v) => (
              <Swatch
                key={v}
                testID={`edit-avatar-hair-colour-${v}`}
                label={t('profile.avatar.hairColourChoice', { name: hairColourLabel(v) })}
                colour={PLAYER_HAIR_HEX[v]}
                selected={draft.hairColour === v}
                onPress={() => pick('hairColour', v)}
              />
            ))}
          </ChoiceRow>

          {adult === true ? (
            <ChoiceRow title={t('profile.avatar.facialHairTitle')}>
              {PLAYER_FACIAL_HAIR.map((v) => (
                <Chip
                  key={v}
                  testID={`edit-avatar-facial-hair-${v}`}
                  label={facialHairLabel(v)}
                  selected={draft.facialHair === v}
                  onPress={() => pick('facialHair', v)}
                />
              ))}
            </ChoiceRow>
          ) : null}

          <ChoiceRow title={t('profile.avatar.shirtTitle')}>
            {KIT_COLOUR_NAMES.map((c) => (
              <Swatch
                key={c}
                testID={`edit-avatar-primary-${c}`}
                label={t('profile.avatar.shirtChoice', { name: t(COLOUR_KEYS[c]) })}
                colour={kitColours[c].shirt}
                selected={draft.primary === c}
                onPress={() => pick('primary', c)}
              />
            ))}
          </ChoiceRow>

          <ChoiceRow title={t('profile.avatar.secondTitle')}>
            {KIT_COLOUR_NAMES.map((c) => (
              <Swatch
                key={c}
                testID={`edit-avatar-secondary-${c}`}
                label={t('profile.avatar.secondChoice', { name: t(COLOUR_KEYS[c]) })}
                colour={kitColours[c].shirt}
                selected={draft.secondary === c}
                onPress={() => pick('secondary', c)}
              />
            ))}
          </ChoiceRow>

          <ChoiceRow title={t('profile.avatar.patternTitle')}>
            {KIT_PATTERNS.map((v) => (
              <Chip
                key={v}
                testID={`edit-avatar-pattern-${v}`}
                label={patternLabel(v)}
                selected={draft.pattern === v}
                onPress={() => pick('pattern', v)}
              />
            ))}
          </ChoiceRow>

          <View style={styles.numberRow}>
            <IconButton
              testID="edit-avatar-number-down"
              icon="minus"
              accessibilityLabel={t('profile.avatar.lowerNumber')}
              onPress={() => step(-1)}
            />
            <View style={styles.numberField}>
              <TextField
                testID="edit-avatar-number"
                label={t('profile.avatar.shirtNumber')}
                value={numberText}
                onChangeText={(text) => {
                  setNumberText(text.replace(/\D/g, '').slice(0, 3));
                  setMode('player');
                }}
                keyboardType="number-pad"
                maxLength={3}
                error={numberValid ? undefined : t('profile.avatar.numberRange', { min: SHIRT_NUMBER_MIN, max: SHIRT_NUMBER_MAX })}
              />
            </View>
            <IconButton testID="edit-avatar-number-up" icon="plus" accessibilityLabel={t('profile.avatar.higherNumber')} onPress={() => step(1)} />
          </View>
        </View>
      </Card>

      {error ? <Banner tone="danger" message={error} action={{ label: t('profile.tryAgain'), onPress: save }} /> : null}

      <Button testID="edit-avatar-save" label={t('profile.avatar.save')} onPress={save} loading={saving} disabled={!canSave} fullWidth />
      {mode === 'player' ? (
        <View testID="edit-avatar-initials">
          <Button
            testID="avatar-sheet-use-initials"
            label={t('profile.avatar.useInitials')}
            variant="secondary"
            onPress={() => setMode('initials')}
            fullWidth
          />
        </View>
      ) : null}
    </ScrollView>
  );
}

export default function EditAvatarScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  const profile = useProfile();

  let body;
  switch (profile.status) {
    case 'loading':
      body = (
        <View style={styles.content} testID="edit-avatar-skeleton">
          <View style={styles.preview}>
            <SkeletonBlock width={PREVIEW_SIZE} height={PREVIEW_SIZE} rounded="pill" />
          </View>
          <SkeletonText lines={3} />
        </View>
      );
      break;
    case 'ready':
      body = <Editor profile={profile.profile} />;
      break;
    case 'missing':
      body = (
        <View style={styles.content}>
          <Banner tone="warning" message={t('profile.notFound')} />
        </View>
      );
      break;
    case 'error':
      body = (
        <View style={styles.content}>
          <Banner
            tone="danger"
            message={t('profile.loadFailed')}
            action={{ label: t('profile.tryAgain'), onPress: profile.reload }}
          />
        </View>
      );
      break;
  }

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <Stack.Screen options={{ title: t('profile.avatar.title') }} />
      {body}
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { gap: space.lg, padding: space.lg, paddingBottom: space.xxl },
  preview: { alignItems: 'center' },
  headerButton: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH, justifyContent: 'center' },
  card: { gap: space.lg },
  builder: { gap: space.lg },
  row: { gap: space.sm },
  choices: { gap: space.sm, alignItems: 'center' },
  swatchRing: {
    width: SWATCH_SIZE + space.sm,
    height: SWATCH_SIZE + space.sm,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchRingSelected: { borderColor: colors.positive },
  swatch: {
    width: SWATCH_SIZE,
    height: SWATCH_SIZE,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  numberRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
  numberField: { flex: 1 },
}));
