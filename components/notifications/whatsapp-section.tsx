// WhatsApp reminders in Notification settings (A9; 05 section 13): the
// player adds their WhatsApp number, then picks push, WhatsApp or both for
// each reminder that can go by WhatsApp. Hidden while Futty has WhatsApp
// switched off. The server checks every write.
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ListRow } from '@/components/ui/list-row';
import { SectionHeader } from '@/components/ui/section-header';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { notificationLabel } from '@/lib/notifications';
import {
  type Channel,
  describeWhatsAppError,
  getWhatsAppState,
  setNotificationChannel,
  setWhatsAppNumber,
  stopWhatsApp,
  type WhatsAppState,
} from '@/lib/whatsapp';

const CHANNELS: Channel[] = ['push', 'whatsapp', 'both'];

type Load = { status: 'loading' } | { status: 'error' } | { status: 'ready'; state: WhatsAppState };

export function WhatsAppSection() {
  const { t } = useTranslation();
  const channels = CHANNELS.map((value) => ({ value, label: t(`whatsapp.${value}`) }));
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const { state, error: loadError } = await getWhatsAppState();
    setLoad(loadError || !state ? { status: 'error' } : { status: 'ready', state });
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  if (load.status === 'loading') {
    return (
      <View testID="whatsapp-skeleton">
        <SkeletonText lines={2} />
      </View>
    );
  }
  if (load.status === 'error') {
    return <Banner tone="danger" message={t('whatsapp.loadFailed')} action={{ label: t('whatsapp.tryAgain'), onPress: reload }} />;
  }
  const { state } = load;
  if (!state.enabled) return null;

  async function run(action: () => Promise<{ error: { message: string } | null }>) {
    setBusy(true);
    setError(null);
    const { error: actionError } = await action();
    if (actionError) setError(describeWhatsAppError(actionError.message));
    await reload();
    setBusy(false);
  }

  return (
    <View style={styles.section} testID="whatsapp-section">
      {/* How it works, and Reply STOP, is in Help ("How do WhatsApp reminders work?"). */}
      <SectionHeader title={t('whatsapp.title')} />
      {error ? <Banner tone="danger" message={error} /> : null}
      {state.phone ? (
        <>
          <ListRow
            variant="pill"
            title={state.phone}
            subtitle={t('whatsapp.yourNumber')}
            leading={{ icon: 'bubble.left.fill' }}
            trailing={<Button label={t('whatsapp.stop')} variant="plain" onPress={() => run(stopWhatsApp)} disabled={busy} />}
          />
          {state.types.map((type) => (
            <View key={type} style={styles.choice} testID={`whatsapp-channel-${type}`}>
              <Text variant="body">{notificationLabel(type)}</Text>
              <SegmentedControl
                accessibilityLabel={t('whatsapp.channelA11y', { label: notificationLabel(type) })}
                options={channels}
                value={state.channels[type] ?? 'push'}
                onChange={(channel) => run(() => setNotificationChannel(type, channel))}
              />
            </View>
          ))}
        </>
      ) : (
        <Card>
          <View style={styles.form}>
            <TextField
              label={t('whatsapp.number')}
              placeholder="+357 99 123456"
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              autoComplete="tel"
              textContentType="telephoneNumber"
            />
            <Button
              label={t('whatsapp.turnOn')}
              onPress={() => run(() => setWhatsAppNumber(phone))}
              disabled={busy || phone.trim() === ''}
            />
          </View>
        </Card>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.sm },
  choice: { gap: space.xs },
  form: { gap: space.md },
});
