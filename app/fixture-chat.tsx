import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import { ChatHeader } from '@/components/messages/chat-header';
import { ChatView } from '@/components/messages/chat-view';
import { ReportSheet } from '@/components/messages/report-sheet';
import { useAuth } from '@/lib/auth';
import {
  getFixture,
  listFixtureMessages,
  sendFixtureMessage,
  type Fixture,
  type FixtureMessage,
} from '@/lib/fixtures';
import { dateKeyToDate, dayLabel } from '@/lib/days';
import { describeLeagueError } from '@/lib/league-errors';
import { teamHref, type ChatMessage } from '@/lib/messages';
import { useTranslation } from '@/lib/i18n';
import { submitReport } from '@/lib/moderation';
import { useRealtimeChannelName } from '@/lib/realtime';
import { supabase } from '@/lib/supabase';
import { useMyCaptainTeamIds } from '@/lib/use-fixtures';

/** A fixture message in the shared chat's shape: "mine" is my team's.
 *  R8 core: the sender's name when the server gives one (decision 1, Panos,
 *  7 December), otherwise the team's, as before. Newest first. */
export function fixtureChatMessages(messages: FixtureMessage[], myTeamId: string | null): ChatMessage[] {
  return [...messages]
    .map((m) => ({
      id: m.id,
      sender_id: m.sender_key || m.sender_team_id,
      sender_name: m.sender_name?.trim() || m.sender_team_name || '',
      mine: !!myTeamId && m.sender_team_id === myTeamId,
      body: m.message,
      client_id: null,
      created_at: m.created_at,
    }))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

/** R8: the header's facts, one per grey pill: the day, the time and the
 *  venue, each left out until the fixture has it. The same day and time
 *  words as formatFixtureWhen (lib/fixtures.ts), never joined with "·". */
export function fixtureChatFacts(fixture: Fixture, now: Date = new Date()): string[] {
  const facts: string[] = [];
  if (fixture.scheduled_day) facts.push(dayLabel(dateKeyToDate(fixture.scheduled_day), now));
  const time = fixture.scheduled_time?.slice(0, 5);
  if (time) facts.push(time);
  if (fixture.venue?.name) facts.push(fixture.venue.name);
  return facts;
}

/**
 * The fixture chat between the two captains of a league fixture (S13:
 * restyled with the messages components). Free text is refused when either
 * captain is a minor (A6); the server says so and the text stays.
 *
 * R8 (Futty Redesign 2): the chat parts' 'pills' look. R8 core: the other
 * side's messages show the sender's circle and name (fixture_chat_messages
 * names him); a message without one, or from someone hidden from me, shows
 * the team's. No Captain pill: only captains can send (Panos, 7 December).
 */
export default function FixtureChatScreen() {
  const { t } = useTranslation();
  const { fixtureId } = useLocalSearchParams<{ fixtureId: string }>();
  const myCaptainTeamIds = useMyCaptainTeamIds();
  const { user } = useAuth();

  const [fixture, setFixture] = useState<Fixture | null>(null);
  const [messages, setMessages] = useState<FixtureMessage[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const channelName = useRealtimeChannelName(`fixture-messages-${fixtureId ?? 'none'}`);

  const loadMessages = useCallback(async () => {
    if (!fixtureId) return;
    const { data, error } = await listFixtureMessages(fixtureId);
    if (error) setLoadError(error.message);
    else {
      setLoadError(null);
      setMessages((data ?? []) as unknown as FixtureMessage[]);
    }
  }, [fixtureId]);

  useEffect(() => {
    if (!fixtureId) return;
    getFixture(fixtureId).then(({ data }) => setFixture(data));
    loadMessages();
  }, [fixtureId, loadMessages]);

  // Live for both captains. A realtime row has no names (and never who sent
  // it: the column isn't readable), so this reloads the list rather than
  // append it.
  useEffect(() => {
    if (!fixtureId) return;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'fixture_messages', filter: `fixture_id=eq.${fixtureId}` },
        () => loadMessages()
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [channelName, fixtureId, loadMessages]);

  async function send(body: string) {
    if (!fixtureId) return false;
    setSendError(null);
    const { error } = await sendFixtureMessage(fixtureId, body);
    if (error) {
      setSendError(describeLeagueError(error));
      return false;
    }
    loadMessages();
    return true;
  }

  async function sendReport(reason: string): Promise<string | null> {
    if (!user || !fixtureId) return null;
    const { error } = await submitReport({ reporterId: user.id, context: 'fixture_chat', contextId: fixtureId, reason });
    return error ? t('match.chat.reportFailed') : null;
  }

  const myTeamId = fixture
    ? myCaptainTeamIds.has(fixture.home_team_id)
      ? fixture.home_team_id
      : fixture.away_team_id
    : null;
  const title = fixture
    ? t('match.versus', {
        a: fixture.home_team?.name ?? t('match.fixtures.unknownTeam'),
        b: fixture.away_team?.name ?? t('match.fixtures.unknownTeam'),
      })
    : '';
  // S22: the title opens the other captain's team (the one you're talking to).
  const otherTeamId = fixture ? (myTeamId === fixture.home_team_id ? fixture.away_team?.id : fixture.home_team?.id) : null;

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <ChatView
        header={
          <ChatHeader
            look="pills"
            facts={fixture ? fixtureChatFacts(fixture) : []}
            title={title}
            onOpenTitle={otherTeamId ? () => router.push(teamHref(otherTeamId)) : undefined}
            onBack={() => (router.canGoBack() ? router.back() : router.replace('/upcoming-fixtures'))}
            onMore={fixture ? () => setReportOpen(true) : undefined}
          />
        }
        messages={messages ? fixtureChatMessages(messages, myTeamId) : null}
        loadError={loadError}
        onRetryLoad={loadMessages}
        onSend={send}
        sendError={sendError}
        emptyLine={t('match.chat.empty')}
        keepOnFailure
        look="pills"
      />
      <ReportSheet visible={reportOpen} onClose={() => setReportOpen(false)} onSend={sendReport} />
    </>
  );
}
