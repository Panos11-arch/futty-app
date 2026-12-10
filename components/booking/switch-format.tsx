// The booker's "Switch to 6 v 6" / "Switch to 5 v 5" (P12; spec 13
// "Switching after booking"). Shown only when booking_detail says the caller
// can switch now. The first tap shows what the switch means for the
// players' money, with the server's amounts; only the second tap switches.
// The server's refusals are shown in plain words.
//
// P2 (Panos, 8 December): a 7 v 7 on two 5-a-side pitches switches to 5 v 5
// on one of them. Its sheet has a dark "Now 5 v 5" header, a yellow notice,
// the 7 v 7 / 5 v 5 choice, the players above 10 with Bench / Remove and a
// line under each, one money line (the server's row for the number
// benched), and which pitch is freed, above "Switch to 5 v 5". Switch stays
// off until every player above 10 is marked.
//
// P2b (Panos, 8 December): the same sheet on a half pitch, for either
// captain the server lets switch. Bench / Remove only for the switching
// captain's own players above 5; a line for his team and one for the other
// team, both the server's. A captain the other team's size stops gets the
// server's reason and no button.
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Banner, Button, Card, Chip, SegmentedControl, Sheet, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import type { SwitchInfo } from '@/lib/booking-search';
import {
  allMarked,
  halfOtherLine,
  halfTeamLine,
  halfWaitingMessage,
  isSevenSwitch,
  markedCount,
  sevenFreedLine,
  sevenMoneyLine,
  sevenNotice,
  sevenPlayerLine,
  switchButtonLabel,
  switchClosesLabel,
  switchMoneyWords,
  switchTarget,
  type SevenSwitchInfo,
  type SwitchChoice,
  type SwitchChoices,
} from '@/lib/booking-switch';
import { useTranslation } from '@/lib/i18n';

export type SwitchFormatProps = {
  info: SwitchInfo | null | undefined;
  isBooker: boolean;
  /** The booking is live: not cancelled and not started. */
  live: boolean;
  /** The booker holds a spot in the game. */
  inGame: boolean;
  /** 5 v 5, 6 v 6 or 7 v 7 now. */
  playersPerSide: number;
  venueName: string;
  /** The second tap: resolves to null once switched, or the message to show.
   *  choices: a 7 v 7's Bench / Remove marks, when it has players above 10. */
  onSwitch: (to: 5 | 6, choices?: SwitchChoices) => Promise<string | null>;
};

export function SwitchFormat({ info, isBooker, live, inGame, venueName, onSwitch }: SwitchFormatProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // P2: the 7 v 7 / 5 v 5 choice and the booker's marks.
  const [format, setFormat] = useState<'7' | '5'>('5');
  const [choices, setChoices] = useState<SwitchChoices>({});
  // Guards a double tap on Confirm before the first one has re-rendered.
  const busy = useRef(false);

  const to = live && info ? switchTarget(info, isBooker) : null;
  // P2b: a half-pitch captain the other team's size stops: why, no button.
  const waiting = live ? halfWaitingMessage(info) : null;
  if (waiting) {
    return (
      <View style={styles.section}>
        <Text variant="callout" tone="inkMuted">
          {waiting}
        </Text>
      </View>
    );
  }
  if (to === null || !info) return null;
  const target = to;
  const seven = isSevenSwitch(info) ? info : null;

  function close() {
    if (busy.current) return;
    setOpen(false);
    setError(null);
  }

  async function confirm() {
    if (busy.current) return;
    busy.current = true;
    setSwitching(true);
    setError(null);
    const message = seven && seven.extras_needed > 0 ? await onSwitch(target, choices) : await onSwitch(target);
    busy.current = false;
    setSwitching(false);
    if (message) setError(message);
    else setOpen(false);
  }

  return (
    <View style={styles.section}>
      <Button
        label={switchButtonLabel(target)}
        variant="secondary"
        onPress={() => {
          setError(null);
          setFormat('5');
          setChoices({});
          setOpen(true);
        }}
        fullWidth
      />
      <Text variant="caption" tone="inkMuted">
        {switchClosesLabel(info)}
      </Text>
      {seven ? (
        <Sheet
          visible={open}
          onClose={close}
          title={t('booking.detail.switchTitle', { label: switchButtonLabel(target) })}
          closeOnSwipe="handle"
          primaryAction={{
            label: switchButtonLabel(target),
            onPress: confirm,
            loading: switching,
            disabled: format !== '5' || !allMarked(seven, choices),
            testID: 'switch-seven-confirm',
          }}
          secondaryAction={{ label: t('bookingSwitch.keep'), disabled: switching }}>
          <SevenToFive
            info={seven}
            format={format}
            onFormat={setFormat}
            choices={choices}
            onChoices={setChoices}
            inGame={inGame}
          />
          {error ? <Banner tone="danger" message={error} /> : null}
        </Sheet>
      ) : (
        <Sheet
          visible={open}
          onClose={close}
          title={t('booking.detail.switchTitle', { label: switchButtonLabel(target) })}
          primaryAction={{ label: t('bookingSwitch.confirm'), onPress: confirm, loading: switching }}
          secondaryAction={{ label: t('bookingSwitch.keep'), disabled: switching }}>
          {switchMoneyWords(info, venueName, inGame).map((line) => (
            <Text key={line} variant="body">
              {line}
            </Text>
          ))}
          {error ? <Banner tone="danger" message={error} /> : null}
        </Sheet>
      )}
    </View>
  );
}

type SevenToFiveProps = {
  info: SevenSwitchInfo;
  format: '7' | '5';
  onFormat: (format: '7' | '5') => void;
  choices: SwitchChoices;
  onChoices: (choices: SwitchChoices) => void;
  inGame: boolean;
};

/** P2: the 7 v 7 -> 5 v 5 sheet's content. */
function SevenToFive({ info, format, onFormat, choices, onChoices, inGame }: SevenToFiveProps) {
  const { t } = useTranslation();
  const full = markedCount(choices) >= info.extras_needed;
  const freed = sevenFreedLine(info);
  const other = info.half ? halfOtherLine(info) : null;

  function mark(shareId: string, choice: SwitchChoice) {
    const next = { ...choices };
    if (next[shareId] === choice) delete next[shareId];
    else next[shareId] = choice;
    onChoices(next);
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Card tone="night">
        <Text variant="title" tone="onNight" accessibilityRole="header">
          {t('bookingSwitch.seven.header')}
        </Text>
        {info.kept_pitch ? (
          <Text variant="caption" tone="onNightMuted">
            {t('bookingSwitch.seven.headerOn', { pitch: info.kept_pitch })}
          </Text>
        ) : null}
      </Card>
      <Banner tone="warning" message={sevenNotice(info).join(' ')} />
      <SegmentedControl
        accessibilityLabel={t('bookingSwitch.seven.format')}
        options={[
          { value: '7', label: t('bookingSwitch.seven.seven'), testID: 'switch-seven-keep' },
          { value: '5', label: t('bookingSwitch.seven.five'), testID: 'switch-seven-five' },
        ]}
        value={format}
        onChange={onFormat}
      />
      {format === '5' ? (
        <>
          {info.extras_needed > 0 ? (
            <View style={styles.players}>
              <Text variant="headline">{t('bookingSwitch.seven.players')}</Text>
              <Text variant="caption" tone="inkMuted">
                {t('bookingSwitch.seven.marked', { marked: markedCount(choices), needed: info.extras_needed })}
              </Text>
              {info.extra_players.map((player) => {
                const choice = choices[player.share_id];
                return (
                  <View key={player.share_id} style={styles.player}>
                    <Text variant="body">{player.name}</Text>
                    <View style={styles.chips}>
                      <Chip
                        size="sm"
                        label={t('bookingSwitch.seven.bench')}
                        selected={choice === 'bench'}
                        disabled={full && choice === undefined}
                        onPress={() => mark(player.share_id, 'bench')}
                        testID={`switch-bench-${player.share_id}`}
                      />
                      <Chip
                        size="sm"
                        label={t('bookingSwitch.seven.remove')}
                        selected={choice === 'remove'}
                        disabled={full && choice === undefined}
                        onPress={() => mark(player.share_id, 'remove')}
                        testID={`switch-remove-${player.share_id}`}
                      />
                    </View>
                    <Text variant="caption" tone="inkMuted">
                      {sevenPlayerLine(info, player, choice)}
                    </Text>
                  </View>
                );
              })}
            </View>
          ) : null}
          {info.half ? (
            <>
              <Text variant="body">{halfTeamLine(info, choices)}</Text>
              {other ? <Text variant="body">{other}</Text> : null}
              <Text variant="callout" tone="inkMuted">
                {t('bookingSwitch.half.bothTold')}
              </Text>
            </>
          ) : (
            <Text variant="body">{sevenMoneyLine(info, choices, inGame)}</Text>
          )}
          {freed ? (
            <Text variant="callout" tone="inkMuted">
              {freed}
            </Text>
          ) : null}
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.sm },
  scroll: { flexGrow: 0 },
  content: { gap: space.md },
  players: { gap: space.sm },
  player: { gap: space.xs },
  chips: { flexDirection: 'row', gap: space.sm },
});
