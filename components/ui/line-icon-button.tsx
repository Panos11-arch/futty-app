// SofaScore's round outlined buttons with a simple line icon (the star and
// the bell beside a match, the filter, search, chevrons…): IconSymbol (SF
// Symbols on iPhone, Material on Android) inside an outlined IconButton.
// Each icon has its own words for screen readers; a screen can pass its own.
// The star and the bell fill in when active (following, notifications on).
import { IconButton, type IconButtonCircle, type IconButtonVariant } from '@/components/ui/icon-button';
import type { IconSymbolName } from '@/components/ui/icon-symbol';

type LineIcon = { symbol: IconSymbolName; active?: IconSymbolName; label: string };

export const LINE_ICONS = {
  filter: { symbol: 'line.3.horizontal.decrease', label: 'Filter' },
  bell: { symbol: 'bell', active: 'bell.fill', label: 'Notifications' },
  star: { symbol: 'star', active: 'star.fill', label: 'Favourite' },
  search: { symbol: 'magnifyingglass', label: 'Search' },
  chevronLeft: { symbol: 'chevron.left', label: 'Back' },
  chevronRight: { symbol: 'chevron.right', label: 'Next' },
  chevronUp: { symbol: 'chevron.up', label: 'Show less' },
  chevronDown: { symbol: 'chevron.down', label: 'Show more' },
  play: { symbol: 'play', label: 'Play' },
  trophy: { symbol: 'trophy', label: 'Trophies' },
  share: { symbol: 'square.and.arrow.up', label: 'Share' },
  settings: { symbol: 'gearshape', label: 'Settings' },
} as const satisfies Record<string, LineIcon>;

export type LineIconName = keyof typeof LINE_ICONS;

export type LineIconButtonProps = {
  icon: LineIconName;
  onPress: () => void;
  /** The star or bell filled in: following, notifications on. */
  active?: boolean;
  /** Defaults to the icon's own words ("Filter", "Notifications"…). */
  accessibilityLabel?: string;
  disabled?: boolean;
  /** surface (the default): a white circle with a thin border; night or green: filled. */
  variant?: Exclude<IconButtonVariant, 'plain'>;
  /** md 44 (the default), quick 62, fab 56. */
  circle?: IconButtonCircle;
  /** The small unread dot (the bell). */
  badge?: boolean;
  testID?: string;
};

export function LineIconButton({
  icon,
  onPress,
  active = false,
  accessibilityLabel,
  disabled,
  variant = 'surface',
  circle = 'md',
  badge,
  testID,
}: LineIconButtonProps) {
  const spec: LineIcon = LINE_ICONS[icon];
  return (
    <IconButton
      icon={active && spec.active ? spec.active : spec.symbol}
      accessibilityLabel={accessibilityLabel ?? spec.label}
      onPress={onPress}
      variant={variant}
      circle={circle}
      badge={badge}
      selected={spec.active ? active : undefined}
      disabled={disabled}
      testID={testID}
    />
  );
}
