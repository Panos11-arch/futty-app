import { render, screen } from '@testing-library/react-native';

import { StatusPill, type Status } from '@/components/ui/status-pill';
import { flatStyle } from '@/components/ui/test-utils';
import { colors, radius } from '@/constants/futty-theme';

jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const cases: [Status, string, string, string][] = [
  ['paid', 'Paid', colors.positive, colors.greenSoft],
  ['cash', 'Cash', colors.muted, colors.fill],
  ['unpaid', 'Unpaid', colors.warning, colors.warningLight],
  ['debt', 'Debt', colors.danger, colors.dangerLight],
  ['confirmed', 'Confirmed', colors.positive, colors.greenSoft],
  ['pending', 'Pending', colors.warning, colors.warningLight],
  ['held', 'Held', colors.info, colors.infoLight],
  ['charged', 'Charged', colors.positive, colors.greenSoft],
  ['released', 'Released', colors.muted, colors.fill],
  ['refunded', 'Refunded', colors.muted, colors.fill],
];

describe('StatusPill', () => {
  it.each(cases)('%s reads "%s" in its tone on a pill tinted the same tone', async (status, label, color, fill) => {
    await render(<StatusPill status={status} />);
    expect(flatStyle(screen.getByText(label)).color).toBe(color);
    expect(flatStyle(screen.getByTestId('status-pill'))).toMatchObject({
      backgroundColor: fill,
      borderRadius: radius.pill,
    });
  });
});

// R0 (Futty Redesign 2): free-text pills in a tone, with an optional icon
// and a small size for counts ("×3").
describe('StatusPill tones', () => {
  const { withTheme } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
  const { darkPalette, lightPalette } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');

  const tones = [
    ['neutral', 'muted', 'fill'],
    ['onNight', 'onNight', 'onNightPill'],
    ['positive', 'positive', 'greenSoft'],
    ['warning', 'warning', 'warningLight'],
    ['info', 'info', 'infoLight'],
    ['danger', 'danger', 'dangerLight'],
  ] as const;

  describe.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s', (appearance, p) => {
    it.each(tones)('%s: %s text on %s', async (tone, text, fill) => {
      await render(withTheme(<StatusPill label="Live" tone={tone} />, { appearance }));
      expect(flatStyle(screen.getByText('Live')).color).toBe(p[text]);
      expect(flatStyle(screen.getByTestId('status-pill')).backgroundColor).toBe(p[fill]);
    });
  });

  it('defaults to neutral and reads its label', async () => {
    await render(<StatusPill label="Wed 2 Dec" />);
    expect(screen.getByLabelText('Wed 2 Dec')).toBeTruthy();
    expect(flatStyle(screen.getByTestId('status-pill')).backgroundColor).toBe(colors.fill);
  });

  it('small is tighter and uses the caption size; regular uses callout', async () => {
    await render(<StatusPill label="×3" tone="warning" size="sm" />);
    const small = flatStyle(screen.getByTestId('status-pill'));
    expect(flatStyle(screen.getByText('×3')).fontSize).toBe(13);
    await render(<StatusPill label="Live" tone="positive" />);
    const regular = flatStyle(screen.getByTestId('status-pill'));
    expect(Number(small.paddingHorizontal)).toBeLessThan(Number(regular.paddingHorizontal));
    expect(flatStyle(screen.getByText('Live')).fontSize).toBe(14);
  });

  it('shows an optional icon', async () => {
    await render(<StatusPill label="Decide by 05:30" tone="warning" icon="clock.fill" />);
    expect(screen.getByTestId('icon-clock.fill')).toBeTruthy();
  });

  it('takes its own testID', async () => {
    await render(<StatusPill label="Held" tone="info" testID="booking-held" />);
    expect(screen.getByTestId('booking-held')).toBeTruthy();
  });

  it('the named statuses keep their words', async () => {
    await render(<StatusPill status="held" />);
    expect(screen.getByText('Held')).toBeTruthy();
  });
});

describe('StatusPill long labels', () => {
  it('wraps inside the pill: no line limit, the label shrinks, the pill stays within its row', async () => {
    const label = 'Favourite player Christodoulos Papachristodoulou Andreou';
    await render(<StatusPill label={label} icon="person.2.fill" size="sm" />);
    const text = screen.getByText(label);
    expect(text.props.numberOfLines ?? 0).toBe(0);
    expect(text.props.ellipsizeMode).toBeUndefined();
    expect(flatStyle(text).flexShrink).toBe(1);
    expect(flatStyle(screen.getByTestId('status-pill')).maxWidth).toBe('100%');
  });
});
