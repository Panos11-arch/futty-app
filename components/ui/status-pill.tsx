import { View } from 'react-native';

import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { Text, useToneColour, type TextTone } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';

export type Status =
  | 'paid'
  | 'cash'
  | 'unpaid'
  | 'debt'
  | 'confirmed'
  | 'pending'
  | 'held'
  | 'charged'
  | 'released'
  | 'refunded';

/**
 * neutral: a grey fact pill (date, time, format, city). onNight: a
 * translucent pill on the night hero panel. The rest are status colours on
 * their light backgrounds (Futty Redesign 2).
 */
export type StatusTone = 'neutral' | 'onNight' | 'positive' | 'warning' | 'info' | 'danger';

type Fill = 'greenSoft' | 'warningLight' | 'dangerLight' | 'infoLight' | 'fill' | 'onNightPill';
type Look = { tone: TextTone; fill: Fill };

const tones: Record<StatusTone, Look> = {
  neutral: { tone: 'inkMuted', fill: 'fill' },
  onNight: { tone: 'onNight', fill: 'onNightPill' },
  positive: { tone: 'success', fill: 'greenSoft' },
  warning: { tone: 'warning', fill: 'warningLight' },
  info: { tone: 'info', fill: 'infoLight' },
  danger: { tone: 'danger', fill: 'dangerLight' },
};

/** Sentence-case label (its key in lib/i18n's words files), a tinted pill and darker text of the same tone. */
const statuses: Record<Status, { label: string; tone: StatusTone }> = {
  paid: { label: 'ui.status.paid', tone: 'positive' },
  cash: { label: 'ui.status.cash', tone: 'neutral' },
  unpaid: { label: 'ui.status.unpaid', tone: 'warning' },
  debt: { label: 'ui.status.debt', tone: 'danger' },
  confirmed: { label: 'ui.status.confirmed', tone: 'positive' },
  pending: { label: 'ui.status.pending', tone: 'warning' },
  held: { label: 'ui.status.held', tone: 'info' },
  charged: { label: 'ui.status.charged', tone: 'positive' },
  released: { label: 'ui.status.released', tone: 'neutral' },
  refunded: { label: 'ui.status.refunded', tone: 'neutral' },
};

type Common = {
  /** sm: a tighter pill for counts ("×3"). */
  size?: 'md' | 'sm';
  icon?: IconSymbolName;
  testID?: string;
};

export type StatusPillProps = Common & ({ status: Status } | { label: string; tone?: StatusTone });

export function StatusPill(props: StatusPillProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { label, tone: toneName } =
    'status' in props
      ? { label: t(statuses[props.status].label), tone: statuses[props.status].tone }
      : { label: props.label, tone: props.tone ?? 'neutral' };
  const { size, icon, testID = 'status-pill' } = props;
  // The named statuses keep their original small size.
  const small = size === 'sm' || ('status' in props && size === undefined);
  const { tone, fill } = tones[toneName];
  const ink = useToneColour(tone);
  return (
    <View testID={testID} accessible accessibilityLabel={label} style={[styles.pill, small ? styles.sm : styles.md, styles[fill]]}>
      {icon ? <IconSymbol name={icon} size={small ? ICON_SM : ICON_MD} color={ink} /> : null}
      <Text variant={small ? 'caption' : 'callout'} tone={tone} style={styles.label}>
        {label}
      </Text>
    </View>
  );
}

const ICON_SM = 12;
const ICON_MD = 16;

const useStyles = makeStyles(({ colors }) => ({
  // A long label (a favourite player at 200%) wraps on whole words inside
  // the pill: the pill never grows past its row and the label shrinks to fit.
  pill: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    borderRadius: radius.pill,
  },
  label: { flexShrink: 1 },
  sm: { paddingHorizontal: space.sm, paddingVertical: 2 },
  md: { paddingHorizontal: space.md, paddingVertical: space.xs + 2 },
  greenSoft: { backgroundColor: colors.greenSoft },
  warningLight: { backgroundColor: colors.warningLight },
  dangerLight: { backgroundColor: colors.dangerLight },
  infoLight: { backgroundColor: colors.infoLight },
  fill: { backgroundColor: colors.fill },
  onNightPill: { backgroundColor: colors.onNightPill },
}));
