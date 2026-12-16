// Launch animation "Kick-off" (Panos, 11 December). Plays once over the app
// on a cold start, after the native launch screen (plain white or black, as
// the phone's light or dark mode): the ball rolls in, the F draws itself around it, F U T T Y rises letter by
// letter, then the logo fades out and Home shows through.
//
// The logo is drawn from assets/images/logo-f.png (464 x 646): the F's
// outline is the PNG's exact shape, revealed by a round-capped stroke along
// its centre line so it draws as one stroke, from the bottom of the stem, up,
// across and into the hook.
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, useColorScheme, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, Mask, Path, Polygon } from 'react-native-svg';

import { Text } from '@/components/ui/text';
import { useReduceMotion } from '@/components/ui/foundation';
import { darkPalette, fontFamilies, space } from '@/constants/futty-theme';
import { launchIconPremium } from '@/lib/premium-icon';
import { useScreenCover } from '@/lib/screen-covers';

/** The timeline, in ms from the moment the splash mounts. */
export const KICKOFF = {
  ball: { start: 0, duration: 700, turns: 2.5 },
  stroke: { start: 550, duration: 550 },
  letters: { start: 950, stagger: 60, duration: 240 },
  /** The logo fades out and Home shows through. */
  fade: 250,
  /** Once ready, the fade starts within this (the fade comes after). */
  maxAfterReady: 1500,
} as const;

export const KICKOFF_LETTERS = ['F', 'U', 'T', 'T', 'Y'] as const;

/** When the last letter has risen: 950 + 4 x 60 + 240 = 1430 ms. */
export const KICKOFF_END =
  KICKOFF.letters.start + (KICKOFF_LETTERS.length - 1) * KICKOFF.letters.stagger + KICKOFF.letters.duration;

export type KickoffColours = { background: string; logo: string; ballMarks: string; letters: string };

/**
 * Follows the phone's light or dark mode (Panos, 16 December), not the in-app
 * appearance setting, so it continues the native launch screen (app.json):
 * white in light mode, black in dark mode. The F, the ball and F U T T Y are
 * black or white for Basic (the opposite of the background) and mint for
 * Premium, in both modes, like the app icons. The logo tokens are the same in
 * every palette.
 */
export function kickoffColours(scheme: 'light' | 'dark', premium: boolean): KickoffColours {
  const { logoBlack, logoWhite, logoMint } = darkPalette;
  const background = scheme === 'dark' ? logoBlack : logoWhite;
  const logo = premium ? logoMint : scheme === 'dark' ? logoWhite : logoBlack;
  /** The pentagon and patches show the background through the ball. */
  return { background, logo, ballMarks: background, letters: logo };
}

// --- The logo, in assets/images/logo-f.png's pixels ------------------------

const LOGO = { width: 464, height: 646 } as const;

/** The F's filled outline, traced from the PNG. */
export const F_OUTLINE = [
  'M0 593 L0 108 A108 108 0 0 1 108 0',
  'L356 0 A108 108 0 0 1 464 108 A108 108 0 0 1 356 216',
  'L340 216 A39 39 0 0 1 301 177 A39 39 0 0 1 340 138',
  'L354 138 A20.5 20.5 0 0 0 354 97',
  'L134 97 A30 30 0 0 0 104 127',
  'L104 593 A52 52 0 0 1 0 593 Z',
].join(' ');

/** The centre line the F draws along: stem up, the corner, across, round the hook. */
export const F_STROKE = 'M52 600 L52 118 A70 70 0 0 1 122 48 L356 48 A64.5 64.5 0 0 1 356 177 L340 177';
export const F_STROKE_LENGTH = 482 + (Math.PI * 70) / 2 + 234 + Math.PI * 64.5 + 16;
/** Wide enough to cover the F's thickest part, with its round caps. */
const F_STROKE_WIDTH = 120;

const BALL = { cx: 187.5, cy: 381.5, r: 68.5 } as const;
const PENTAGON = '166,375 184,361 189,360 207,373 209,380 201,401 175,402 172,399';
const PATCHES = [
  '133,351 147,336 158,328 165,330 167,340 167,347 151,362 136,358',
  '207,343 209,329 217,326 226,332 242,351 240,357 224,362 208,347',
  '129,402 131,399 142,395 154,405 161,412 159,430 152,433 143,426 133,413',
  '214,411 232,395 235,395 245,400 241,413 226,430 220,433 215,429',
] as const;

/** On-screen width of the F, in points. */
const LOGO_WIDTH = 120;
const SCALE = LOGO_WIDTH / LOGO.width;
const LOGO_HEIGHT = LOGO.height * SCALE;
const BALL_SIZE = BALL.r * 2 * SCALE;
const BALL_LEFT = (BALL.cx - BALL.r) * SCALE;
const BALL_TOP = (BALL.cy - BALL.r) * SCALE;

const AnimatedPath = Animated.createAnimatedComponent(Path);

export type KickoffSplashProps = {
  /** True once the app's first screen and the auth state are ready. */
  ready: boolean;
  /** Called once, when the splash has faded out. */
  onDone: () => void;
};

export function KickoffSplash({ ready, onDone }: KickoffSplashProps) {
  // Nothing opens over the launch animation (lib/screen-covers).
  useScreenCover(true);
  const reduceMotion = useReduceMotion();
  const { width: screenWidth } = useWindowDimensions();
  const scheme = useColorScheme();
  // Decided once, at mount: the colours never change while it plays. Premium
  // comes from the icon the app was launched from (lib/premium-icon.ts);
  // while that isn't known yet, the Basic colours.
  const [colours] = useState(() => kickoffColours(scheme === 'dark' ? 'dark' : 'light', launchIconPremium() === true));

  // Where the ball starts: just off the left edge of the screen.
  const ballFrom = -((screenWidth - LOGO_WIDTH) / 2 + BALL_LEFT + BALL_SIZE);

  // With Reduce Motion on from the start, everything starts finished.
  const ballX = useSharedValue(reduceMotion ? 0 : ballFrom);
  const ballTurn = useSharedValue(reduceMotion ? 0 : -360 * KICKOFF.ball.turns);
  const strokeOffset = useSharedValue(reduceMotion ? 0 : F_STROKE_LENGTH);
  const letterStart = reduceMotion ? 1 : 0;
  const letters = [
    useSharedValue(letterStart),
    useSharedValue(letterStart),
    useSharedValue(letterStart),
    useSharedValue(letterStart),
    useSharedValue(letterStart),
  ];
  const opacity = useSharedValue(1);

  const mountedAt = useRef(Date.now());
  const readyAt = useRef<number | null>(null);
  const started = useRef(false);
  const leaving = useRef(false);
  const timers = useRef<{ leave?: ReturnType<typeof setTimeout>; done?: ReturnType<typeof setTimeout> }>({});
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  // Plays once, on mount. Reduce Motion: the finished logo, no movement.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (reduceMotion) return;
    const out = Easing.out(Easing.cubic);
    ballX.value = withTiming(0, { duration: KICKOFF.ball.duration, easing: out });
    ballTurn.value = withTiming(0, { duration: KICKOFF.ball.duration, easing: out });
    strokeOffset.value = withDelay(
      KICKOFF.stroke.start,
      withTiming(0, { duration: KICKOFF.stroke.duration, easing: Easing.inOut(Easing.cubic) }),
    );
    letters.forEach((letter, i) => {
      letter.value = withDelay(
        KICKOFF.letters.start + i * KICKOFF.letters.stagger,
        withTiming(1, { duration: KICKOFF.letters.duration, easing: out }),
      );
    });
    // Shared values are stable; this runs once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reduce Motion turned on (it is read asynchronously): jump to the end.
  useEffect(() => {
    if (!reduceMotion) return;
    ballX.value = 0;
    ballTurn.value = 0;
    strokeOffset.value = 0;
    letters.forEach((letter) => {
      letter.value = 1;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduceMotion]);

  // Leaves when the animation has finished and the app is ready; the
  // finished logo stays until then. Once ready, the fade starts within
  // KICKOFF.maxAfterReady; the animation ends first, so it always plays whole.
  useEffect(() => {
    if (!ready || leaving.current) return;
    if (readyAt.current === null) readyAt.current = Date.now();
    const now = Date.now();
    const untilEnd = reduceMotion ? 0 : Math.max(0, mountedAt.current + KICKOFF_END - now);
    const untilCap = Math.max(0, readyAt.current + KICKOFF.maxAfterReady - now);
    clearTimeout(timers.current.leave);
    timers.current.leave = setTimeout(() => {
      leaving.current = true;
      opacity.value = withTiming(0, { duration: KICKOFF.fade, easing: Easing.out(Easing.cubic) });
      timers.current.done = setTimeout(() => onDoneRef.current(), KICKOFF.fade);
    }, Math.min(untilEnd, untilCap));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, reduceMotion]);

  useEffect(() => {
    const pending = timers.current;
    return () => {
      clearTimeout(pending.leave);
      clearTimeout(pending.done);
    };
  }, []);

  const rootStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));
  const ballStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: ballX.value }, { rotate: `${ballTurn.value}deg` }],
  }));
  const strokeProps = useAnimatedProps(() => ({ strokeDashoffset: strokeOffset.value }));

  return (
    <Animated.View
      testID="kickoff-splash"
      style={[StyleSheet.absoluteFill, styles.root, { backgroundColor: colours.background }, rootStyle]}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Futty">
      <View style={styles.centre} importantForAccessibility="no-hide-descendants">
        <View style={styles.logo}>
          <Svg width={LOGO_WIDTH} height={LOGO_HEIGHT} viewBox={`0 0 ${LOGO.width} ${LOGO.height}`}>
            <Defs>
              <Mask id="kickoff-f-draw" maskUnits="userSpaceOnUse" x="0" y="0" width={LOGO.width} height={LOGO.height}>
                <AnimatedPath
                  testID="kickoff-f-stroke"
                  d={F_STROKE}
                  fill="none"
                  stroke="white"
                  strokeWidth={F_STROKE_WIDTH}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={[F_STROKE_LENGTH, F_STROKE_LENGTH]}
                  animatedProps={strokeProps}
                />
              </Mask>
            </Defs>
            <Path testID="kickoff-f" d={F_OUTLINE} fill={colours.logo} mask="url(#kickoff-f-draw)" />
          </Svg>
          <Animated.View style={[styles.ball, ballStyle]}>
            <Svg
              width={BALL_SIZE}
              height={BALL_SIZE}
              viewBox={`${BALL.cx - BALL.r} ${BALL.cy - BALL.r} ${BALL.r * 2} ${BALL.r * 2}`}>
              <Circle testID="kickoff-ball" cx={BALL.cx} cy={BALL.cy} r={BALL.r} fill={colours.logo} />
              <Polygon testID="kickoff-pentagon" points={PENTAGON} fill={colours.ballMarks} />
              {PATCHES.map((points, i) => (
                <Polygon key={i} testID={`kickoff-patch-${i}`} points={points} fill={colours.ballMarks} />
              ))}
            </Svg>
          </Animated.View>
        </View>
        <View style={styles.word}>
          {KICKOFF_LETTERS.map((letter, i) => (
            <Letter key={i} index={i} letter={letter} colour={colours.letters} progress={letters[i]} />
          ))}
        </View>
      </View>
    </Animated.View>
  );
}

function Letter({
  letter,
  index,
  colour,
  progress,
}: {
  letter: string;
  index: number;
  colour: string;
  progress: SharedValue<number>;
}) {
  const style = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * space.sm }],
  }));
  return (
    <Animated.View style={style}>
      <Text testID={`kickoff-letter-${index}`} variant="title" style={[styles.letter, { color: colour }]}>
        {letter}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: 'center', justifyContent: 'center' },
  centre: { alignItems: 'center', gap: space.xl },
  logo: { width: LOGO_WIDTH, height: LOGO_HEIGHT },
  ball: { position: 'absolute', left: BALL_LEFT, top: BALL_TOP, width: BALL_SIZE, height: BALL_SIZE },
  word: { flexDirection: 'row', gap: space.md },
  letter: { fontFamily: fontFamilies.cairo.extraBold },
});
