// The Rankings tab's two "how" sheets (images 14 and 15). Each line is a rule
// from match-record.md: "How it's picked" from decision 1k (Team of the
// Week), "How it works" from decision 1m (Power ranking). Labels only, no
// paragraphs (UX rules); the full rules live in Help.
import { View } from 'react-native';

import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';
import { t, useTranslation } from '@/lib/i18n';

/** N4b-5c: a list whose lines are read when shown, in the language shown then. */
function lines(keys: string[]): readonly string[] {
  const list: string[] = [];
  keys.forEach((key, i) => Object.defineProperty(list, i, { get: () => t(key), enumerable: true }));
  return list;
}

/** Decision 1k: items 2 (Premium), 4.1 (best average rating), 4 (no positions), 1 (Friendly games never count). */
export const HOW_ITS_PICKED = lines([
  'stats.rankings.sheets.picked.premium',
  'stats.rankings.sheets.picked.rating',
  'stats.rankings.sheets.picked.places',
  'stats.rankings.sheets.picked.friendly',
]);

/** Decision 1m: items 1 (start at 1000), 2 (We and K), 8 (listed after 3), 4 (a Friendly game counts for nothing). */
export const HOW_IT_WORKS = lines([
  'stats.rankings.sheets.works.start',
  'stats.rankings.sheets.works.stronger',
  'stats.rankings.sheets.works.leagues',
  'stats.rankings.sheets.works.appears',
  'stats.rankings.sheets.works.friendly',
]);

function Points({ lines: shown, testID }: { lines: readonly string[]; testID: string }) {
  const styles = useStyles();
  useTranslation();
  return (
    <View testID={testID} style={styles.list}>
      {shown.map((line, i) => (
        <View key={line} style={styles.point}>
          <Text variant="headline" tabular style={styles.number}>
            {`${i + 1}`}
          </Text>
          <Text variant="body" style={styles.line}>
            {line}
          </Text>
        </View>
      ))}
    </View>
  );
}

type SheetProps = { visible: boolean; onClose: () => void };

export function HowItsPickedSheet({ visible, onClose }: SheetProps) {
  const { t } = useTranslation();
  return (
    <Sheet visible={visible} onClose={onClose} title={t('stats.rankings.header.howPicked')}>
      <Points lines={HOW_ITS_PICKED} testID="how-its-picked-sheet" />
    </Sheet>
  );
}

export function HowItWorksSheet({ visible, onClose }: SheetProps) {
  const { t } = useTranslation();
  return (
    <Sheet visible={visible} onClose={onClose} title={t('stats.rankings.header.howWorks')}>
      <Points lines={HOW_IT_WORKS} testID="how-it-works-sheet" />
    </Sheet>
  );
}

const useStyles = makeStyles(() => ({
  list: { gap: space.md, paddingBottom: space.md },
  point: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  number: { minWidth: space.lg },
  line: { flex: 1 },
}));
