// G2: Career path's clubs so far, in career order: a row per club with its
// years (data from the server), only as many as the game has shown. Futty
// Games v2 (decided by Panos, 30 November 2026): a ClubBadge beside each
// club, and the club's short name. Futty Redesign 2 (13): a line joins the
// circles, the years are a pill. At large text the years go under the name,
// which wraps on whole words and is never cut.
import { View } from 'react-native';

import { Card } from '@/components/ui/card';
import { ClubBadge } from '@/components/ui/club-badge';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { controlSize, space, typeSpec } from '@/constants/futty-theme';
import { keepLastWords } from '@/lib/community-feed';
import { badgeColours, type Clue, clueText } from '@/lib/games';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';
import { useTextScale } from '@/lib/use-text-scale';

import { clubBadgeCode } from './club-badge-code';

const BADGE = controlSize.circle.md;
/** Beside the club's name: the screen's and the card's padding, the badge and its gap. */
const BESIDE = 4 * space.lg + BADGE + space.md;
/** A wide letter, as a share of the font size. */
const LETTER = 0.62;

const longest = (text: string, at: RegExp) => Math.max(...text.split(at).map((part) => part.length));

/**
 * The name at large text: full size, its last words kept together when that
 * fits a line. A single word too long for its line shrinks the name by
 * `shrink`, so the word is never split (Anghelo, 3 December).
 */
function largeName(club: string, scale: number, width: number) {
  const letters = (width - BESIDE) / (LETTER * typeSpec.headline.size * scale);
  const kept = keepLastWords(club);
  return {
    text: longest(kept, / /) <= letters ? kept : club,
    shrink: Math.min(1, letters / longest(club, /\s+/)),
  };
}

export function CareerList({ clues }: { clues: Clue[] }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { type } = useTheme();
  const { scale, large, width } = useTextScale();
  return (
    <Card testID="career-clubs">
      <View style={styles.rows}>
        {clues.map((clue, i) => {
          const { label: club, value: years } = clueText(clue);
          const badge = clue.kind === 'club' ? clue.value : null;
          const pill = years ? <StatusPill label={years} testID={`career-years-${i + 1}`} /> : null;
          const name = largeName(club, scale, width);
          const { fontSize, lineHeight } = type.headline;
          return (
            <View
              key={`${i}-${club}`}
              style={styles.row}
              accessible
              accessibilityLabel={years ? t('games.career.clubYears', { n: i + 1, club, years }) : t('games.career.club', { n: i + 1, club })}
              testID={`career-club-${i + 1}`}
            >
              {/* To the club above: never below the last, so nothing hints at more. */}
              {i > 0 ? <View style={styles.line} testID={`career-line-${i + 1}`} /> : null}
              <ClubBadge
                clubId={badge?.clubId ?? club}
                code={clubBadgeCode(club, badge?.name)}
                name={club}
                colours={badgeColours(badge?.colours)}
                size={BADGE}
                testID={`career-badge-${i + 1}`}
              />
              {large ? (
                <View style={styles.stacked} testID={`career-text-${i + 1}`}>
                  <Text
                    variant="headline"
                    style={name.shrink < 1 && { fontSize: fontSize * name.shrink, lineHeight: lineHeight * name.shrink }}
                  >
                    {name.text}
                  </Text>
                  {pill}
                </View>
              ) : (
                <>
                  <Text variant="headline" style={styles.club} numberOfLines={scale > 1 ? undefined : 2}>
                    {keepLastWords(club)}
                  </Text>
                  {pill ? <View>{pill}</View> : null}
                </>
              )}
            </View>
          );
        })}
      </View>
    </Card>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  rows: { gap: space.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: BADGE },
  line: { position: 'absolute', left: BADGE / 2 - 1, width: 2, top: -space.lg, height: space.lg, backgroundColor: colors.border },
  club: { flex: 1 },
  stacked: { flex: 1, gap: space.xs },
}));
