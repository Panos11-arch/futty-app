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
describe('QuickAction', () => {
  it('its label is never cut to one line, and is centred', async () => {
    await render(<QuickAction icon="clock.fill" label="Προσθήκη στο ημερολόγιο" onPress={() => {}} />);
    const label = screen.getByText('Προσθήκη στο ημερολόγιο', { includeHiddenElements: true });
    expect(label.props.numberOfLines).toBeUndefined();
    expect(flatStyle(label).textAlign).toBe('center');
  });
});
