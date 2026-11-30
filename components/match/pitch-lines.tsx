// The thin lines of a night pitch (SofaScore's Team of the Round): a box at
// each end, the halfway line and the centre circle, in the pitch-line token.
// Drawn behind the players; it takes no touches. Used by the Team of the
// Week pitch and the dream-team board.
import { View } from 'react-native';

import { hairline, radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';

/** The centre circle's diameter. */
const CENTRE = space.xxl * 2;

export function PitchLines() {
  const styles = useStyles();
  return (
    <View style={styles.fill} pointerEvents="none">
      <View testID="pitch-line-box-top" style={[styles.box, styles.boxTop]} />
      <View testID="pitch-line-halfway" style={styles.halfway} />
      <View testID="pitch-line-centre" style={styles.centre} />
      <View testID="pitch-line-box-bottom" style={[styles.box, styles.boxBottom]} />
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
}));
