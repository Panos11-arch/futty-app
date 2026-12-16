// Launch animation "Kick-off" (Panos, 11 December).
import fs from 'node:fs';
import path from 'node:path';

import { act, render, screen } from '@testing-library/react-native';

import {
  F_STROKE_LENGTH,
  KICKOFF,
  KICKOFF_COLOURS,
  KICKOFF_END,
  KICKOFF_LETTERS,
  KickoffSplash,
} from '@/components/launch/kickoff-splash';
import { darkPalette } from '@/constants/futty-theme';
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

let mockReduceMotion = false;
jest.mock('@/components/ui/foundation', () => ({
  ...jest.requireActual('@/components/ui/foundation'),
  useReduceMotion: () => mockReduceMotion,
}));

beforeEach(() => {
  jest.useFakeTimers();
  mockReduceMotion = false;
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

describe('colours', () => {
  it('are Futty Night tokens, in light mode too', async () => {
    expect(KICKOFF_COLOURS).toEqual({
      background: darkPalette.canvas,
      logo: darkPalette.logoMint,
      ballMarks: darkPalette.canvas,
      letters: darkPalette.ink,
    });
    await renderSplash(false);
    const hidden = { includeHiddenElements: true };
    expect(svgProps('kickoff-f').fill).toBe(darkPalette.logoMint);
    expect(svgProps('kickoff-ball').fill).toBe(darkPalette.logoMint);
    expect(svgProps('kickoff-pentagon').fill).toBe(darkPalette.canvas);
    for (const i of [0, 1, 2, 3]) {
      expect(svgProps(`kickoff-patch-${i}`).fill).toBe(darkPalette.canvas);
    }
    for (const i of [0, 1, 2, 3, 4]) {
      expect(screen.getByTestId(`kickoff-letter-${i}`, hidden)).toHaveStyle({ color: darkPalette.ink });
    }
  });

  it('are never written out in the file', () => {
    const source = fs.readFileSync(path.join(__dirname, 'kickoff-splash.tsx'), 'utf8');
    expect(source.match(/#[0-9a-f]{3,8}\b/gi)).toBeNull();
    expect(source.match(/\brgba?\(/g)).toBeNull();
  });
});
