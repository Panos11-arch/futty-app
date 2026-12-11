import { fireEvent, render, screen } from '@testing-library/react-native';

import { SegmentedControl, segmentLayout } from '@/components/ui/segmented-control';
import { flatStyle, segmentProblems, textOf, touchHeight, withTheme } from '@/components/ui/test-utils';
import { colors, darkPalette, lightPalette, radius } from '@/constants/futty-theme';
import { i18n } from '@/lib/i18n';

const options = [
  { value: 'everyone', label: 'Pay for everyone' },
  { value: 'each', label: 'Each pays' },
];

describe('SegmentedControl', () => {
  it('marks the selected option and reports a change', async () => {
    const onChange = jest.fn();
    await render(
      <SegmentedControl accessibilityLabel="Who pays" options={options} value="everyone" onChange={onChange} />,
    );
    const selected = screen.getByRole('tab', { name: 'Pay for everyone' });
    const other = screen.getByRole('tab', { name: 'Each pays' });
    expect(selected.props.accessibilityState).toMatchObject({ selected: true });
    expect(other.props.accessibilityState).toMatchObject({ selected: false });
    expect(flatStyle(selected).backgroundColor).toBe(colors.selectedFill);
    expect(flatStyle(screen.getByText('Pay for everyone')).color).toBe(colors.onSelected);
    expect(flatStyle(screen.getByText('Each pays')).color).toBe(colors.muted);
    expect(flatStyle(other).backgroundColor).toBeUndefined();
    expect(touchHeight(other)).toBeGreaterThanOrEqual(44);

    await fireEvent.press(other);
    expect(onChange).toHaveBeenCalledWith('each');
  });

  it('on a night header: the selected option is a green pill with dark text', async () => {
    await render(
      withTheme(
        <SegmentedControl onDark accessibilityLabel="Rankings" options={options} value="everyone" onChange={() => {}} />,
        { appearance: 'dark' },
      ),
    );
    const { darkPalette } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
    expect(flatStyle(screen.getByRole('tab', { name: 'Pay for everyone' })).backgroundColor).toBe(darkPalette.green);
    expect(flatStyle(screen.getByText('Pay for everyone')).color).toBe(darkPalette.greenInk);
  });

  it('does not report pressing the option already selected', async () => {
    const onChange = jest.fn();
    await render(<SegmentedControl accessibilityLabel="Who pays" options={options} value="each" onChange={onChange} />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Each pays' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('puts an option’s optional testID on its tab, for end-to-end tests', async () => {
    const onChange = jest.fn();
    await render(
      <SegmentedControl
        accessibilityLabel="Who pays"
        options={[{ ...options[0], testID: 'checkout-who-pay-all' }, options[1]]}
        value="each"
        onChange={onChange}
      />,
    );
    await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
    expect(onChange).toHaveBeenCalledWith('everyone');
  });
});

// R0 (Futty Redesign 2, 05 Community): a pill track whose selected segment
// is a filled pill.
describe('SegmentedControl pills', () => {
  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s: a surface pill track with a border; the selected segment is a filled pill', async (appearance, p) => {
    await render(
      withTheme(<SegmentedControl accessibilityLabel="Feed" options={options} value="each" onChange={() => {}} />, { appearance }),
    );
    expect(flatStyle(screen.getByLabelText('Feed'))).toMatchObject({
      backgroundColor: p.surface,
      borderColor: p.border,
      borderRadius: radius.pill,
    });
    const selected = screen.getByRole('tab', { name: 'Each pays' });
    expect(flatStyle(selected)).toMatchObject({ backgroundColor: p.selectedFill, borderRadius: radius.pill });
    expect(flatStyle(screen.getByText('Each pays')).color).toBe(p.onSelected);
  });

  it('light mode: the selected segment is night with white text', () => {
    expect(lightPalette.selectedFill).toBe(lightPalette.night);
    expect(lightPalette.onSelected).toBe(lightPalette.onNight);
  });

  it('on a night header the track is a pill too', async () => {
    await render(<SegmentedControl onDark accessibilityLabel="Rankings" options={options} value="each" onChange={() => {}} />);
    expect(flatStyle(screen.getByLabelText('Rankings'))).toMatchObject({ backgroundColor: lightPalette.night, borderRadius: radius.pill });
  });
});

// UI-WRAP (phone test, 11 December): on the venue page, Greek
// "Εγκαταστάσεις" broke as "Εγκαταστάσει / ς" in an equal third of the track.
// No word is ever split, in any language: equal segments while every word
// fits, else each as wide as its longest word, else one segment a row.
const VENUE_TABS = ['home', 'book', 'facilities'] as const;

async function venueTabs(settings: { appearance: 'light' | 'dark'; textScale: number }) {
  await render(
    withTheme(
      <SegmentedControl
        accessibilityLabel="Venue"
        options={VENUE_TABS.map((value) => ({ value, label: i18n.t(`venuePage.tabs.${value}`) }))}
        value="home"
        onChange={() => {}}
      />,
      settings,
    ),
  );
  return segmentProblems('Venue');
}

describe('SegmentedControl: no word split mid-word (UI-WRAP)', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it.each([
    ['light', 1],
    ['dark', 1],
    ['light', 2],
    ['dark', 2],
  ] as const)('Greek venue tabs, %s, %sx text: every word fits its segment, nothing cut', async (appearance, textScale) => {
    await i18n.changeLanguage('el');
    expect(await venueTabs({ appearance, textScale })).toEqual([]);
    expect(screen.getAllByRole('tab').map((tab) => tab.props.accessibilityLabel)).toEqual(['Αρχική', 'Κράτηση', 'Εγκαταστάσεις']);
  });

  it('Greek at 100%: side by side, each segment as wide as its longest word needs', async () => {
    await i18n.changeLanguage('el');
    await venueTabs({ appearance: 'light', textScale: 1 });
    expect(flatStyle(screen.getByLabelText('Venue')).flexDirection).toBe('row');
    const [home, , facilities] = screen.getAllByRole('tab').map((tab) => Number(flatStyle(tab).width));
    expect(facilities).toBeGreaterThan(home);
  });

  it('Greek at 200%: one segment a row, in a card-round track; the selected one stays a filled pill', async () => {
    await i18n.changeLanguage('el');
    await venueTabs({ appearance: 'dark', textScale: 2 });
    expect(flatStyle(screen.getByLabelText('Venue'))).toMatchObject({ flexDirection: 'column', borderRadius: radius.card });
    const selected = screen.getByRole('tab', { name: 'Αρχική' });
    expect(selected.props.accessibilityState).toMatchObject({ selected: true });
    expect(flatStyle(selected)).toMatchObject({ backgroundColor: darkPalette.selectedFill, borderRadius: radius.pill });
  });

  it('English at 100%: equal segments, as before', async () => {
    expect(await venueTabs({ appearance: 'light', textScale: 1 })).toEqual([]);
    for (const tab of screen.getAllByRole('tab')) {
      expect(flatStyle(tab)).toMatchObject({ flex: 1 });
      expect(flatStyle(tab).width).toBeUndefined();
    }
    expect(flatStyle(screen.getByLabelText('Venue')).flexDirection).toBe('row');
  });

  it('shows nothing until it has measured, so nothing moves once it shows', async () => {
    await i18n.changeLanguage('el');
    await render(
      <SegmentedControl
        accessibilityLabel="Venue"
        options={VENUE_TABS.map((value) => ({ value, label: i18n.t(`venuePage.tabs.${value}`) }))}
        value="home"
        onChange={() => {}}
      />,
    );
    expect(flatStyle(screen.getByLabelText('Venue')).opacity).toBe(0);
    await segmentProblems('Venue');
    expect(flatStyle(screen.getByLabelText('Venue')).opacity).toBeUndefined();
  });

  it('the hidden copy measures each word once and is never read or tapped', async () => {
    await render(<SegmentedControl accessibilityLabel="Who pays" options={options} value="each" onChange={() => {}} />);
    expect(screen.queryAllByTestId('segmented-word')).toHaveLength(0);
    expect(screen.getAllByTestId('segmented-word', { includeHiddenElements: true }).map(textOf)).toEqual([
      'Pay',
      'for',
      'everyone',
      'Each',
      'pays',
    ]);
  });
});

describe('segmentLayout', () => {
  // A 300-wide inside, 2 segments, gap 4, 8 padding each side of a label.
  const at = (widest: number[]) => segmentLayout({ inner: 300, gap: 4, padding: 8, widest });

  it('equal while every word fits an equal share', () => {
    expect(at([100, 132])).toEqual({ kind: 'equal' });
  });

  it('else each as wide as its word, sharing what is left equally', () => {
    // 148 is over an equal share's 132; it needs 116 + 164 = 280 of 296, 8 left for each.
    expect(at([100, 148])).toEqual({ kind: 'fit', widths: [124, 172] });
  });

  it('else one a row', () => {
    expect(at([150, 150])).toEqual({ kind: 'stack' });
  });
});
