// S20B: the NextGame Live Activity. Its layout is compiled to a string that
// runs in the widget extension with SwiftUI views as globals; here it runs
// with stand-ins that record what it draws.
import { Platform } from 'react-native';

import type { NextGameProps } from '@/lib/next-game';

type Node = { type: string; props: Record<string, unknown> };

const VIEWS = ['VStack', 'HStack', 'Text', 'Image', 'Spacer'] as const;
const MODIFIERS = ['font', 'foregroundStyle', 'padding', 'lineLimit', 'monospacedDigit', 'accessibilityLabel'] as const;

/** Runs the compiled layout as the extension would. */
function render(layout: unknown, props: NextGameProps): Record<string, Node | null> {
  expect(typeof layout).toBe('string');
  const jsx = (type: (p: Record<string, unknown>) => Node, p: Record<string, unknown>) => type(p);
  const views = VIEWS.map((name) => (p: Record<string, unknown>) => ({ type: name, props: p }));
  const modifiers = MODIFIERS.map((name) => (...args: unknown[]) => ({ modifier: name, args }));
  const fn = new Function('_jsx', '_jsxs', ...VIEWS, ...MODIFIERS, `return (${layout as string});`)(jsx, jsx, ...views, ...modifiers);
  return fn(props);
}

/** Every string a node draws, in order. */
function texts(node: unknown): string[] {
  if (node === null || node === undefined || node === false) return [];
  if (typeof node === 'string' || typeof node === 'number') return [String(node)];
  if (Array.isArray(node)) return node.flatMap(texts);
  const n = node as Node;
  const own = n.type === 'Image' ? [`[${String(n.props.systemName)}]`] : n.props.date ? [`<${String(n.props.dateStyle)}>`] : [];
  return [...own, ...texts(n.props.children)];
}

const props = (over: Partial<NextGameProps> = {}): NextGameProps => ({
  bookingId: 'b1',
  venue: 'Kato Park',
  pitch: 'Pitch 2',
  format: '5-a-side',
  kickoffAt: '2026-12-02T18:00:00.000Z',
  endsAt: '2026-12-02T19:00:00.000Z',
  time: '20:00',
  paid: 8,
  spots: 10,
  weather: 'Rain',
  status: 'upcoming',
  ...over,
});

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const mockCreate = jest.fn();
const mockStartListener = jest.fn();
jest.mock('expo-widgets', () => ({
  createLiveActivity: (...args: unknown[]) => mockCreate(...args),
  addPushToStartTokenListener: (listener: (e: { activityPushToStartToken: string }) => void) => mockStartListener(listener),
}));

describe('the layout', () => {
  beforeAll(() => {
    jest.useFakeTimers({ now: new Date('2026-12-02T12:00:00Z') });
  });
  afterAll(() => jest.useRealTimers());

  it('is compiled to a string for the widget extension', () => {
    const { NextGameLayout } = jest.requireActual('@/lib/next-game-activity.ios');
    expect(typeof NextGameLayout).toBe('string');
    expect(NextGameLayout).not.toMatch(/\bimport\b|require\(/);
  });

  it('the lock screen: FUTTY and the weather, venue and pitch, format and kick-off with a countdown, paid', () => {
    const { NextGameLayout } = jest.requireActual('@/lib/next-game-activity.ios');
    const slots = render(NextGameLayout, props());
    expect(texts(slots.banner)).toEqual([
      'FUTTY', '[cloud.rain.fill]', 'Kato Park · Pitch 2', '5-a-side · Today 20:00', 'in ', '<relative>', '8/10 paid',
    ]);
    // The countdown counts to kick-off itself.
    const relative = JSON.stringify(slots.banner);
    expect(relative).toContain('"dateStyle":"relative"');
    expect(texts(slots.compactLeading)).toEqual(['[soccerball]']);
    expect(texts(slots.compactTrailing)).toEqual(['<timer>']);
    expect(texts(slots.minimal)).toEqual(['[soccerball]']);
    expect(texts(slots.expandedLeading)).toEqual(['Today 20:00']);
    expect(texts(slots.expandedBottom)).toEqual(['Kato Park · Pitch 2', '8/10 paid', '[cloud.rain.fill]']);
  });

  it('"Tomorrow 20:00" the day before (Cyprus days); no weather or pitch when unknown', () => {
    const { NextGameLayout } = jest.requireActual('@/lib/next-game-activity.ios');
    jest.setSystemTime(new Date('2026-12-01T20:00:00Z'));
    const slots = render(NextGameLayout, props({ weather: null, pitch: null }));
    expect(texts(slots.banner)).toEqual(['FUTTY', 'Kato Park', '5-a-side · Tomorrow 20:00', 'in ', '<relative>', '8/10 paid']);
    jest.setSystemTime(new Date('2026-12-02T12:00:00Z'));
  });

  it('during the game: "Playing now" and "Live"', () => {
    const { NextGameLayout } = jest.requireActual('@/lib/next-game-activity.ios');
    const slots = render(NextGameLayout, props({ status: 'playing', weather: 'SomethingNew' }));
    expect(texts(slots.banner)).toEqual(['FUTTY', '[cloud.fill]', 'Kato Park · Pitch 2', '5-a-side · Today 20:00', 'Playing now', '8/10 paid']);
    expect(texts(slots.compactTrailing)).toEqual(['Live']);
    expect(texts(slots.expandedTrailing)).toEqual(['Playing now']);
  });
});

describe('the factory', () => {
  beforeEach(() => {
    jest.resetModules();
    mockCreate.mockReset();
    mockStartListener.mockReset();
  });

  it('creates "NextGame" once, with the layout, on iPhone', () => {
    expect(Platform.OS).toBe('ios');
    const mod = jest.requireActual('@/lib/next-game-activity.ios');
    mockCreate.mockReturnValue({ start: jest.fn(), getInstances: jest.fn() });
    const first = mod.nextGameActivity();
    expect(mod.nextGameActivity()).toBe(first);
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreate).toHaveBeenCalledWith('NextGame', mod.NextGameLayout);
  });

  it('a build without Live Activities: null, never a crash', () => {
    const mod = jest.requireActual('@/lib/next-game-activity.ios');
    mockCreate.mockImplementation(() => {
      throw new Error('Cannot find native module ExpoWidgets');
    });
    expect(mod.nextGameActivity()).toBeNull();
    mockStartListener.mockImplementation(() => {
      throw new Error('Cannot find native module ExpoWidgets');
    });
    expect(mod.addPushToStartTokenListener(jest.fn())).toBeNull();
  });

  it('hands on the push-to-start token', () => {
    const mod = jest.requireActual('@/lib/next-game-activity.ios');
    const subscription = { remove: jest.fn() };
    mockStartListener.mockReturnValue(subscription);
    const listener = jest.fn();
    expect(mod.addPushToStartTokenListener(listener)).toBe(subscription);
    mockStartListener.mock.calls[0][0]({ activityPushToStartToken: 'abc' });
    expect(listener).toHaveBeenCalledWith('abc');
  });

  it('Android and web: no Live Activity', () => {
    const other = jest.requireActual('@/lib/next-game-activity.tsx');
    expect(other.nextGameActivity()).toBeNull();
    expect(other.addPushToStartTokenListener(jest.fn())).toBeNull();
    other.resetNextGameActivity();
  });
});
