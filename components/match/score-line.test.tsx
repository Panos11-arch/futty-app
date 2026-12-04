import { fireEvent, render, screen } from '@testing-library/react-native';

import { breaksMidWord, ScoreLine } from '@/components/match/score-line';
import { flatStyle } from '@/components/ui/test-utils';
import { type } from '@/constants/futty-theme';
import {
  mockDisputed,
  mockDraw,
  mockForfeitNoShow,
  mockForfeitPulledOut,
  mockMatchItems,
  mockNoResult,
  mockPlayed,
  mockSideAWon,
  mockSideBWon,
  mockUpcoming,
  mockVoid,
} from '@/lib/match/mock';
import type { MatchListItem } from '@/lib/match/types';

const tabular = (text: string) => flatStyle(screen.getByText(text)).fontVariant;

describe('ScoreLine', () => {
  it.each([
    ['side a won', mockSideAWon, '3 : 1', 'Home FC 3, Away FC 1', 'Home FC', 'Away FC'],
    ['side b won', mockSideBWon, '0 : 2', 'Home FC 0, Away FC 2', 'Away FC', 'Home FC'],
  ] as const)('%s: tabular score, the winner in bold', async (_, item, score, label, winner, loser) => {
    await render(<ScoreLine item={item} />);
    expect(screen.getByLabelText(label)).toBeTruthy();
    expect(tabular(score)).toEqual(['tabular-nums']);
    expect(flatStyle(screen.getByText(winner)).fontFamily).toBe(type.headline.fontFamily);
    expect(flatStyle(screen.getByText(loser)).fontFamily).toBe(type.body.fontFamily);
  });

  it('a draw: neither side in bold', async () => {
    await render(<ScoreLine item={mockDraw} />);
    expect(screen.getByLabelText('Bibs 2, Non-bibs 2')).toBeTruthy();
    expect(tabular('2 : 2')).toEqual(['tabular-nums']);
    expect(flatStyle(screen.getByText('Bibs')).fontFamily).toBe(type.body.fontFamily);
    expect(flatStyle(screen.getByText('Non-bibs')).fontFamily).toBe(type.body.fontFamily);
  });

  it.each([
    ['a pull-out', mockForfeitPulledOut, 'Away FC pulled out', 'Home FC'],
    ['a no-show', mockForfeitNoShow, "Home FC didn't show", 'Away FC'],
  ] as const)('a forfeit after %s: no score, who forfeited, the other side in bold', async (_, item, caption, winner) => {
    await render(<ScoreLine item={item} />);
    expect(screen.getByText('Forfeit')).toBeTruthy();
    expect(screen.getByText(caption)).toBeTruthy();
    expect(screen.queryByText(/\d : \d/)).toBeNull();
    expect(flatStyle(screen.getByText(winner)).fontFamily).toBe(type.headline.fontFamily);
    expect(screen.getByLabelText(`Home FC v Away FC, forfeit. ${caption}`)).toBeTruthy();
  });

  it.each([
    ['disputed', mockDisputed, 'Disputed · not in stats'],
    ['no_result', mockNoResult, 'No result entered'],
    ['played', mockPlayed, 'Waiting for the result'],
  ] as const)('%s: a dash and why', async (_, item, caption) => {
    await render(<ScoreLine item={item} />);
    expect(screen.getByText('–')).toBeTruthy();
    expect(screen.getByText(caption)).toBeTruthy();
  });

  it('the middle sits in the night score pill; why there is no score is a grey pill', async () => {
    const { paletteFor, radius } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
    await render(<ScoreLine item={mockDisputed} />);
    expect(flatStyle(screen.getByTestId('score-line-pill'))).toMatchObject({ borderRadius: radius.pill, backgroundColor: paletteFor('light').night });
    expect(flatStyle(screen.getByTestId('score-line-caption'))).toMatchObject({ borderRadius: radius.pill, backgroundColor: paletteFor('light').fill });
  });

  it('names are never cut', async () => {
    await render(<ScoreLine item={mockSideAWon} />);
    expect(screen.getByText('Home FC').props.numberOfLines).toBeUndefined();
  });

  it('scheduled: the kickoff time in Cyprus time, tabular', async () => {
    await render(<ScoreLine item={mockUpcoming} />);
    expect(tabular('19:00')).toEqual(['tabular-nums']);
    expect(screen.getByLabelText('Home FC v Away FC, kicks off at 19:00')).toBeTruthy();
  });

  it('void: shown as cancelled, with the time it would have been', async () => {
    await render(<ScoreLine item={mockVoid} />);
    expect(screen.getByText('Cancelled')).toBeTruthy();
    expect(tabular('19:00')).toEqual(['tabular-nums']);
  });

  it.each(mockMatchItems.map((i) => [i.match.status, i] as const))(
    '%s never says "void"',
    async (_, item: MatchListItem) => {
      await render(<ScoreLine item={item} />);
      expect(JSON.stringify(screen.toJSON())).not.toMatch(/void/i);
    },
  );
});

// Panos's phone check (4 December): "E2E Androi / d 2 FC". A name wraps only
// between words. A hidden copy of the row is measured first; when a name
// would break inside a word, the names go on their own lines around the pill.
describe('breaksMidWord', () => {
  const label = 'E2E Android 2 FC';
  it.each([
    ['one line', [{ text: label }], false],
    ['iOS: a line ends in the space it broke at', [{ text: 'E2E ' }, { text: 'Android 2 FC' }], false],
    ['Android: the line text has no trailing space', [{ text: 'E2E' }, { text: 'Android 2 FC' }], false],
    ['Android: the next line starts with the space', [{ text: 'E2E' }, { text: ' Android 2 FC' }], false],
    ['iOS: broken inside "Android"', [{ text: 'E2E Androi' }, { text: 'd 2 FC' }], true],
    ['Android: broken inside "Android", three lines', [{ text: 'E2E' }, { text: 'Androi' }, { text: 'd 2 FC' }], true],
    ['no lines yet', [], false],
  ] as const)('%s', (_, lines, broken) => {
    expect(breaksMidWord(label, [...lines])).toBe(broken);
  });

  it('a break after a hyphen is between words', () => {
    expect(breaksMidWord('Non-bibs', [{ text: 'Non-' }, { text: 'bibs' }])).toBe(false);
  });
});

describe('ScoreLine: names never break inside a word', () => {
  const item: MatchListItem = {
    ...mockSideAWon,
    sides: { a: { ...mockSideAWon.sides.a, label: 'E2E Android 2 FC' }, b: { ...mockSideAWon.sides.b, label: 'Tigers' } },
  };
  const hidden = { includeHiddenElements: true } as const;
  const measure = async (a: { text: string }[], b: { text: string }[]) => {
    await fireEvent(screen.getByTestId('score-line-probe-a', hidden), 'textLayout', { nativeEvent: { lines: a } });
    await fireEvent(screen.getByTestId('score-line-probe-b', hidden), 'textLayout', { nativeEvent: { lines: b } });
  };
  const childIds = (id: string) =>
    (screen.getByTestId(id).children as { props: { testID?: string } }[]).map((c) => c.props.testID);

  it('the hidden copy is invisible and silent; nothing shows until it is measured', async () => {
    await render(<ScoreLine item={item} />);
    const probe = screen.getByTestId('score-line-probe', hidden);
    expect(flatStyle(probe)).toMatchObject({ opacity: 0, position: 'absolute' });
    expect(probe.props.accessibilityElementsHidden).toBe(true);
    expect(probe.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(flatStyle(screen.getByTestId('score-line-row')).opacity).toBe(0);
  });

  it('names that wrap between words: the row, shown once measured', async () => {
    await render(<ScoreLine item={item} />);
    await measure([{ text: 'E2E ' }, { text: 'Android 2 FC' }], [{ text: 'Tigers' }]);
    expect(screen.queryByTestId('score-line-stacked')).toBeNull();
    expect(flatStyle(screen.getByTestId('score-line-row')).opacity).toBeUndefined();
  });

  it.each([
    ['iOS lines', [{ text: 'E2E Androi' }, { text: 'd 2 FC' }]],
    ['Android lines', [{ text: 'E2E' }, { text: 'Androi' }, { text: 'd 2 FC' }]],
  ])('a name that would break inside a word (%s): stacked, A, the pill, B', async (_, lines) => {
    await render(<ScoreLine item={item} />);
    await measure(lines, [{ text: 'Tigers' }]);
    expect(screen.queryByTestId('score-line-row')).toBeNull();
    expect(childIds('score-line-stacked')).toEqual(['score-line-name-a', 'score-line-pill', 'score-line-name-b']);
    for (const name of ['E2E Android 2 FC', 'Tigers']) {
      const node = screen.getByText(name);
      expect(node.props.numberOfLines).toBeUndefined();
      expect(flatStyle(node).textAlign).toBe('center');
    }
    expect(screen.getByLabelText('E2E Android 2 FC 3, Tigers 1')).toBeTruthy();
  });

  it('either side can trigger it', async () => {
    await render(<ScoreLine item={item} />);
    await measure([{ text: 'E2E Android 2 FC' }], [{ text: 'Tige' }, { text: 'rs' }]);
    expect(screen.getByTestId('score-line-stacked')).toBeTruthy();
  });
});
