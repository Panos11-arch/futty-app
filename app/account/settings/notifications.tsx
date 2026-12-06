import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PillStack } from '@/components/menu-row';
import { WhatsAppSection } from '@/components/notifications/whatsapp-section';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { ListRow } from '@/components/ui/list-row';
import { SectionHeader } from '@/components/ui/section-header';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import {
  alwaysSentForViewer,
  notificationLabel,
  quietHoursCrossMidnight,
  quietHoursError,
  sectionsForViewer,
  type QuietHours,
} from '@/lib/notifications';
import { useAuth } from '@/lib/auth';
import { t as translate, useTranslation } from '@/lib/i18n';
import { NEXT_GAME_SETTING } from '@/lib/next-game';
import { syncNextGame } from '@/lib/next-game-sync';
import { preferences } from '@/lib/preferences';
import { registerForPushNotifications, unregisterPushNotifications } from '@/lib/push-notifications';
import { useTheme } from '@/lib/theme';
import { useNotificationSettings } from '@/lib/use-notification-settings';
import { useProfile } from '@/lib/use-profile';
import { isVenueStaff } from '@/lib/venue-staff';

function describePushFailure(reason: string) {
  switch (reason) {
    case 'not_supported_on_web':
      return translate('notificationSettings.pushNeedsPhoneOs');
    case 'not_a_physical_device':
      return translate('notificationSettings.pushNeedsRealPhone');
    case 'permission_denied':
      return translate('notificationSettings.pushDenied');
    case 'no_project_id':
      return translate('notificationSettings.pushNotSetUp');
    default:
      return reason;
  }
}

/** This phone's push token: registering it is what lets any push arrive. */
function DevicePushRow() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const profile = useProfile();
  const [enabled, setEnabled] = useState(preferences.isPushNotificationsEnabled());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle(next: boolean) {
    if (profile.status !== 'ready') return;
    setBusy(true);
    setError(null);
    if (next) {
      const result = await registerForPushNotifications(profile.profile.id);
      if (result.ok) {
        preferences.setPushNotificationsEnabled(true);
        setEnabled(true);
      } else {
        setError(describePushFailure(result.reason));
      }
    } else {
      await unregisterPushNotifications(profile.profile.id);
      preferences.setPushNotificationsEnabled(false);
      setEnabled(false);
    }
    setBusy(false);
  }

  return (
    <View style={styles.section}>
      <PillStack>
        <ListRow
          variant="pill"
          title={t('notificationSettings.push')}
          leading={{ icon: 'bell.fill' }}
          trailing={
            <Switch
              accessibilityLabel={t('notificationSettings.push')}
              value={enabled}
              onValueChange={toggle}
              disabled={busy || profile.status !== 'ready'}
              trackColor={{ true: colors.green, false: colors.border }}
            />
          }
        />
      </PillStack>
      {error ? <Banner tone="danger" message={error} /> : null}
    </View>
  );
}

const toHHMM = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

function dateFor(hhmm: string | undefined) {
  const d = new Date();
  const [h, m] = (hhmm ?? '22:00').split(':').map(Number);
  d.setHours(h, m, 0, 0);
  return d;
}

/** One time row; the picker gives a wall-clock time, read as Cyprus time.
 *  id keeps the testIDs (quiet-start, quiet-end) in every language. */
function TimeRow({
  id,
  value,
  onChange,
}: {
  id: 'start' | 'end';
  value: string | undefined;
  onChange: (v: string) => void;
}) {
  const { t } = useTranslation();
  const label = t(`notificationSettings.${id}`);
  const [showIOS, setShowIOS] = useState(false);
  function open() {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: dateFor(value),
        mode: 'time',
        is24Hour: true,
        onChange: (event, selected) => {
          if (event.type === 'set' && selected) onChange(toHHMM(selected));
        },
      });
    } else {
      setShowIOS((v) => !v);
    }
  }
  return (
    <View>
      <ListRow
        variant="pill"
        testID={`quiet-${id}`}
        title={label}
        accessibilityLabel={t('notificationSettings.timeA11y', { label, time: value ?? t('notificationSettings.notSet') })}
        trailing={
          <Text variant="body" tone={value ? 'ink' : 'inkMuted'} tabular>
            {value ?? t('notificationSettings.pickTime')}
          </Text>
        }
        chevron
        onPress={open}
      />
      {Platform.OS === 'ios' && showIOS ? (
        <DateTimePicker
          testID={`quiet-${id}-picker`}
          value={dateFor(value)}
          mode="time"
          display="spinner"
          is24Hour
          onChange={(event, selected) => {
            if (event.type === 'set' && selected) onChange(toHHMM(selected));
          }}
        />
      ) : null}
    </View>
  );
}

function QuietHoursSection({
  saved,
  onSave,
}: {
  saved: QuietHours | null;
  onSave: (q: QuietHours | null) => Promise<{ error: unknown }>;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [on, setOn] = useState(saved !== null);
  const [draft, setDraft] = useState<Partial<QuietHours>>(saved ?? {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setOn(saved !== null);
    setDraft(saved ?? {});
  }, [saved]);

  const invalid = quietHoursError(draft);
  const changed = !saved || saved.starts !== draft.starts || saved.ends !== draft.ends;

  async function toggle(next: boolean) {
    setError(null);
    if (next) {
      // No defaults (match-record.md decision 1a.6): nothing is saved until both times are picked.
      setOn(true);
      return;
    }
    setOn(false);
    setDraft({});
    if (saved) {
      setBusy(true);
      const { error: e } = await onSave(null);
      setBusy(false);
      if (e) {
        setOn(true);
        setDraft(saved);
        setError(t('notificationSettings.quietOffFailed'));
      }
    }
  }

  async function save() {
    if (invalid || !draft.starts || !draft.ends) return;
    setBusy(true);
    setError(null);
    const { error: e } = await onSave({ starts: draft.starts, ends: draft.ends });
    setBusy(false);
    if (e) setError(t('notificationSettings.quietSaveFailed'));
  }

  return (
    <View style={styles.section}>
      <PillStack>
        <ListRow
          variant="pill"
          title={t('notificationSettings.quietHours')}
          trailing={
            <Switch
              accessibilityLabel={t('notificationSettings.quietHours')}
              value={on}
              onValueChange={toggle}
              disabled={busy}
              trackColor={{ true: colors.green, false: colors.border }}
            />
          }
        />
        {on ? (
          <>
            <TimeRow id="start" value={draft.starts} onChange={(v) => setDraft((d) => ({ ...d, starts: v }))} />
            <TimeRow id="end" value={draft.ends} onChange={(v) => setDraft((d) => ({ ...d, ends: v }))} />
          </>
        ) : null}
      </PillStack>
      {on ? (
        <View style={styles.quietFooter}>
          <Text variant="caption" tone="inkMuted">
            {draft.starts && draft.ends && !invalid && quietHoursCrossMidnight({ starts: draft.starts, ends: draft.ends })
              ? t('notificationSettings.cyprusTimeNextDay')
              : t('notificationSettings.cyprusTime')}
          </Text>
          {draft.starts && draft.ends && invalid ? (
            <Text variant="callout" tone="danger">
              {invalid}
            </Text>
          ) : null}
          {changed ? (
            <Button label={t('notificationSettings.saveQuietHours')} onPress={save} loading={busy} disabled={invalid !== null} />
          ) : null}
        </View>
      ) : null}
      {error ? <Banner tone="danger" message={error} /> : null}
    </View>
  );
}

/** Per-type settings and quiet hours (match-record.md section 4.10, decision
 *  1d), written to the player's own notification_settings and
 *  notification_quiet_hours rows. Which types exist, and which are always
 *  sent, comes from the server. */
export default function NotificationSettingsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const s = useNotificationSettings();
  const profile = useProfile();
  // Venue staff, decided as Profile decides whether to show the Venue dashboard entry.
  const isStaff = isVenueStaff(profile);
  const sections = s.status === 'ready' ? sectionsForViewer(s.sections, isStaff) : [];
  const alwaysSent = s.status === 'ready' ? alwaysSentForViewer(s.alwaysSent, isStaff) : [];
  const [writeError, setWriteError] = useState<string | null>(null);
  const { user } = useAuth();

  async function toggle(type: string, enabled: boolean) {
    setWriteError(null);
    const { error } = await s.setEnabled(type, enabled);
    if (error) setWriteError(t('notificationSettings.changeFailed', { label: notificationLabel(type) }));
    // S20B: the lock screen's next game shows or goes at once on this phone.
    else if (type === NEXT_GAME_SETTING && user) void syncNextGame(user.id);
  }

  return (
    <SafeAreaView style={styles.flex} edges={['bottom']}>
      <Stack.Screen options={{ title: t('notificationSettings.title') }} />
      <ScrollView contentContainerStyle={styles.content}>
        <DevicePushRow />

        {s.status === 'loading' ? (
          <View testID="notification-settings-skeleton">
            <SkeletonText lines={6} />
          </View>
        ) : null}

        {s.status === 'error' ? (
          <Banner
            tone="danger"
            message={t('notificationSettings.loadFailed')}
            action={{ label: t('notificationSettings.tryAgain'), onPress: s.reload }}
          />
        ) : null}

        {s.status === 'ready' ? (
          <>
            {writeError ? <Banner tone="danger" message={writeError} /> : null}
            {sections.map((section) => (
              <View key={section.key} style={styles.section}>
                <SectionHeader title={t(`notifications.groups.${section.key}`)} />
                <PillStack>
                  {section.types.map((type) => {
                    const label = notificationLabel(type);
                    return (
                      <ListRow
                        variant="pill"
                        key={type}
                        testID={`notification-${type}`}
                        title={label}
                        trailing={
                          <Switch
                            testID={`switch-${type}`}
                            accessibilityLabel={label}
                            value={s.settings[type] ?? true}
                            onValueChange={(v) => toggle(type, v)}
                            trackColor={{ true: colors.green, false: colors.border }}
                          />
                        }
                      />
                    );
                  })}
                </PillStack>
              </View>
            ))}

            {alwaysSent.length > 0 ? (
              <View style={styles.section}>
                {/* Why these can't be turned off is in Help. */}
                <SectionHeader title={t('notificationSettings.alwaysSent')} />
                <PillStack>
                  {alwaysSent.map((type) => (
                    <ListRow variant="pill" key={type} testID={`notification-${type}`} title={notificationLabel(type)} />
                  ))}
                </PillStack>
              </View>
            ) : null}

            <WhatsAppSection />

            <QuietHoursSection saved={s.quietHours} onSave={s.saveQuietHours} />
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  content: {
    gap: space.xl,
    padding: space.lg,
    paddingBottom: space.xxl,
  },
  section: { gap: space.sm },
  quietFooter: { gap: space.sm },
});
