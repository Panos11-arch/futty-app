import { act, render } from '@testing-library/react-native';

import { openCovers, subscribeCovers, useScreenCover } from '@/lib/screen-covers';

function Cover({ on }: { on: boolean }) {
  useScreenCover(on);
  return null;
}

describe('screen covers', () => {
  it('counts each sheet or modal while it is on screen', async () => {
    expect(openCovers()).toBe(0);
    const a = await render(<Cover on />);
    const b = await render(<Cover on />);
    expect(openCovers()).toBe(2);
    await a.rerender(<Cover on={false} />);
    expect(openCovers()).toBe(1);
    await act(async () => b.unmount());
    expect(openCovers()).toBe(0);
    await act(async () => a.unmount());
    expect(openCovers()).toBe(0);
  });

  it('never counts a cover that was never on', async () => {
    const a = await render(<Cover on={false} />);
    expect(openCovers()).toBe(0);
    await act(async () => a.unmount());
    expect(openCovers()).toBe(0);
  });

  it('tells listeners when the count changes, until they stop listening', async () => {
    const heard: number[] = [];
    const stop = subscribeCovers(() => heard.push(openCovers()));
    const a = await render(<Cover on />);
    await a.rerender(<Cover on={false} />);
    stop();
    const b = await render(<Cover on />);
    await act(async () => b.unmount());
    expect(heard).toEqual([1, 0]);
  });
});
