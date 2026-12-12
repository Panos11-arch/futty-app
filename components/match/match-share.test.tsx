// A6 "Share" on the match page: confirmed matches with a score only; each
// card is exported as a PNG and its file path handed to the share sheet; a
// failed export says so inline, with "Try again".
// A6b: the viewer's own hat-trick card at 3+ goals (the server's count);
// haptics; @handle. 5 December: the phone's share sheet opens over ours
// (opening it once ours had closed never showed it on Panos's iPhone), and
// ours closes after.
// Share cards (Panos, 11 December): the PNG is captured from a hidden
// full-size copy of the card, never from the preview in the sheet.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { PixelRatio, StyleSheet } from 'react-native';

import { MatchShare } from '@/components/match/match-share';
import { haptic } from '@/lib/haptics';
import { mockMatchLog } from '@/lib/match/log-score-mock';
import { mockMatchPage, mockPagePlayer } from '@/lib/match/mock';

// The phone's own text size (React Native's test setup says 2).
let mockFontScale = 1;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 375, height: 812, scale: 3, fontScale: mockFontScale }),
}));
const mockUser: { current: { id: string } | null } = { current: { id: 'prof-a1' } };
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser.current }) }));
const mockGetMatchLog = jest.fn();
jest.mock('@/lib/match/log-score-api', () => ({ getMatchLog: (...a: unknown[]) => mockGetMatchLog(...a) }));
const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));

jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));

// view-shot captures a view; it gets the view's own props, so the test sees which copy it was.
type Captured = { props: { testID?: string; style?: unknown } };
const mockCapture = jest.fn((_view: Captured, _options: object): Promise<string> => Promise.resolve('iVBORw0KGgo='));
jest.mock('react-native-view-shot', () => ({ captureRef: (view: Captured, options: object) => mockCapture(view, options) }));
jest.mock('react-native-svg', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { Text, View } = jest.requireActual<typeof import('react-native')>('react-native');
  const actual = jest.requireActual<typeof import('react-native-svg')>('react-native-svg');
  const view = (props: object) => React.createElement(View, props);
  return { ...actual, __esModule: true, default: view, Text: (props: object) => React.createElement(Text, props), G: view, Path: view, Rect: view, Circle: view };
});

/** The full-size copy is 1080 x 1920 pixels on this phone. */
const FULL = () => ({ width: 1080 / PixelRatio.get(), height: 1920 / PixelRatio.get() });
const capturedCard = (i = 0) => {
  const view = mockCapture.mock.calls[i][0];
  return { testID: view.props.testID, size: StyleSheet.flatten(view.props.style as object) as { width: number; height: number } };
};

const mockWrites: { uri: string; options: unknown }[] = [];
jest.mock('expo-file-system', () => ({
  Paths: { cache: { uri: 'file:///cache/' } },
  File: class {
    uri: string;
    constructor(dir: { uri: string }, name: string) {
      this.uri = `${dir.uri}${name}`;
    }
    create() {}
    write(_content: string, options: unknown) {
      mockWrites.push({ uri: this.uri, options });
    }
  },
}));
const mockShare = jest.fn((..._args: unknown[]) => Promise.resolve());
jest.mock('expo-sharing', () => ({
  isAvailableAsync: () => Promise.resolve(true),
  shareAsync: (...args: unknown[]) => mockShare(...args),
}));

/** Whether our sheet was still on screen when the phone's share sheet was asked for. */
const sheetUpAtShare: boolean[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  mockWrites.length = 0;
  sheetUpAtShare.length = 0;
  mockUser.current = { id: 'prof-a1' };
  mockShare.mockImplementation(() => {
    sheetUpAtShare.push(screen.queryByText('Share the match') !== null);
    return Promise.resolve();
  });
  mockGetMatchLog.mockResolvedValue({ log: null, error: null });
  mockRpc.mockResolvedValue({ data: { venue: { instagram: null } }, error: null });
});

/** get_match_log with the viewer (a1, prof-a1) on `goals`. */
const logWith = (goals: number) => ({
  log: mockMatchLog({ status: 'confirmed', stats: { a: { players: [{ playerId: 'a1', goals, assists: 0 }], ownGoals: 0 } } }),
  error: null,
});

const decided = () => mockMatchPage({ motm: [{ ...mockPagePlayer('p-booker'), votes: 2 }] });

async function openSheet(page = mockMatchPage()) {
  await render(<MatchShare page={page} />);
  await fireEvent.press(screen.getByTestId('match-share'));
}

describe('MatchShare', () => {
  it.each(['scheduled', 'played', 'disputed', 'no_result', 'void'] as const)(
    'shows nothing for a %s match',
    async (status) => {
      await render(<MatchShare page={mockMatchPage({ status })} />);
      expect(screen.queryByTestId('match-share')).toBeNull();
    },
  );

  it('shows nothing for a forfeit, which has no score', async () => {
    await render(<MatchShare page={mockMatchPage({ forfeit: { side: 'a', reason: 'pulled_out' } })} />);
    expect(screen.queryByTestId('match-share')).toBeNull();
  });

  it('shows Share once the match is confirmed', async () => {
    await render(<MatchShare page={mockMatchPage()} />);
    expect(screen.getByText('Share')).toBeTruthy();
  });

  it('shares the result card as a PNG file path', async () => {
    await openSheet();
    await fireEvent.press(screen.getByTestId('share-result'));
    expect(mockCapture.mock.calls[0][1]).toMatchObject({ format: 'png', result: 'base64' });
    expect(mockWrites).toEqual([{ uri: 'file:///cache/futty-result-m1.png', options: { encoding: 'base64' } }]);
    await waitFor(() => expect(mockShare).toHaveBeenCalledTimes(1));
    const [path, options] = mockShare.mock.calls[0] as [string, { mimeType: string }];
    expect(path).toMatch(/^file:\/\/.*\.png$/);
    expect(options.mimeType).toBe('image/png');
  });

  it('captures the hidden full-size copy of the card, not the preview', async () => {
    await openSheet();
    await fireEvent.press(screen.getByTestId('share-result'));
    expect(mockCapture).toHaveBeenCalledTimes(1);
    expect(capturedCard()).toEqual({ testID: 'result-card', size: expect.objectContaining(FULL()) });
    // The preview in the sheet is the small one.
    const previews = screen.getAllByTestId('result-card', { includeHiddenElements: true }).filter((n) => StyleSheet.flatten(n.props.style).width !== FULL().width);
    expect(previews).toHaveLength(1);
  });

  it('keeps the full-size copies out of sight, away from screen readers and from touches', async () => {
    await openSheet(decided());
    const hidden = screen.getByTestId('share-card-export', { includeHiddenElements: true });
    expect(hidden.props).toMatchObject({
      accessibilityElementsHidden: true,
      importantForAccessibility: 'no-hide-descendants',
      pointerEvents: 'none',
    });
    const place = StyleSheet.flatten(hidden.props.style) as { position: string; left: number };
    expect(place.position).toBe('absolute');
    expect(place.left + FULL().width).toBeLessThanOrEqual(0);
    expect(within(hidden).getByTestId('result-card', { includeHiddenElements: true })).toBeTruthy();
    expect(within(hidden).getByTestId('motm-card', { includeHiddenElements: true })).toBeTruthy();
  });

  it('offers the man-of-the-match card only once it is decided', async () => {
    await openSheet();
    expect(screen.queryByTestId('share-motm')).toBeNull();
  });

  it('shares the man-of-the-match card when decided', async () => {
    await openSheet(decided());
    await fireEvent.press(screen.getByTestId('share-motm'));
    await waitFor(() => expect(mockShare.mock.calls[0][0]).toBe('file:///cache/futty-motm-m1.png'));
    expect(capturedCard()).toEqual({ testID: 'motm-card', size: expect.objectContaining(FULL()) });
  });

  it('a failed export shows an inline error, and Try again shares', async () => {
    mockCapture.mockRejectedValueOnce(new Error('native'));
    await openSheet();
    await fireEvent.press(screen.getByTestId('share-result'));
    expect(screen.getByText("The card couldn't be shared. Try again.")).toBeTruthy();
    expect(mockShare).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText('Try again'));
    await waitFor(() =>
      expect(mockShare).toHaveBeenCalledWith('file:///cache/futty-result-m1.png', expect.objectContaining({ mimeType: 'image/png' })),
    );
    expect(screen.queryByText("The card couldn't be shared. Try again.")).toBeNull();
  });

  it("opens the phone's share sheet while ours is still up, then closes ours", async () => {
    await openSheet();
    await fireEvent.press(screen.getByTestId('share-result'));
    await waitFor(() => expect(mockShare).toHaveBeenCalledTimes(1));
    expect(sheetUpAtShare).toEqual([true]);
    await waitFor(() => expect(screen.queryByText('Share the match')).toBeNull());
  });

  // Android bug hunt 12 Dec (bug 29): the button shrank to the spinner while
  // busy, so the spinner sat off the card's centre. It keeps the column's
  // width, busy or not, so the spinner is centred and nothing moves.
  it('the share button keeps the card column width while busy, with the spinner in it', async () => {
    let finish: () => void = () => {};
    mockShare.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));
    await openSheet();
    const width = () => StyleSheet.flatten(screen.getByTestId('share-result').props.style);
    expect(width()).toMatchObject({ alignSelf: 'stretch' });
    await fireEvent.press(screen.getByTestId('share-result'));
    await waitFor(() => expect(screen.getByTestId('button-spinner')).toBeTruthy());
    expect(width()).toMatchObject({ alignSelf: 'stretch' });
    finish();
  });

  it('a light haptic on share; an error haptic when it fails', async () => {
    await openSheet();
    await fireEvent.press(screen.getByTestId('share-result'));
    expect(haptic.tap).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(mockShare).toHaveBeenCalled());
    expect(haptic.error).not.toHaveBeenCalled();
  });

  it("a failed share says so in our sheet, which stays, and Try again shares the same file", async () => {
    mockShare.mockImplementationOnce(() => Promise.reject(new Error('share')));
    await openSheet();
    await fireEvent.press(screen.getByTestId('share-result'));
    expect(await screen.findByText("The card couldn't be shared. Try again.")).toBeTruthy();
    expect(screen.getByText('Share the match')).toBeTruthy();
    expect(haptic.error).toHaveBeenCalled();
    await fireEvent.press(screen.getByText('Try again'));
    await waitFor(() => expect(mockShare).toHaveBeenCalledTimes(2));
    expect(mockShare.mock.calls[1][0]).toBe('file:///cache/futty-result-m1.png');
    expect(mockCapture).toHaveBeenCalledTimes(1);
  });

  it("puts the venue's @handle on the cards", async () => {
    mockRpc.mockResolvedValue({ data: { venue: { instagram: 'https://instagram.com/nuevocampo' } }, error: null });
    await openSheet();
    expect(mockRpc).toHaveBeenCalledWith('venue_page', { p_venue_id: 'v1' });
    // On the preview and on the full-size copy.
    await waitFor(() => expect(screen.getAllByTestId('card-instagram', { includeHiddenElements: true }).map((n) => n.props.children)).toEqual(['@nuevocampo', '@nuevocampo']));
  });
});

describe('MatchShare: hat-trick', () => {
  const fourNil = () =>
    mockMatchPage({
      sides: [
        { side: 'a', label: 'Bibs', teamId: null, score: 4 },
        { side: 'b', label: 'Non-bibs', teamId: null, score: 0 },
      ],
    });

  it('offers the hat-trick card to the scorer at 3 goals, and shares it', async () => {
    mockGetMatchLog.mockResolvedValue(logWith(3));
    await openSheet(fourNil());
    expect(await screen.findByTestId('share-hattrick')).toBeTruthy();
    expect(screen.getByText('Share hat-trick')).toBeTruthy();
    expect(screen.getAllByTestId('card-goals')[0].props.children).toBe('3 goals');
    expect(mockGetMatchLog).toHaveBeenCalledWith('m1');
    await fireEvent.press(screen.getByTestId('share-hattrick'));
    await waitFor(() => expect(mockShare.mock.calls[0][0]).toBe('file:///cache/futty-hattrick-m1.png'));
    expect(capturedCard()).toEqual({ testID: 'hattrick-card', size: expect.objectContaining(FULL()) });
    expect(sheetUpAtShare).toEqual([true]);
  });

  it('hides it at 2 goals', async () => {
    mockGetMatchLog.mockResolvedValue(logWith(2));
    await openSheet(fourNil());
    await waitFor(() => expect(mockGetMatchLog).toHaveBeenCalled());
    expect(screen.queryByTestId('share-hattrick')).toBeNull();
  });

  it('hides it from another viewer of the same match', async () => {
    mockUser.current = { id: 'prof-a2' };
    mockGetMatchLog.mockResolvedValue(logWith(3));
    await openSheet(fourNil());
    await waitFor(() => expect(mockGetMatchLog).toHaveBeenCalled());
    expect(screen.queryByTestId('share-hattrick')).toBeNull();
  });

  it('hides it when the goals fail to load, and still offers the result card', async () => {
    mockGetMatchLog.mockResolvedValue({ log: null, error: { message: 'boom' } });
    await openSheet(fourNil());
    await waitFor(() => expect(mockGetMatchLog).toHaveBeenCalled());
    expect(screen.queryByTestId('share-hattrick')).toBeNull();
    expect(screen.getByTestId('share-result')).toBeTruthy();
  });

  // Android re-check (12 December): «Κοινοποίησε το αποτέλεσμα» wrapped onto
  // two lines in the 192 pt column. The button says the verb alone; the full
  // phrase is its screen-reader label. From 120% the cards stack and each
  // button spans the sheet, so the word stays on one line at 200%.
  const openAt = async (textScale: number, colorScheme: 'light' | 'dark') => {
    const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
    await render(
      <TestThemeProvider settings={{ textScale }} system={{ colorScheme }}>
        <MatchShare page={mockMatchPage()} />
      </TestThemeProvider>,
    );
    await fireEvent.press(screen.getByTestId('match-share'));
  };
  const card = () =>
    StyleSheet.flatten(
      within(screen.getByTestId('share-card-previews'))
        .getAllByTestId(/^share-card-column-/)[0]
        .props.style,
    );

  it.each(['light', 'dark'] as const)('100%, %s: two columns of 192 pt; the button says Share, read as Share the result', async (scheme) => {
    await openAt(1, scheme);
    const button = screen.getByTestId('share-result');
    expect(within(button).getByText('Share')).toBeTruthy();
    expect(button.props.accessibilityLabel).toBe('Share the result');
    expect(within(button).getByText('Share').props.numberOfLines).toBeUndefined();
    expect(card().width).toBe(128 + 32 * 2);
  });

  it.each([
    ['120%', 1.2, 'light'],
    ['200%', 2, 'dark'],
  ] as const)('%s: the cards stack and the button spans the sheet, on one line', async (_n, textScale, scheme) => {
    await openAt(textScale, scheme);
    expect(card().width).toBe('100%');
    const button = screen.getByTestId('share-result');
    expect(StyleSheet.flatten(button.props.style)).toMatchObject({ alignSelf: 'stretch' });
    expect(within(button).getByText('Share').props.numberOfLines).toBeUndefined();
    expect(button.props.accessibilityLabel).toBe('Share the result');
  });

  it("loads nothing until the sheet opens", async () => {
    await render(<MatchShare page={fourNil()} />);
    expect(mockGetMatchLog).not.toHaveBeenCalled();
    expect(mockRpc).not.toHaveBeenCalled();
  });
});
