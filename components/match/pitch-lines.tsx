// The thin lines of a night pitch (SofaScore's Team of the Round): a box at
// each end, the halfway line and the centre circle, in the pitch-line token.
// Drawn behind the players; it takes no touches. Used by the Team of the
// Week pitch and the dream-team board. The dream team (phone test, 11
// December) passes `markings` worked out from its rows, so no circle sits on
// a line; without them the lines are drawn as before.
import { View } from 'react-native';

import type { PitchMarkings } from '@/components/dream-team/pitch-layout';
import { hairline, radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';

/** The centre circle's diameter. */
const CENTRE = space.xxl * 2;

export function PitchLines({ markings }: { markings?: PitchMarkings } = {}) {
  const styles = useStyles();
  if (!markings) {
    return (
      <View style={styles.fill} pointerEvents="none">
        <View testID="pitch-line-box-top" style={[styles.box, styles.boxTop]} />
        <View testID="pitch-line-halfway" style={styles.halfway} />
        <View testID="pitch-line-centre" style={styles.centre} />
        <View testID="pitch-line-box-bottom" style={[styles.box, styles.boxBottom]} />
      </View>
    );
  }
  const { topBoxDepth, boxWidth, halfwayY, centreCircle, bottomBoxDepth } = markings;
  const box = { left: '50%' as const, width: boxWidth, marginLeft: -boxWidth / 2 };
  return (
    <View style={styles.fill} pointerEvents="none">
      <View testID="pitch-line-box-top" style={[styles.line, box, { top: -hairline, height: topBoxDepth + hairline }]} />
      <View testID="pitch-line-halfway" style={[styles.halfway, { top: halfwayY }]} />
      <View
        testID="pitch-line-centre"
        style={[
          styles.circle,
          { top: halfwayY, width: centreCircle, height: centreCircle, marginLeft: -centreCircle / 2, marginTop: -centreCircle / 2 },
        ]}
      />
      <View testID="pitch-line-box-bottom" style={[styles.line, box, { bottom: -hairline, height: bottomBoxDepth + hairline }]} />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  box: {
    position: 'absolute',
    left: '25%',
    right: '25%',
    height: '14%',
    borderColor: colors.pitchLine,
    borderWidth: hairline,
  },
  boxTop: { top: -hairline },
  boxBottom: { bottom: -hairline },
  line: { position: 'absolute', borderColor: colors.pitchLine, borderWidth: hairline },
  halfway: { position: 'absolute', left: 0, right: 0, top: '50%', height: hairline, backgroundColor: colors.pitchLine },
  centre: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: CENTRE,
    height: CENTRE,
    marginLeft: -CENTRE / 2,
    marginTop: -CENTRE / 2,
    borderRadius: radius.pill,
    borderColor: colors.pitchLine,
    borderWidth: hairline,
  },
  circle: { position: 'absolute', left: '50%', borderRadius: radius.pill, borderColor: colors.pitchLine, borderWidth: hairline },
}));
