// S19: the full-screen QR on the player card raises the screen's brightness
// so a scanner reads it easily, and puts it back on close.
//
// expo-brightness is loaded lazily: a development build made before it was
// added has no native module, so raising does nothing there instead of
// crashing. Any error leaves the brightness as it was. Only the app's own
// brightness changes (no system setting, no Android WRITE_SETTINGS).

type BrightnessModule = {
  getBrightnessAsync: () => Promise<number>;
  setBrightnessAsync: (value: number) => Promise<void>;
};

const noop = () => {};

/** Raises the brightness; resolves to a function that restores it once. */
export async function raiseBrightness(): Promise<() => void> {
  try {
    const brightness: BrightnessModule = require('expo-brightness');
    const saved = await brightness.getBrightnessAsync();
    await brightness.setBrightnessAsync(1);
    let restored = false;
    return () => {
      if (restored) return;
      restored = true;
      brightness.setBrightnessAsync(saved).catch(noop);
    };
  } catch {
    return noop;
  }
}
