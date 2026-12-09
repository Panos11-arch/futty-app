import { Share } from 'react-native';

import { t } from '@/lib/i18n';

// Unset until the app has a real App Store / Play Store listing — there is no
// download link to share yet. Set EXPO_PUBLIC_APP_DOWNLOAD_URL once one exists;
// the message below degrades gracefully without it rather than link to nothing.
const DOWNLOAD_URL = process.env.EXPO_PUBLIC_APP_DOWNLOAD_URL;

/** Opens the OS share sheet (Messages, WhatsApp, Messenger, copy link, etc. —
 *  whichever the device has installed) with an invite message for someone who
 *  doesn't have the app yet. */
export async function shareTeamInvite(params: { teamName: string; inviterUsername: string | null }) {
  // N4b-4a: in the sender's language; each paragraph is a whole sentence.
  const lines = [t('bookSearch.inviteShare.comePlay', { team: params.teamName })];

  lines.push(
    DOWNLOAD_URL
      ? t('bookSearch.inviteShare.download', { url: DOWNLOAD_URL })
      : t('bookSearch.inviteShare.notOnStore')
  );

  if (params.inviterUsername) {
    lines.push(t('bookSearch.inviteShare.sendUsername', { username: params.inviterUsername }));
  }

  return Share.share({ message: lines.join('\n\n') });
}
