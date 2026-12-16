// Launch animation "Kick-off" (Panos, 11 December).
import fs from 'node:fs';
import path from 'node:path';

import { act, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import {
  F_STROKE_LENGTH,
  KICKOFF,
  KICKOFF_END,
  KICKOFF_LETTERS,
  kickoffColours,
  KickoffSplash,
} from '@/components/launch/kickoff-splash';
import { openCovers } from '@/lib/screen-covers';
import { TestThemeProvider } from '@/lib/theme';

// SVG elements as plain host elements, so tests read the props the
// component gave them (react-native-svg turns colours into numbers).
jest.mock('react-native-svg', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const host =
    (name: string) =>
    ({ children, ...props }: { children?: unknown }) =>
      createElement(name, props, children as never);
  return {
    __esModule: true,
    default: host('Svg'),
    Circle: host('Circle'),
    Defs: host('Defs'),
    Mask: host('Mask'),
    Path: host('Path'),
    Polygon: host('Polygon'),
  };
});
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated', () => jest.requireActual('react-native-reanimated/mock'));

// The phone's own light or dark mode (not the in-app appearance setting).
let mockScheme: 'light' | 'dark' | null = 'light';
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: () => mockScheme,
}));

// The Premium state kept on the phone: true, false, or null (not known yet).
let mockPremium: boolean | null = null;
jest.mock('@/lib/premium-icon', () => ({ launchIconPremium: () => mockPremium }));

let mockReduceMotion = false;
jest.mock('@/components/ui/foundation', () => ({
  ...jest.requireActual('@/components/ui/foundation'),
  useReduceMotion: () => mockReduceMotion,
}));

beforeEach(() => {
  jest.useFakeTimers();
  mockReduceMotion = false;
  mockScheme = 'light';
  mockPremium = null;
});
afterEach(() => {
  jest.useRealTimers();
});

async function renderSplash(ready: boolean, onDone = jest.fn()) {
  const view = await render(
    <TestThemeProvider settings={{ appearance: 'light' }}>
      <KickoffSplash ready={ready} onDone={onDone} />
    </TestThemeProvider>,
  );
  const rerender = (next: boolean) =>
    view.rerender(
      <TestThemeProvider settings={{ appearance: 'light' }}>
        <KickoffSplash ready={next} onDone={onDone} />
      </TestThemeProvider>,
    );
  return { onDone, rerender };
}

/** The props the component gave an SVG element. */
const svgProps = (testID: string) => screen.getByTestId(testID, { includeHiddenElements: true }).props;

async function wait(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

// Panos, 16 December: the push ask never opens over the launch animation.
it('counts as a screen cover while it is on screen', async () => {
  const view = await render(
    <TestThemeProvider settings={{ appearance: 'light' }}>
      <KickoffSplash ready onDone={jest.fn()} />
    </TestThemeProvider>,
  );
  expect(openCovers()).toBe(1);
  await act(async () => view.unmount());
  expect(openCovers()).toBe(0);
});

describe('the timeline', () => {
  it('is the one Panos set', () => {
    expect(KICKOFF.ball).toEqual({ start: 0, duration: 700, turns: 2.5 });
    expect(KICKOFF.stroke).toEqual({ start: 550, duration: 550 });
    expect(KICKOFF.letters).toEqual({ start: 950, stagger: 60, duration: 240 });
    expect(KICKOFF.fade).toBeGreaterThanOrEqual(250);
    expect(KICKOFF.fade).toBeLessThanOrEqual(300);
    expect(KICKOFF.maxAfterReady).toBe(1500);
  });

  it('ends before the 1.5 s limit, so the fade never cuts the animation short', () => {
    expect(KICKOFF_END).toBeLessThanOrEqual(KICKOFF.maxAfterReady);
  });

  it('spells F U T T Y and ends when the Y has risen', () => {
    expect(KICKOFF_LETTERS.join('')).toBe('FUTTY');
    expect(KICKOFF_END).toBe(950 + 4 * 60 + 240);
  });

  it('starts the F undrawn: the dash offset is the whole stroke', async () => {
    await renderSplash(false);
    const stroke = { props: svgProps('kickoff-f-stroke') };
    expect(stroke.props.strokeDasharray).toEqual([F_STROKE_LENGTH, F_STROKE_LENGTH]);
    expect(stroke.props.animatedProps).toEqual({ strokeDashoffset: F_STROKE_LENGTH });
  });
});

describe('onDone', () => {
  it('waits for ready, keeping the finished logo up', async () => {
    const { onDone } = await renderSplash(false);
    await wait(5000);
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByTestId('kickoff-splash')).toBeTruthy();
  });

  it('plays the whole animation, then the fade, when ready from the start', async () => {
    const { onDone } = await renderSplash(true);
    await wait(KICKOFF_END + KICKOFF.fade - 1);
    expect(onDone).not.toHaveBeenCalled();
    await wait(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('runs after the animation when ready comes part way through', async () => {
    const { onDone, rerender } = await renderSplash(false);
    await wait(600);
    await act(async () => rerender(true));
    await wait(KICKOFF_END - 600 + KICKOFF.fade - 1);
    expect(onDone).not.toHaveBeenCalled();
    await wait(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('fades straight out when ready comes after the animation', async () => {
    const { onDone, rerender } = await renderSplash(false);
    await wait(3000);
    await act(async () => rerender(true));
    await wait(KICKOFF.fade - 1);
    expect(onDone).not.toHaveBeenCalled();
    await wait(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('runs only once', async () => {
    const { onDone, rerender } = await renderSplash(true);
    await wait(KICKOFF_END + KICKOFF.fade);
    await act(async () => rerender(true));
    await wait(5000);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});

describe('Reduce Motion', () => {
  it('shows the finished logo and fades straight to Home once ready', async () => {
    mockReduceMotion = true;
    const { onDone } = await renderSplash(true);
    const stroke = { props: svgProps('kickoff-f-stroke') };
    expect(stroke.props.animatedProps).toEqual({ strokeDashoffset: 0 });
    await wait(KICKOFF.fade - 1);
    expect(onDone).not.toHaveBeenCalled();
    await wait(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('still waits for ready', async () => {
    mockReduceMotion = true;
    const { onDone, rerender } = await renderSplash(false);
    await wait(3000);
    expect(onDone).not.toHaveBeenCalled();
    await act(async () => rerender(true));
    await wait(KICKOFF.fade);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});

describe('screen readers', () => {
  it('hear one label, "Futty"', async () => {
    await renderSplash(false);
    const root = screen.getByLabelText('Futty');
    expect(root.props.accessible).toBe(true);
    expect(screen.queryByText('F')).toBeNull();
    expect(screen.queryByTestId('kickoff-ball')).toBeNull();
  });
});

const WHITE = '#FFFFFF';
const BLACK = '#000000';
const MINT = '#00FF9C';

/** The colours the splash drew: background, F, ball, ball marks, letters. */
function drawn() {
  const hidden = { includeHiddenElements: true };
  const marks = [svgProps('kickoff-pentagon').fill, ...[0, 1, 2, 3].map((i) => svgProps(`kickoff-patch-${i}`).fill)];
  const letters = [0, 1, 2, 3, 4].map(
    (i) => StyleSheet.flatten(screen.getByTestId(`kickoff-letter-${i}`, hidden).props.style).color,
  );
  return {
    background: StyleSheet.flatten(screen.getByTestId('kickoff-splash').props.style).backgroundColor,
    f: svgProps('kickoff-f').fill,
    ball: svgProps('kickoff-ball').fill,
    marks: [...new Set(marks)],
    letters: [...new Set(letters)],
  };
}

describe('colours (Panos, 16 December)', () => {
  it.each([
    ['Basic, light mode', 'light', false, WHITE, BLACK],
    ['Basic, dark mode', 'dark', false, BLACK, WHITE],
    ['Premium, light mode', 'light', true, WHITE, MINT],
    ['Premium, dark mode', 'dark', true, BLACK, MINT],
  ] as const)('%s', async (_name, scheme, premium, background, logo) => {
    mockScheme = scheme;
    mockPremium = premium;
    expect(kickoffColours(scheme, premium)).toEqual({ background, logo, ballMarks: background, letters: logo });
    await renderSplash(false);
    expect(drawn()).toEqual({ background, f: logo, ball: logo, marks: [background], letters: [logo] });
  });

  it.each([
    ['light', WHITE, BLACK],
    ['dark', BLACK, WHITE],
  ] as const)('Premium not known yet (%s mode): plays the Basic colours', async (scheme, background, logo) => {
    mockScheme = scheme;
    mockPremium = null;
    await renderSplash(false);
    expect(drawn()).toEqual({ background, f: logo, ball: logo, marks: [background], letters: [logo] });
  });

  it('a phone with no mode set plays light mode', async () => {
    mockScheme = null;
    await renderSplash(false);
    expect(drawn().background).toBe(WHITE);
  });

  it('the ball marks always show the background', () => {
    for (const scheme of ['light', 'dark'] as const) {
      for (const premium of [true, false]) {
        const colours = kickoffColours(scheme, premium);
        expect(colours.ballMarks).toBe(colours.background);
      }
    }
  });

  it('never switch mid-animation: Premium or the mode arriving later changes nothing', async () => {
    const { rerender } = await renderSplash(false);
    mockPremium = true;
    mockScheme = 'dark';
    await wait(600);
    await act(async () => rerender(false));
    expect(drawn()).toEqual({ background: WHITE, f: BLACK, ball: BLACK, marks: [WHITE], letters: [BLACK] });
  });

  it('ignore the in-app appearance setting: only the phone\'s mode counts', async () => {
    mockScheme = 'light';
    await render(
      <TestThemeProvider settings={{ appearance: 'dark' }}>
        <KickoffSplash ready={false} onDone={jest.fn()} />
      </TestThemeProvider>,
    );
    expect(drawn().background).toBe(WHITE);
  });

  it('are never written out in the file', () => {
    const source = fs.readFileSync(path.join(__dirname, 'kickoff-splash.tsx'), 'utf8');
    expect(source.match(/#[0-9a-f]{3,8}\b/gi)).toBeNull();
    expect(source.match(/\brgba?\(/g)).toBeNull();
  });
});
