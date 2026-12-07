// SofaScore's round outlined buttons with a simple line icon (the star and
// the bell beside a match, the filter, search, chevrons…): IconSymbol (SF
// Symbols on iPhone, Material on Android) inside an outlined IconButton.
// Each icon has its own words for screen readers; a screen can pass its own.
// The star and the bell fill in when active (following, notifications on).
import { IconButton, type IconButtonCircle, type IconButtonVariant } from '@/components/ui/icon-button';
import type { IconSymbolName } from '@/components/ui/icon-symbol';
import { useTranslation } from '@/lib/i18n';

/** label: the key of its words for screen readers in lib/i18n's words files. */
type LineIcon = { symbol: IconSymbolName; active?: IconSymbolName; label: string };

export const LINE_ICONS = {
  filter: { symbol: 'line.3.horizontal.decrease', label: 'ui.icons.filter' },
  bell: { symbol: 'bell', active: 'bell.fill', label: 'ui.icons.bell' },
  star: { symbol: 'star', active: 'star.fill', label: 'ui.icons.star' },
  search: { symbol: 'magnifyingglass', label: 'ui.icons.search' },
  chevronLeft: { symbol: 'chevron.left', label: 'ui.icons.chevronLeft' },
  chevronRight: { symbol: 'chevron.right', label: 'ui.icons.chevronRight' },
  chevronUp: { symbol: 'chevron.up', label: 'ui.icons.chevronUp' },
  chevronDown: { symbol: 'chevron.down', label: 'ui.icons.chevronDown' },
  play: { symbol: 'play', label: 'ui.icons.play' },
  trophy: { symbol: 'trophy', label: 'ui.icons.trophy' },
  share: { symbol: 'square.and.arrow.up', label: 'ui.icons.share' },
  settings: { symbol: 'gearshape', label: 'ui.icons.settings' },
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
  const { t } = useTranslation();
  const spec: LineIcon = LINE_ICONS[icon];
  return (
    <IconButton
      icon={active && spec.active ? spec.active : spec.symbol}
      accessibilityLabel={accessibilityLabel ?? t(spec.label)}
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
