// Bug hunt 15 December, bugs 5 and 19: a short label under a button broke
// inside a word at large text («Κοινοποίη / ση», «ημερο / λόγιο»).
// Re-check 15 December, New 2: the first fix shrank each word on its own, so
// one label mixed three sizes and the labels in a row differed.
//
// Now a label is one Text at one size that wraps between words only. A copy
// of it, hidden, lays each word on a line of its own at full size: its widest
// line is the widest word. If that word is wider than the label's column the
// whole label shrinks until it fits, so no word has to break. Android can
// still draw it wider than measured (at large phone text sizes it grows small
// text more than large), so the label as drawn is checked too: a line ending
// inside a word shrinks it again. In a LabelRow every label takes the
// smallest of those sizes: one size for the row, the largest at which every
// label fits. Hidden from screen readers: the button carries the label.
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import { Text } from '@/components/ui';
import type { TextProps } from '@/components/ui/text';
import { makeStyles, useTheme } from '@/lib/theme';

/** Wide enough that no word wraps while it is measured. */
const MEASURE_WIDTH = 4000;

/** Share of the column a word may fill: Android draws a word that only just
 *  fits a hair wider than measured and then breaks it (on the emulator
 *  «Κοινοποίη / ση» shrunk to an exact fit, «Direction / s» at full size). */
export const FIT_MARGIN = 0.95;

/** The size, as a share of full size, at which a word this wide fits this
 *  column with FIT_MARGIN to spare: full size when it already does; otherwise
 *  rounded down to whole percents. */
export function fitScale(column: number, widestWord: number): number {
  if (column <= 0 || widestWord <= 0 || widestWord <= column * FIT_MARGIN) return 1;
  return Math.floor(((column * FIT_MARGIN) / widestWord) * 100) / 100;
}

type RowSizes = { scale: number; report: (id: string, scale: number) => void; forget: (id: string) => void };

const RowContext = createContext<RowSizes | null>(null);

/** A row of labels drawn at one size: the one the tightest label needs. */
export function LabelRow({ children, style, testID }: { children: ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  const [needs, setNeeds] = useState<Record<string, number>>({});
  const report = useCallback((id: string, scale: number) => {
    setNeeds((prev) => (prev[id] === scale ? prev : { ...prev, [id]: scale }));
  }, []);
  const forget = useCallback((id: string) => {
    setNeeds((prev) => {
      if (!(id in prev)) return prev;
      const { [id]: _gone, ...rest } = prev;
      return rest;
    });
  }, []);
  const scale = Math.min(1, ...Object.values(needs));
  const value = useMemo(() => ({ scale, report, forget }), [scale, report, forget]);
  return (
    <RowContext.Provider value={value}>
      <View testID={testID} style={style}>
        {children}
      </View>
    </RowContext.Provider>
  );
}

/** Whether these drawn lines split the label only between words. */
export function splitsBetweenWords(words: readonly string[], lines: readonly string[]): boolean {
  const drawn = lines.flatMap((line) => line.trim().split(/\s+/).filter(Boolean));
  return drawn.length === words.length && drawn.every((word, i) => word === words[i]);
}

/** Never shrink a label below this share of its size while correcting it. */
const SMALLEST = 0.3;

export function WholeWords({
  label,
  variant = 'caption',
  testID,
  textStyle,
}: {
  label: string;
  variant?: TextProps['variant'];
  /** The label's box; its drawn Text is `${testID}-text`, the hidden copy `${testID}-measure`. */
  testID?: string;
  textStyle?: TextStyle;
}) {
  const styles = useStyles();
  const { type } = useTheme();
  const row = useContext(RowContext);
  const id = useId();
  const [column, setColumn] = useState(0);
  const [widest, setWidest] = useState(0);
  const full = type[variant];
  const words = label.split(/\s+/).filter(Boolean);

  // A cap found by drawing the label and seeing a word break; it starts over
  // whenever the label, its column, its words or its full size change.
  const inputs = `${label}|${column}|${widest}|${full.fontSize}`;
  const [cap, setCap] = useState({ inputs, scale: 1 });
  const capped = cap.inputs === inputs ? cap.scale : 1;
  const own = Math.min(fitScale(column, widest), capped);

  const report = row?.report;
  const forget = row?.forget;
  useEffect(() => {
    report?.(id, own);
  }, [report, id, own]);
  useEffect(() => () => forget?.(id), [forget, id]);

  const scale = row ? Math.min(row.scale, own) : own;
  const sized = scale < 1 ? { fontSize: full.fontSize * scale, lineHeight: full.lineHeight * scale } : null;
  const base = testID ?? 'whole-words';

  // Android can draw text wider than its measuring copy said (at large phone
  // text sizes it grows small text more than large), so the label as drawn
  // is the final word: a line that ends inside a word shrinks it again.
  const checkDrawn = (lines: readonly string[]) => {
    if (column <= 0 || widest <= 0 || splitsBetweenWords(words, lines)) return;
    const next = Math.floor(scale * FIT_MARGIN * 100) / 100;
    if (next < SMALLEST) return;
    setCap((prev) => ({ inputs, scale: Math.min(prev.inputs === inputs ? prev.scale : 1, next) }));
  };

  return (
    <View
      testID={testID}
      style={styles.box}
      onLayout={(e) => setColumn(e.nativeEvent.layout.width)}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <Text
        testID={`${base}-text`}
        variant={variant}
        style={[styles.label, textStyle, sized]}
        onTextLayout={(e) => checkDrawn(e.nativeEvent.lines.map((line) => line.text))}>
        {label}
      </Text>
      <View style={styles.measureBox} pointerEvents="none">
        <Text
          testID={`${base}-measure`}
          variant={variant}
          style={[textStyle, styles.measure]}
          onTextLayout={(e) => setWidest(Math.max(0, ...e.nativeEvent.lines.map((line) => line.width)))}>
          {words.join('\n')}
        </Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  box: { alignSelf: 'stretch', alignItems: 'center' },
  label: { textAlign: 'center', maxWidth: '100%' },
  // Out of the layout and invisible: only its line widths are read.
  measureBox: { position: 'absolute', left: 0, top: 0, width: MEASURE_WIDTH, opacity: 0 },
  measure: { textAlign: 'left', alignSelf: 'flex-start' },
}));
