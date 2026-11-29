// A6: a card is exported as a 1080 x 1920 PNG, written to the cache and
// handed to the share sheet as a file path.
import { shareCardFile, shareCardPng, writeCardPng } from '@/lib/match/share-export';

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

const svg = (base64 = 'iVBORw0KGgo=') => ({
  toDataURL: jest.fn((cb: (b: string) => void, _options?: object) => cb(base64)),
});

beforeEach(() => {
  mockWrites.length = 0;
  mockWriteError.current = null;
  mockShare.mockClear();
  mockAvailable.mockReset().mockResolvedValue(true);
});

describe('shareCardPng', () => {
  it('writes the PNG at story size and shares its file path', async () => {
    const card = svg();
    await expect(shareCardPng(card, 'futty-result-m1.png', 'Result card')).resolves.toEqual({ status: 'shared' });
    expect(card.toDataURL.mock.calls[0][1]).toEqual({ width: 1080, height: 1920 });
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
    await expect(shareCardPng(svg(), 'a.png', 'Result card')).resolves.toEqual({
      status: 'error',
      message: "Sharing isn't available on this phone.",
    });
    expect(mockShare).not.toHaveBeenCalled();
  });

  it('fails in plain words when the card cannot be drawn', async () => {
    const card = { toDataURL: jest.fn(() => { throw new Error('native'); }) };
    await expect(shareCardPng(card, 'a.png', 'Result card')).resolves.toEqual({
      status: 'error',
      message: "The card couldn't be shared. Try again.",
    });
  });

  it('fails in plain words when the file cannot be written', async () => {
    mockWriteError.current = new Error('disk');
    await expect(shareCardPng(svg(), 'a.png', 'Result card')).resolves.toMatchObject({ status: 'error' });
    expect(mockShare).not.toHaveBeenCalled();
  });

  it('fails when the share sheet fails', async () => {
    mockShare.mockRejectedValueOnce(new Error('share'));
    await expect(shareCardPng(svg(), 'a.png', 'Result card')).resolves.toMatchObject({ status: 'error' });
  });
});

describe('writeCardPng and shareCardFile (A6b: write in the sheet, share once it has closed)', () => {
  it('writes the story-size PNG and returns its path without sharing', async () => {
    const card = svg();
    await expect(writeCardPng(card, 'futty-hattrick-m1.png')).resolves.toEqual({
      status: 'ready',
      uri: 'file:///cache/futty-hattrick-m1.png',
    });
    expect(card.toDataURL.mock.calls[0][1]).toEqual({ width: 1080, height: 1920 });
    expect(mockShare).not.toHaveBeenCalled();
  });

  it("writing says so when sharing isn't available, before drawing", async () => {
    mockAvailable.mockResolvedValue(false);
    const card = svg();
    await expect(writeCardPng(card, 'a.png')).resolves.toEqual({ status: 'error', message: "Sharing isn't available on this phone." });
    expect(card.toDataURL).not.toHaveBeenCalled();
  });

  it('writing fails in plain words when the card cannot be drawn or saved', async () => {
    await expect(writeCardPng(svg(''), 'a.png')).resolves.toEqual({ status: 'error', message: "The card couldn't be shared. Try again." });
    mockWriteError.current = new Error('disk');
    await expect(writeCardPng(svg(), 'a.png')).resolves.toMatchObject({ status: 'error' });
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
