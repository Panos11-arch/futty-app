// "From your contacts" in Find players (S7; was Community's Contacts view).
// The same logic as before: read the phone's contacts only when the section
// is opened, show who's on Futty (Follow, Block, Report) and invite the rest.
// The server leaves out the other age group (A4, A5).
import { useEffect, useState } from 'react';
import { AppState, Linking, View } from 'react-native';

import { FollowToggle } from '@/components/community/follow-toggle';
import { useOpenPlayer } from '@/components/friends/profile-sheet';
import { PersonRow, RowsSkeleton } from '@/components/community/person-row';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ICON } from '@/components/ui/foundation';
import { IconButton } from '@/components/ui/icon-button';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { ListRow } from '@/components/ui/list-row';
import { SectionHeader } from '@/components/ui/section-header';
import { Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { hairline, space } from '@/constants/futty-theme';
import { useAuth } from '@/lib/auth';
import { useTranslation } from '@/lib/i18n';
import type { MatchedContact, UnmatchedContact } from '@/lib/contacts';
import { shareFuttyInvite } from '@/lib/invite-links';
import { submitReport } from '@/lib/moderation';
import { makeStyles, useTheme } from '@/lib/theme';
import { useBlocks } from '@/lib/use-blocks';
import { useContacts } from '@/lib/use-contacts';
import type { useFollows } from '@/lib/use-follows';

/** Block + report for a matched contact, collapsed behind a flag icon so the
 *  default row stays compact. Reporting is insert-only
 *  (supabase/moderation.sql): there's nothing to show back afterward beyond
 *  a plain confirmation. */
function ContactModerationPanel({ playerId, blocks }: { playerId: string; blocks: ReturnType<typeof useBlocks> }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { user } = useAuth();
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const blocked = blocks.isBlocked(playerId);

  async function toggleBlock() {
    setBusy(true);
    setError(null);
    const { error: toggleError } = await blocks.toggle(playerId);
    setBusy(false);
    if (toggleError) setError(toggleError.message);
  }

  async function sendReport() {
    if (!user || !reason.trim() || busy) return;
    setBusy(true);
    setError(null);
    const { error: reportError } = await submitReport({
      reporterId: user.id,
      reportedUserId: playerId,
      context: 'player',
      reason: reason.trim(),
    });
    setBusy(false);
    if (reportError) {
      setError(reportError.message);
    } else {
      setReported(true);
      setReporting(false);
      setReason('');
    }
  }

  if (reporting) {
    return (
      <View style={styles.moderationPanel}>
        <TextField
          label={t('community.contacts.reportTitle')}
          value={reason}
          onChangeText={setReason}
          placeholder={t('community.contacts.reportWhy')}
          multiline
        />
        {error ? (
          <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}
        <View style={styles.buttonRow}>
          <Button label={t('community.contacts.sendReport')} onPress={sendReport} disabled={!reason.trim()} loading={busy} />
          <Button label={t('community.cancel')} variant="secondary" onPress={() => setReporting(false)} disabled={busy} />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.moderationPanel}>
      {reported ? (
        <Text variant="callout" tone="inkMuted">
          {t('community.contacts.reported')}
        </Text>
      ) : null}
      {error ? (
        <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <View style={styles.buttonRow}>
        <Button
          label={blocked ? t('community.contacts.unblock') : t('community.contacts.block')}
          variant="secondary"
          onPress={toggleBlock}
          loading={busy}
        />
        <Button label={t('community.contacts.report')} variant="secondary" onPress={() => setReporting(true)} disabled={busy} />
      </View>
    </View>
  );
}

function MatchedContactRow({
  contact,
  follows,
  blocks,
}: {
  contact: MatchedContact;
  follows: ReturnType<typeof useFollows>;
  blocks: ReturnType<typeof useBlocks>;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const openPlayer = useOpenPlayer();
  const blocked = blocks.isBlocked(contact.match.profileId);

  return (
    <PersonRow
      testID={`contact-${contact.id}`}
      name={contact.name}
      subtitle={contact.match.username ? `@${contact.match.username}` : null}
      onPress={() => openPlayer(contact.match.profileId)}
      actions={
        <>
          <FollowToggle
            testID={`contact-follow-${contact.id}`}
            targetType="player"
            targetId={contact.match.profileId}
            name={contact.name}
            follows={follows}
          />
          <IconButton
            icon="flag.fill"
            size="small"
            tone={blocked ? 'danger' : 'inkMuted'}
            accessibilityLabel={t('community.contacts.moderate')}
            onPress={() => setOpen((v) => !v)}
          />
        </>
      }>
      {open ? <ContactModerationPanel playerId={contact.match.profileId} blocks={blocks} /> : null}
    </PersonRow>
  );
}

function UnmatchedContactRow({ contact }: { contact: UnmatchedContact }) {
  const { t } = useTranslation();
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // S20A (c): Invite shares the caller's futty.app/i link; opening it sends
  // him a friend request.
  async function invite() {
    setBusy(true);
    const { error: failed } = await shareFuttyInvite();
    setBusy(false);
    setError(failed);
    if (!failed) setSent(true);
  }

  return (
    <PersonRow
      testID={`contact-${contact.id}`}
      name={contact.name}
      actions={
        <Button
          testID={`contact-invite-${contact.id}`}
          label={sent ? t('community.contacts.sent') : error ? t('community.tryAgain') : t('community.contacts.invite')}
          variant="secondary"
          loading={busy}
          onPress={invite}
        />
      }>
      {error ? (
        <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </PersonRow>
  );
}

/** The contacts list itself. Reads contacts once, when it first mounts. */
export function ContactsList({ follows }: { follows: ReturnType<typeof useFollows> }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const contacts = useContacts();
  const blocks = useBlocks();

  useEffect(() => {
    contacts.load();
    // Only on first mount — load() is stable (useCallback with no deps) and
    // re-running it on every render would re-prompt/re-scan the whole
    // contact list pointlessly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // After "Don't Allow" iOS won't ask again: the person turns contacts on in
  // Settings, so check again each time they come back to the app.
  const waitingForSettings = contacts.status === 'denied' && !contacts.canAskAgain;
  const { recheck } = contacts;
  useEffect(() => {
    if (!waitingForSettings) return;
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') recheck();
    });
    return () => subscription.remove();
  }, [waitingForSettings, recheck]);

  if (contacts.status === 'idle' || contacts.status === 'loading') {
    return <RowsSkeleton testID="contacts-skeleton" />;
  }

  if (contacts.status === 'denied') {
    return (
      // EmptyState's layout, with a testID on the button (Try again or Open Settings).
      <View style={styles.denied}>
        <IconSymbol name="person.2.fill" size={ICON.regular} color={colors.inkMuted} />
        <Text variant="body" tone="inkMuted" style={styles.deniedMessage}>
          {t('community.contacts.allow')}
        </Text>
        {contacts.canAskAgain ? (
          <Button testID="contacts-try-again" label={t('community.tryAgain')} variant="secondary" onPress={contacts.load} />
        ) : (
          <Button
            testID="contacts-open-settings"
            label={t('community.contacts.openSettings')}
            variant="secondary"
            onPress={() => Linking.openSettings()}
          />
        )}
      </View>
    );
  }

  if (contacts.status === 'error') {
    return (
      <Banner
        tone="danger"
        message={t('community.contacts.loadFailed')}
        action={{ label: t('community.tryAgain'), onPress: contacts.load }}
      />
    );
  }

  return (
    <View style={styles.sections}>
      {contacts.matched.length > 0 ? (
        <View style={styles.list}>
          <SectionHeader title={t('community.contacts.onFutty', { n: contacts.matched.length })} />
          {contacts.matched.map((contact) => (
            <MatchedContactRow key={contact.id} contact={contact} follows={follows} blocks={blocks} />
          ))}
        </View>
      ) : null}

      {contacts.unmatched.length > 0 ? (
        <View style={styles.list}>
          <SectionHeader title={t('community.contacts.inviteContacts', { n: contacts.unmatched.length })} />
          {contacts.unmatched.map((contact) => (
            <UnmatchedContactRow key={contact.id} contact={contact} />
          ))}
        </View>
      ) : null}

      {contacts.matched.length === 0 && contacts.unmatched.length === 0 ? (
        <EmptyState icon="person.2.fill" message={t('community.contacts.none')} />
      ) : null}
    </View>
  );
}

/** Collapsed until tapped, so the contacts permission is asked only then. */
export function ContactsSection({ follows }: { follows: ReturnType<typeof useFollows> }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <View style={styles.list}>
      <Card padded={false}>
        <ListRow
          testID="community-contacts"
          title={t('community.contacts.fromContacts')}
          leading={{ icon: 'person.2.fill' }}
          chevron={!open}
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen((v) => !v)}
        />
      </Card>
      {open ? <ContactsList follows={follows} /> : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  sections: { gap: space.xl },
  denied: { alignItems: 'center', gap: space.md, paddingVertical: space.xxl, paddingHorizontal: space.lg },
  deniedMessage: { textAlign: 'center' },
  list: { gap: space.md },
  moderationPanel: {
    gap: space.sm,
    paddingTop: space.md,
    borderTopWidth: hairline,
    borderTopColor: colors.border,
  },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
}));
