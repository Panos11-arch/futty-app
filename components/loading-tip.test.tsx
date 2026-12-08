import { act, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { LOADING_TIPS, LoadingTip, TIP_MS } from '@/components/loading-tip';
import { i18n } from '@/lib/i18n';
import { TestThemeProvider } from '@/lib/theme/theme-provider';

import el from '@/lib/i18n/el.json';
import en from '@/lib/i18n/en.json';

const CANCEL_EN =
  "Plans changed? Cancel early. Within an hour of paying you get everything back. After that there's a small fee until the venue's cutoff, then no refund. Your booking shows the exact times.";

const tipText = () => screen.getByTestId('loading-tip-text').props.children as string;

/** The 5-second timers started so far (other code starts timers of its own). */
let intervals: jest.SpyInstance;
const tipTimers = () =>
  intervals.mock.calls.flatMap((call, i) => (call[1] === TIP_MS ? [intervals.mock.results[i].value] : []));

async function show(appReduceMotion = false) {
  await render(
    <TestThemeProvider settings={{ reduceMotion: appReduceMotion }}>
      <LoadingTip />
    </TestThemeProvider>,
  );
  // Let the phone's Reduce motion answer arrive.
  await act(async () => {});
}

async function wait(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  intervals = jest.spyOn(global, 'setInterval');
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
});
afterEach(async () => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  await i18n.changeLanguage('en');
});

describe('LoadingTip', () => {
  it('shows the Tip label and the cancel tip first, word for word', async () => {
    await show();
    expect(screen.getByText('Tip')).toBeTruthy();
    expect(tipText()).toBe(CANCEL_EN);
    expect(LOADING_TIPS[0]).toBe('loadingTip.tips.cancel');
  });

  it('moves to the next tip every 5 seconds and wraps round', async () => {
    expect(TIP_MS).toBe(5000);
    await show();
    await wait(4999);
    expect(tipText()).toBe(CANCEL_EN);
    await wait(1);
    expect(tipText()).toBe(i18n.t(LOADING_TIPS[1]));
    for (let i = 2; i < LOADING_TIPS.length; i++) {
      await wait(TIP_MS);
      expect(tipText()).toBe(i18n.t(LOADING_TIPS[i]));
    }
    await wait(TIP_MS);
    expect(tipText()).toBe(CANCEL_EN);
  });

  it('stops its timer when it leaves the screen', async () => {
    const cleared = jest.spyOn(global, 'clearInterval');
    await show();
    const [timer] = tipTimers();
    expect(timer).toBeDefined();
    await screen.unmount();
    expect(cleared).toHaveBeenCalledWith(timer);
  });

  it("with the phone's Reduce motion on: one tip, no rotation", async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    const cleared = jest.spyOn(global, 'clearInterval');
    await show();
    await wait(TIP_MS * 5);
    expect(tipText()).toBe(CANCEL_EN);
    // The phone answers after the first frame: a timer started before then is stopped.
    for (const timer of tipTimers()) expect(cleared).toHaveBeenCalledWith(timer);
  });

  it("with Futty's own Reduce motion on: one tip, no rotation", async () => {
    await show(true);
    await wait(TIP_MS * 5);
    expect(tipText()).toBe(CANCEL_EN);
    expect(tipTimers()).toEqual([]);
  });

  it('in Greek', async () => {
    await i18n.changeLanguage('el');
    await show();
    expect(screen.getByText('Συμβουλή')).toBeTruthy();
    expect(tipText()).toBe(el.loadingTip.tips.cancel);
    await wait(TIP_MS);
    expect(tipText()).toBe(el.loadingTip.tips.noCredit);
  });

  it('no tip names an amount or an hour: the app only shows amounts the server returns', () => {
    for (const words of [en.loadingTip.tips, el.loadingTip.tips]) {
      for (const tip of Object.values(words)) expect(tip).not.toMatch(/[0-9€]/);
    }
    expect(Object.keys(en.loadingTip.tips).map((k) => `loadingTip.tips.${k}`)).toEqual([...LOADING_TIPS]);
  });
});
