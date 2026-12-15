import { render, screen } from '@testing-library/react-native';

import { FactPill, hasLetters, QuickAction } from '@/components/booking/booking-pills';
import { WhenPill } from '@/components/home/when-pill';
import { flatStyle } from '@/components/ui/test-utils';

// components/ui's index loads the Supabase client.
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

// Home polish (Panos, 11 December): tabular figures give the hyphen a wide
// fixed width, so "5-a-side" read "5 - a - side". A pill keeps them only when
// its label has no letters: prices and times line up, words read normally.
describe('FactPill: tabular figures only without letters', () => {
  const variant = (label: string) => flatStyle(screen.getByText(label)).fontVariant;

  it('"5-a-side" has no tabular fontVariant', async () => {
    await render(<FactPill label="5-a-side" />);
    expect(variant('5-a-side')).toBeUndefined();
  });

  it('"€6.80" keeps it', async () => {
    await render(<FactPill label="€6.80" />);
    expect(variant('€6.80')).toEqual(['tabular-nums']);
  });

  it('a time keeps it; Greek words and a format in Greek do not', async () => {
    await render(
      <>
        <FactPill label="19:00–20:00" />
        <FactPill label="Λευκωσία" onNight />
        <FactPill label="16 teams" />
      </>,
    );
    expect(variant('19:00–20:00')).toEqual(['tabular-nums']);
    expect(variant('Λευκωσία')).toBeUndefined();
    expect(variant('16 teams')).toBeUndefined();
  });
});

describe('FactPill: wrap', () => {
  it('one line unless wrap is asked for (a status word is never cut at large text)', async () => {
    await render(
      <>
        <FactPill label="5-a-side" />
        <FactPill label="Coming soon" wrap />
      </>,
    );
    expect(screen.getByText('5-a-side').props.numberOfLines).toBe(1);
    expect(screen.getByText('Coming soon').props.numberOfLines).toBeUndefined();
  });
});

describe('WhenPill: the same rule', () => {
  it('a day with words has no tabular; a bare time keeps it', async () => {
    await render(
      <>
        <WhenPill label="Sat 14 Nov · 19:00–20:00" />
        <WhenPill label="19:00" />
      </>,
    );
    expect(flatStyle(screen.getByText('Sat 14 Nov · 19:00–20:00')).fontVariant).toBeUndefined();
    expect(flatStyle(screen.getByText('19:00')).fontVariant).toEqual(['tabular-nums']);
  });
});

describe('hasLetters', () => {
  it.each([
    ['5-a-side', true],
    ['5x5', true],
    ['Σαβ 14 Νοε', true],
    ['€6.80', false],
    ['19:00–20:00', false],
    ['14/11', false],
  ])('%s → %s', (label, expected) => expect(hasLetters(label)).toBe(expected));
});

// Bug hunt 1a, bug 24: «Προσθήκη στο ημ..» was cut; the label wraps between words.
// Bug hunt 15 December, bugs 5 and 19: «Κοινοποίη / ση», «ημερο / λόγιο».
// A label wraps between words only, centred; a word too wide for its
// column shrinks to fit instead of breaking.
describe('QuickAction', () => {
  it('its label wraps between words, never inside one, and is centred', async () => {
    await render(<QuickAction icon="clock.fill" label="Προσθήκη στο ημερολόγιο" onPress={() => {}} />);
    const words = screen.getByTestId('quick-action-label', { includeHiddenElements: true });
    expect(flatStyle(words)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' });
    for (const word of ['Προσθήκη', 'στο', 'ημερολόγιο']) {
      const text = screen.getByText(word, { includeHiddenElements: true });
      expect(text.props.numberOfLines).toBe(1);
      expect(text.props.adjustsFontSizeToFit).toBe(true);
      expect(flatStyle(text).maxWidth).toBe('100%');
    }
  });

  it('one word: one piece that shrinks to fit', async () => {
    await render(<QuickAction icon="square.and.arrow.up" label="Κοινοποίηση" onPress={() => {}} />);
    const word = screen.getByText('Κοινοποίηση', { includeHiddenElements: true });
    expect(word.props.numberOfLines).toBe(1);
    expect(word.props.adjustsFontSizeToFit).toBe(true);
    expect(word.props.minimumFontScale).toBeGreaterThan(0);
  });

  it('the button keeps the whole label as its name', async () => {
    await render(<QuickAction icon="clock.fill" label="Προσθήκη στο ημερολόγιο" onPress={() => {}} />);
    expect(screen.getByLabelText('Προσθήκη στο ημερολόγιο')).toBeTruthy();
  });
});
