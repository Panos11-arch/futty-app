// S21: a dream team, read-only. ?profileId=<id> for someone else's; without
// it, your own. Not listed in app/_layout.tsx (a shared file): the route
// works on its own, like check-in.tsx.
import { useLocalSearchParams } from 'expo-router';

import { DreamTeamView } from '@/components/dream-team/dream-team-view';
import { useAuth } from '@/lib/auth';
import { parseFormat } from '@/lib/dream-teams';

export default function DreamTeamScreen() {
  const { format, profileId } = useLocalSearchParams<{ format?: string; profileId?: string }>();
  const { user } = useAuth();
  return <DreamTeamView owner={{ profileId: profileId || user?.id || null }} format={parseFormat(format)} />;
}
