import { router, useFocusEffect, useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthField } from '@/components/auth-form';
import { PhoneField } from '@/components/phone-field';
import { Avatar } from '@/components/ui/avatar';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { CircleToggle } from '@/components/ui/circle-toggle';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { describePhoneSaveError } from '@/lib/account-phone';
import { avatarLook } from '@/lib/avatar';
import { makeStyles, useTheme } from '@/lib/theme';
import { useAuth } from '@/lib/auth';
import { serverErrorFallback } from '@/lib/booking-errors';
import { getPhoneNumberError, joinPhone, splitPhone, type Country } from '@/lib/countries';
import { t as word, useTranslation } from '@/lib/i18n';
import { formatDate } from '@/lib/i18n/format';
import {
  PREFERRED_DAYS,
  PREFERRED_TIMES,
  updateProfile,
  useProfile,
  type Profile,
  type PreferredDay,
  type PreferredTime,
} from '@/lib/use-profile';
import {
  CITIES,
  cityLabel,
  FAVOURITE_PLAYER_MAX,
  FEET,
  footLabel,
  normaliseFavouritePlayer,
  POSITIONS,
  positionLabel,
} from '@/lib/player-card';
import { USERNAME_PATTERN, usernameRulesMessage } from '@/lib/username';

/** Saved as these English values (N4b-3b: only what's shown is translated). */
const GENDERS = ['Male', 'Female', 'Other', 'Prefer not to say'] as const;
const GENDER_KEYS: Record<(typeof GENDERS)[number], string> = {
  Male: 'profile.edit.genders.male',
  Female: 'profile.edit.genders.female',
  Other: 'profile.edit.genders.other',
  'Prefer not to say': 'profile.edit.genders.notSay',
};
const genderLabel = (value: string) =>
  Object.prototype.hasOwnProperty.call(GENDER_KEYS, value) ? word(GENDER_KEYS[value as (typeof GENDERS)[number]]) : value;

/** A Monday to Sunday week (5 to 11 January 2026), for each day's full name
 *  in the player's language (screen readers). */
const DAY_DATES: Record<PreferredDay, Date> = {
  mon: new Date(Date.UTC(2026, 0, 5, 12)),
  tue: new Date(Date.UTC(2026, 0, 6, 12)),
  wed: new Date(Date.UTC(2026, 0, 7, 12)),
  thu: new Date(Date.UTC(2026, 0, 8, 12)),
  fri: new Date(Date.UTC(2026, 0, 9, 12)),
  sat: new Date(Date.UTC(2026, 0, 10, 12)),
  sun: new Date(Date.UTC(2026, 0, 11, 12)),
};
/** In the circle (two letters), and in full for screen readers. */
const dayLabel = (day: PreferredDay): [short: string, full: string] => [
  word(`profile.edit.days.${day}`),
  formatDate(DAY_DATES[day], { weekday: 'long', timeZone: 'UTC' }),
];

type FormState = {
  username: string;
  fullName: string;
  phoneCountry: Country;
  phoneNational: string;
  gender: string;
  bio: string;
  city: string;
  position: string;
  preferredFoot: string;
  favouritePlayer: string;
  preferredDays: PreferredDay[];
  preferredTimes: PreferredTime[];
  showPhonePublicly: boolean;
};

function Field({
  label,
  children,
  testID,
  half,
}: {
  label: string;
  children: React.ReactNode;
  testID?: string;
  /** One of two side by side. */
  half?: boolean;
}) {
  const styles = useStyles();
  return (
    <View style={[styles.field, half && styles.half]} testID={testID}>
      <Text variant="caption" tone="inkMuted" style={styles.label}>
        {label}
      </Text>
      {children}
    </View>
  );
}

const kebab = (option: string) => option.toLowerCase().replace(/\s+/g, '-');

function PickerRow({
  name,
  options,
  labelOf,
  value,
  onChange,
}: {
  /** For the testIDs. */
  name: string;
  /** Saved values (their testIDs stay English). */
  options: readonly string[];
  /** What a value shows, in the player's language. */
  labelOf: (option: string) => string;
  value: string;
  onChange: (next: string) => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.pickerRow}>
      {options.map((option) => (
        <Chip
          key={option}
          testID={`edit-profile-${name}-${kebab(option)}`}
          label={labelOf(option)}
          selected={value === option}
          onPress={() => onChange(option)}
        />
      ))}
    </View>
  );
}

/** Turns one of several on or off; saved in the fixed order of `options`. */
function toggled<T extends string>(options: readonly T[], value: T[], option: T): T[] {
  return options.filter((o) => (o === option ? !value.includes(o) : value.includes(o)));
}

function DayPicker({ value, onChange }: { value: PreferredDay[]; onChange: (next: PreferredDay[]) => void }) {
  const styles = useStyles();
  return (
    <View style={styles.days}>
      {PREFERRED_DAYS.map((day) => (
        <CircleToggle
          key={day}
          testID={`edit-profile-day-${day}`}
          label={dayLabel(day)[0]}
          accessibilityLabel={dayLabel(day)[1]}
          selected={value.includes(day)}
          onPress={() => onChange(toggled(PREFERRED_DAYS, value, day))}
        />
      ))}
    </View>
  );
}

function TimePicker({ value, onChange }: { value: PreferredTime[]; onChange: (next: PreferredTime[]) => void }) {
  const styles = useStyles();
  return (
    <View style={styles.pickerRow}>
      {PREFERRED_TIMES.map((time) => (
        <Chip
          key={time}
          testID={`edit-profile-time-${time}`}
          label={word(`profile.edit.times.${time}`)}
          selected={value.includes(time)}
          onPress={() => onChange(toggled(PREFERRED_TIMES, value, time))}
        />
      ))}
    </View>
  );
}

export default function EditProfileScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const { isUsernameAvailable } = useAuth();
  const profile = useProfile();
  const [form, setForm] = useState<FormState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // QA 24 November: the username's own error, shown under its field.
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  // What was loaded, to tell whether anything changed; and whether the
  // screen is leaving because it saved (then nothing is asked).
  const initial = useRef<FormState | null>(null);
  const saved = useRef(false);
  const navigation = useNavigation();
  const dirty = !!form && !!initial.current && JSON.stringify(form) !== JSON.stringify(initial.current);

  // QA 24 November, bug 5: leaving (back button or gesture) with unsaved
  // changes asks first.
  useEffect(() => {
    return navigation.addListener('beforeRemove', (e) => {
      if (!dirty || saved.current) return;
      e.preventDefault();
      Alert.alert(t('profile.edit.discardTitle'), undefined, [
        { text: t('profile.edit.keepEditing'), style: 'cancel' },
        { text: t('profile.edit.discard'), style: 'destructive', onPress: () => navigation.dispatch(e.data.action) },
      ]);
    });
  }, [navigation, dirty, t]);

  // Coming back from Edit avatar shows the new one. The reload passes through
  // 'loading', so the last profile stays on screen and the form, seeded once,
  // keeps what's been typed.
  const [shown, setShown] = useState<Profile | null>(null);
  const reload = useRef(profile.reload);
  reload.current = profile.reload;
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focused.current) void reload.current();
      focused.current = true;
    }, [])
  );

  useEffect(() => {
    if (profile.status !== 'ready') return;
    const p = profile.profile;
    setShown(p);
    if (initial.current) return;
    const { country, national } = splitPhone(p.phone);
    const loaded: FormState = {
      username: p.username ?? '',
      fullName: p.full_name ?? '',
      phoneCountry: country,
      phoneNational: national,
      gender: p.gender ?? '',
      bio: p.bio ?? '',
      city: p.city ?? '',
      position: p.position ?? '',
      preferredFoot: p.preferred_foot ?? '',
      favouritePlayer: p.favourite_player ?? '',
      preferredDays: p.preferred_days ?? [],
      preferredTimes: p.preferred_times ?? [],
      showPhonePublicly: p.show_phone_publicly,
    };
    initial.current = loaded;
    setForm(loaded);
    // Only when a load finishes: `profile` itself is a new object every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.status === 'ready' ? profile.profile : null]);

  if (!shown || !form) {
    return (
      <SafeAreaView style={styles.screen} edges={['top']}>
        <View style={styles.content}>
          {profile.status === 'error' || profile.status === 'missing' ? (
            <Banner
              tone="danger"
              message={t('profile.loadFailed')}
              action={{ label: t('ui.tryAgain'), onPress: () => void profile.reload() }}
            />
          ) : (
            <Card testID="edit-profile-skeleton">
              <SkeletonText lines={6} />
            </Card>
          )}
        </View>
      </SafeAreaView>
    );
  }

  const activeProfile = shown;
  const name = activeProfile.full_name || activeProfile.username || t('profile.player');
  const phoneError = getPhoneNumberError(form.phoneCountry, form.phoneNational);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  async function save() {
    if (!form || busy) return;

    const trimmedUsername = form.username.trim();
    setUsernameError(null);
    if (!USERNAME_PATTERN.test(trimmedUsername)) {
      showUsernameError(usernameRulesMessage());
      return;
    }

    if (phoneError) {
      setError(phoneError);
      return;
    }

    setBusy(true);
    setError(null);

    const usernameChanged = trimmedUsername.toLowerCase() !== (activeProfile.username ?? '').toLowerCase();

    if (usernameChanged && !(await isUsernameAvailable(trimmedUsername))) {
      showUsernameError(t('profile.edit.usernameTaken', { username: trimmedUsername }));
      setBusy(false);
      return;
    }

    const { error: updateError } = await updateProfile(activeProfile.id, {
      username: trimmedUsername,
      full_name: form.fullName.trim() || null,
      phone: joinPhone(form.phoneCountry, form.phoneNational) || null,
      gender: form.gender || null,
      bio: form.bio.trim() || null,
      city: form.city || null,
      position: form.position || null,
      preferred_foot: form.preferredFoot || null,
      favourite_player: normaliseFavouritePlayer(form.favouritePlayer),
      preferred_days: form.preferredDays,
      preferred_times: form.preferredTimes,
      show_phone_publicly: form.showPhonePublicly,
    });

    setBusy(false);

    if (updateError) {
      // Never the server's own text. One account per number (spec 13,
      // phone numbers): says so when another account uses it.
      setError(updateError.message?.includes('phone_taken') ? describePhoneSaveError(updateError.message) : serverErrorFallback());
    } else {
      saved.current = true;
      router.back();
    }
  }

  /** The username's error goes under its field, scrolled into view. */
  function showUsernameError(message: string) {
    setError(null);
    setUsernameError(message);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView ref={scrollRef} contentContainerStyle={styles.content}>
        <Pressable
          testID="edit-profile-avatar"
          accessibilityRole="button"
          accessibilityLabel={t('profile.editAvatar')}
          onPress={() => router.push('/edit-avatar')}
          style={({ pressed }) => [styles.avatar, pressed && styles.pressed]}>
          <Avatar name={name} kit={avatarLook(activeProfile)} size={AVATAR} />
          <View style={styles.avatarBadge}>
            <IconSymbol name="pencil" size={BADGE_ICON} color={colors.greenInk} />
          </View>
        </Pressable>

        <View style={styles.row}>
          <Field half label={t('profile.edit.username')} testID="edit-profile-username-field">
            <AuthField
              style={styles.input}
              value={form.username}
              onChangeText={(v) => set('username', v)}
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel={t('profile.edit.username')}
            />
            {usernameError ? (
              <Text
                variant="callout"
                tone="danger"
                accessibilityLiveRegion="polite"
                testID="edit-profile-username-error"
              >
                {usernameError}
              </Text>
            ) : null}
          </Field>
          <Field half label={t('profile.edit.fullName')}>
            <AuthField
              style={styles.input}
              value={form.fullName}
              onChangeText={(v) => set('fullName', v)}
              autoCapitalize="words"
              accessibilityLabel={t('profile.edit.fullName')}
            />
          </Field>
        </View>

        <Field label={t('profile.edit.phone')}>
          <PhoneField
            country={form.phoneCountry}
            national={form.phoneNational}
            onChangeCountry={(c) => set('phoneCountry', c)}
            onChangeNational={(v) => set('phoneNational', v)}
          />
          {phoneError ? (
            <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
              {phoneError}
            </Text>
          ) : null}
        </Field>

        <View style={styles.toggleRow}>
          <Text variant="body" style={styles.flex}>
            {t('profile.edit.showNumber')}
          </Text>
          <Switch
            testID="edit-profile-show-phone"
            accessibilityLabel={t('profile.edit.showNumberA11y')}
            value={form.showPhonePublicly}
            onValueChange={(v) => set('showPhonePublicly', v)}
            trackColor={{ true: colors.green, false: colors.border }}
          />
        </View>

        <Field label={t('profile.edit.gender')}>
          <PickerRow
            name="gender"
            options={GENDERS}
            labelOf={genderLabel}
            value={form.gender}
            onChange={(v) => set('gender', v)}
          />
        </Field>

        <Field label={t('profile.edit.description')}>
          <AuthField
            value={form.bio}
            onChangeText={(v) => set('bio', v)}
            placeholder={t('profile.edit.aboutYou')}
            multiline
            numberOfLines={3}
            accessibilityLabel={t('profile.edit.description')}
            style={[styles.input, styles.textarea]}
          />
        </Field>

        <Field label={t('profile.edit.city')}>
          <PickerRow name="city" options={CITIES} labelOf={cityLabel} value={form.city} onChange={(v) => set('city', v)} />
        </Field>

        <Field label={t('nav.card.position')}>
          <PickerRow
            name="position"
            options={POSITIONS}
            labelOf={positionLabel}
            value={form.position}
            onChange={(v) => set('position', v)}
          />
        </Field>

        <Field label={t('nav.card.strongFoot')}>
          <PickerRow
            name="foot"
            options={FEET}
            labelOf={footLabel}
            value={form.preferredFoot}
            onChange={(v) => set('preferredFoot', v)}
          />
        </Field>

        <Field label={t('profile.favourite')}>
          <AuthField
            style={styles.input}
            testID="edit-profile-favourite-player"
            value={form.favouritePlayer}
            onChangeText={(v) => set('favouritePlayer', v)}
            maxLength={FAVOURITE_PLAYER_MAX}
            autoCapitalize="words"
            accessibilityLabel={t('profile.favourite')}
          />
        </Field>

        <Field label={t('profile.edit.days.title')}>
          <DayPicker value={form.preferredDays} onChange={(v) => set('preferredDays', v)} />
        </Field>

        <Field label={t('profile.edit.times.title')}>
          <TimePicker value={form.preferredTimes} onChange={(v) => set('preferredTimes', v)} />
        </Field>

        {error ? (
          <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}

        <View style={styles.save}>
          <Button testID="edit-profile-save" label={t('profile.edit.save')} icon="checkmark" size="lg" onPress={save} loading={busy} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const AVATAR = 96;
const BADGE = 32;
const BADGE_ICON = 16;

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  content: { gap: space.lg, padding: space.lg, paddingBottom: space.xxl },
  avatar: { alignSelf: 'center', borderRadius: radius.pill, borderWidth: 3, borderColor: colors.green },
  avatarBadge: {
    position: 'absolute',
    right: -space.xs,
    bottom: -space.xs,
    width: BADGE,
    height: BADGE,
    borderRadius: radius.pill,
    borderWidth: 3,
    borderColor: colors.canvas,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.8 },
  row: { flexDirection: 'row', gap: space.md },
  field: { gap: space.sm },
  half: { flex: 1 },
  label: { paddingHorizontal: space.xs },
  // No lineHeight on one line: on iOS it pushes the text down until it clips.
  input: { minHeight: controlSize.input, borderRadius: radius.pill, paddingHorizontal: space.lg, lineHeight: undefined },
  pickerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  days: { flexDirection: 'row', justifyContent: 'space-between' },
  toggleRow: {
    minHeight: controlSize.input,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    paddingLeft: space.lg,
    paddingRight: space.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  textarea: {
    minHeight: space.xxl * 2 + space.xl,
    borderRadius: radius.card,
    paddingTop: space.md,
    textAlignVertical: 'top',
  },
  save: { flexDirection: 'row', justifyContent: 'center', paddingTop: space.sm },
}));
