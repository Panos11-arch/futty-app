import { render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { Text } from '@/components/ui/text';
import { flatStyle } from '@/components/ui/test-utils';
import { colors, fontFamilies, type } from '@/constants/futty-theme';
import { TestThemeProvider, type DisplaySettings } from '@/lib/theme';
import type { SystemSignals } from '@/lib/theme/build-theme';

describe('Text', () => {
  it('defaults to body in ink', async () => {
    await render(<Text>Hello</Text>);
    expect(flatStyle(screen.getByText('Hello'))).toMatchObject({ ...type.body, color: colors.ink });
  });

  it.each(Object.keys(type) as (keyof typeof type)[])('renders the %s variant', async (variant) => {
    await render(<Text variant={variant}>Sample</Text>);
    expect(flatStyle(screen.getByText('Sample'))).toMatchObject(type[variant]);
  });

  it('applies a tone and tabular figures', async () => {
    await render(
      <Text tone="danger" tabular>
        €6.80
      </Text>,
    );
    expect(flatStyle(screen.getByText('€6.80'))).toMatchObject({ color: colors.danger, fontVariant: ['tabular-nums'] });
  });

  it('lets text scale with Dynamic Type', async () => {
    await render(<Text>Scales</Text>);
    expect(screen.getByText('Scales').props.allowFontScaling).not.toBe(false);
  });
});

describe('Greek text in Inter (decision D)', () => {
  const family = (text: string) => flatStyle(screen.getByText(text)).fontFamily;
  const show = (ui: ReactElement, settings: Partial<DisplaySettings> = {}, system: Partial<SystemSignals> = {}) =>
    render(
      <TestThemeProvider settings={settings} system={system}>
        {ui}
      </TestThemeProvider>,
    );

  it('draws a Greek heading in Inter at the same weight', async () => {
    await show(<Text variant="title">Κράτηση</Text>);
    expect(family('Κράτηση')).toBe(fontFamilies.inter.bold);
  });

  it('keeps an English heading in Cairo, with the same style as before', async () => {
    await show(<Text variant="title">Booking</Text>);
    expect(family('Booking')).toBe(fontFamilies.cairo.bold);
    expect(screen.getByText('Booking').props.style).toHaveLength(4);
  });

  it.each(['3 - 2', '€6.80', '12'])('keeps the number-only %s in Cairo', async (text) => {
    await show(<Text variant="number">{text}</Text>);
    expect(family(text)).toBe(fontFamilies.cairo.bold);
  });

  it('checks text split across children', async () => {
    await show(<Text variant="number">{['€', 12, ' ανά παίκτη']}</Text>);
    expect(family('€12 ανά παίκτη')).toBe(fontFamilies.inter.bold);
  });

  it('with the dyslexia font, draws Greek in Inter and keeps English in Lexend', async () => {
    await show(
      <>
        <Text variant="title">Γήπεδο</Text>
        <Text variant="body">Πληρωμή</Text>
        <Text variant="title">Pitch</Text>
        <Text variant="body">Payment</Text>
      </>,
      { dyslexiaFont: true },
    );
    expect(family('Γήπεδο')).toBe(fontFamilies.inter.bold);
    expect(family('Πληρωμή')).toBe(fontFamilies.inter.regular);
    expect(family('Pitch')).toBe(fontFamilies.lexend.bold);
    expect(family('Payment')).toBe(fontFamilies.lexend.regular);
  });

  it.each([
    ['the app setting', { boldText: true }, {}],
    ["the phone's Bold Text", {}, { boldText: true }],
  ])('with %s, shifts the Inter weight the same way', async (_name, settings, system) => {
    await show(
      <>
        <Text variant="title">Κράτηση</Text>
        <Text variant="body">Πληρωμή</Text>
        <Text variant="title">Booking</Text>
      </>,
      settings,
      system,
    );
    expect(family('Κράτηση')).toBe(fontFamilies.inter.extraBold);
    expect(family('Πληρωμή')).toBe(fontFamilies.inter.medium);
    expect(family('Booking')).toBe(fontFamilies.cairo.extraBold);
  });

  it('keeps the text size', async () => {
    await show(<Text variant="title">Κράτηση</Text>, { textScale: 1.5 });
    expect(flatStyle(screen.getByText('Κράτηση')).fontSize).toBe(type.title.fontSize * 1.5);
  });

  it('follows a Cairo font set through style', async () => {
    await show(<Text style={{ fontFamily: fontFamilies.cairo.semiBold }}>Βαθμοί</Text>);
    expect(family('Βαθμοί')).toBe(fontFamilies.inter.semiBold);
  });
});
