// A6: a card is exported as a 1080 x 1920 PNG, written to the cache and
// handed to the share sheet as a file path.
// Share cards (Panos, 11 December): the PNG is captured with
// react-native-view-shot from the card's hidden full-size copy (the old
// <Svg>.toDataURL drew the 128-point preview into the top-left of the story
// on iPhone). view-shot sizes are points on iOS and pixels on Android.
import { PixelRatio, Platform, type View } from 'react-native';

import { captureSize, shareCardFile, shareCardPng, storyPoints, writeCardPng } from '@/lib/match/share-export';

const mockCapture = jest.fn((_view: unknown, _options: object): Promise<string> => Promise.resolve('iVBORw0KGgo='));
jest.mock('react-native-view-shot', () => ({ captureRef: (view: unknown, options: object) => mockCapture(view, options) }));

const mockWrites: { uri: string; content: string; options: unknown }[] = [];
const mockWriteError: { current: Error | null } = { current: null };
jest.mock('expo-file-system', () => ({
  Paths: { cache: { uri: 'file:///cache/' } },
  File: class {
    uri: string;
    constructor(dir: { uri: string }, name: string) {
      this.uri = `${dir.uri}${name}`;
    }
    create() {}
    write(content: string, options: unknown) {
      if (mockWriteError.current) throw mockWriteError.current;
      mockWrites.push({ uri: this.uri, content, options });
    }
  },
}));
const mockShare = jest.fn((..._args: unknown[]) => Promise.resolve());
const mockAvailable = jest.fn(() => Promise.resolve(true));
jest.mock('expo-sharing', () => ({
  isAvailableAsync: () => mockAvailable(),
  shareAsync: (...args: unknown[]) => mockShare(...args),
}));

/** The hidden full-size copy's view. */
const card = { testID: 'full-size-copy' } as unknown as View;
const os = Platform.OS;

beforeEach(() => {
  mockWrites.length = 0;
  mockWriteError.current = null;
  mockShare.mockClear();
  mockCapture.mockReset().mockResolvedValue('iVBORw0KGgo=');
  mockAvailable.mockReset().mockResolvedValue(true);
  jest.spyOn(PixelRatio, 'get').mockReturnValue(3);
});

afterEach(() => {
  Platform.OS = os;
  jest.restoreAllMocks();
});

describe('the story size', () => {
  it('is 1080 x 1920 pixels: 360 x 640 points on a 3x iPhone, 540 x 960 on a 2x one', () => {
    expect(storyPoints()).toEqual({ width: 360, height: 640 });
    jest.spyOn(PixelRatio, 'get').mockReturnValue(2);
    expect(storyPoints()).toEqual({ width: 540, height: 960 });
  });

  it('is asked of view-shot in points on iOS and in pixels on Android', () => {
    Platform.OS = 'ios';
    expect(captureSize()).toEqual({ width: 360, height: 640 });
    Platform.OS = 'android';
    expect(captureSize()).toEqual({ width: 1080, height: 1920 });
  });
});

describe('shareCardPng', () => {
  it('captures the full-size copy as a story-size PNG, writes it and shares its file path', async () => {
    Platform.OS = 'ios';
    await expect(shareCardPng(card, 'futty-result-m1.png', 'Result card')).resolves.toEqual({ status: 'shared' });
    expect(mockCapture).toHaveBeenCalledTimes(1);
    expect(mockCapture.mock.calls[0][0]).toBe(card);
    expect(mockCapture.mock.calls[0][1]).toEqual({ format: 'png', quality: 1, result: 'base64', width: 360, height: 640 });
    expect(mockWrites).toEqual([
      { uri: 'file:///cache/futty-result-m1.png', content: 'iVBORw0KGgo=', options: { encoding: 'base64' } },
    ]);
    expect(mockShare).toHaveBeenCalledWith('file:///cache/futty-result-m1.png', {
      mimeType: 'image/png',
      UTI: 'public.png',
      dialogTitle: 'Result card',
    });
  });

  it("says so when sharing isn't available", async () => {
    mockAvailable.mockResolvedValue(false);
    await expect(shareCardPng(card, 'a.png', 'Result card')).resolves.toEqual({
      status: 'error',
      message: "Sharing isn't available on this phone.",
    });
    expect(mockShare).not.toHaveBeenCalled();
  });

  it('fails in plain words when the card cannot be captured', async () => {
    mockCapture.mockRejectedValueOnce(new Error('native'));
    await expect(shareCardPng(card, 'a.png', 'Result card')).resolves.toEqual({
      status: 'error',
      message: "The card couldn't be shared. Try again.",
    });
  });

  it('fails in plain words when the file cannot be written', async () => {
    mockWriteError.current = new Error('disk');
    await expect(shareCardPng(card, 'a.png', 'Result card')).resolves.toMatchObject({ status: 'error' });
    expect(mockShare).not.toHaveBeenCalled();
  });

  it('fails when the share sheet fails', async () => {
    mockShare.mockRejectedValueOnce(new Error('share'));
    await expect(shareCardPng(card, 'a.png', 'Result card')).resolves.toMatchObject({ status: 'error' });
  });
});

describe('writeCardPng and shareCardFile (A6b: write in the sheet, share over it)', () => {
  it('writes the story-size PNG and returns its path without sharing', async () => {
    Platform.OS = 'android';
    await expect(writeCardPng(card, 'futty-hattrick-m1.png')).resolves.toEqual({
      status: 'ready',
      uri: 'file:///cache/futty-hattrick-m1.png',
    });
    expect(mockCapture.mock.calls[0][1]).toMatchObject({ width: 1080, height: 1920 });
    expect(mockShare).not.toHaveBeenCalled();
  });

  it("writing says so when sharing isn't available, before capturing", async () => {
    mockAvailable.mockResolvedValue(false);
    await expect(writeCardPng(card, 'a.png')).resolves.toEqual({ status: 'error', message: "Sharing isn't available on this phone." });
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it('writing fails in plain words with no copy to capture, an empty capture, or a failed save', async () => {
    await expect(writeCardPng(null, 'a.png')).resolves.toEqual({ status: 'error', message: "The card couldn't be shared. Try again." });
    expect(mockCapture).not.toHaveBeenCalled();
    mockCapture.mockResolvedValueOnce('');
    await expect(writeCardPng(card, 'a.png')).resolves.toEqual({ status: 'error', message: "The card couldn't be shared. Try again." });
    mockWriteError.current = new Error('disk');
    await expect(writeCardPng(card, 'a.png')).resolves.toMatchObject({ status: 'error' });
  });

  it('shares a written file as a PNG', async () => {
    await expect(shareCardFile('file:///cache/a.png', 'Hat-trick card')).resolves.toEqual({ status: 'shared' });
    expect(mockShare).toHaveBeenCalledWith('file:///cache/a.png', { mimeType: 'image/png', UTI: 'public.png', dialogTitle: 'Hat-trick card' });
  });

  it('sharing fails in plain words', async () => {
    mockShare.mockRejectedValueOnce(new Error('share'));
    await expect(shareCardFile('file:///cache/a.png', 'x')).resolves.toEqual({ status: 'error', message: "The card couldn't be shared. Try again." });
  });
});
