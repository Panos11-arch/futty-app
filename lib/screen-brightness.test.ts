// S19: the full-screen QR raises the screen's brightness so a scanner reads
// it, and puts it back on close. expo-brightness is loaded lazily: on a
// development build made before it was added, raising does nothing.

type BrightnessMock = {
  getBrightnessAsync: jest.Mock;
  setBrightnessAsync: jest.Mock;
};

/** Loads lib/screen-brightness with expo-brightness replaced by `factory`. */
function load(factory: () => unknown): {
  raiseBrightness: () => Promise<() => void>;
} {
  // The lib requires expo-brightness lazily, at call time, so the mock must
  // live in the main module registry: reset it for each test.
  jest.resetModules();
  jest.doMock('expo-brightness', factory);
  return require('@/lib/screen-brightness');
}

function fakeBrightness(saved = 0.4): BrightnessMock {
  return {
    getBrightnessAsync: jest.fn().mockResolvedValue(saved),
    setBrightnessAsync: jest.fn().mockResolvedValue(undefined),
  };
}

/** Lets pending promise callbacks run. */
const flush = () => new Promise((resolve) => setImmediate(resolve));

afterEach(() => {
  jest.dontMock('expo-brightness');
});

describe('raiseBrightness', () => {
  it('raises the brightness to 1 and restores the saved value', async () => {
    const brightness = fakeBrightness(0.4);
    const { raiseBrightness } = load(() => brightness);

    const restore = await raiseBrightness();
    expect(brightness.getBrightnessAsync).toHaveBeenCalledTimes(1);
    expect(brightness.setBrightnessAsync).toHaveBeenCalledTimes(1);
    expect(brightness.setBrightnessAsync).toHaveBeenLastCalledWith(1);

    restore();
    await flush();
    expect(brightness.setBrightnessAsync).toHaveBeenCalledTimes(2);
    expect(brightness.setBrightnessAsync).toHaveBeenLastCalledWith(0.4);
  });

  it('restores once only, however often restore is called', async () => {
    const brightness = fakeBrightness(0.7);
    const { raiseBrightness } = load(() => brightness);

    const restore = await raiseBrightness();
    restore();
    restore();
    restore();
    await flush();
    expect(brightness.setBrightnessAsync.mock.calls).toEqual([[1], [0.7]]);
  });

  it('does nothing and does not throw when the native module is missing', async () => {
    const { raiseBrightness } = load(() => {
      throw new Error("Cannot find native module 'ExpoBrightness'");
    });

    const restore = await raiseBrightness();
    expect(typeof restore).toBe('function');
    expect(() => {
      restore();
      restore();
    }).not.toThrow();
  });

  it('does nothing when reading the brightness fails', async () => {
    const brightness = fakeBrightness();
    brightness.getBrightnessAsync.mockRejectedValue(new Error('no brightness'));
    const { raiseBrightness } = load(() => brightness);

    const restore = await raiseBrightness();
    restore();
    await flush();
    expect(brightness.setBrightnessAsync).not.toHaveBeenCalled();
  });

  it('does nothing when raising the brightness fails', async () => {
    const brightness = fakeBrightness();
    brightness.setBrightnessAsync.mockRejectedValue(new Error('denied'));
    const { raiseBrightness } = load(() => brightness);

    const restore = await raiseBrightness();
    expect(() => restore()).not.toThrow();
    await flush();
    expect(brightness.setBrightnessAsync).toHaveBeenCalledTimes(1);
  });

  it('swallows a failed restore without throwing', async () => {
    const brightness = fakeBrightness(0.3);
    brightness.setBrightnessAsync
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('gone'));
    const { raiseBrightness } = load(() => brightness);
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);

    try {
      const restore = await raiseBrightness();
      expect(() => restore()).not.toThrow();
      await flush();
      await flush();
      expect(brightness.setBrightnessAsync).toHaveBeenLastCalledWith(0.3);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});
