// A country's real flag, drawn as SVG (lib/flags: country-flag-icons, MIT,
// and public-domain drawings of countries that no longer exist). Never
// emoji. It fills its whole shape: a circle (the square drawing) or a 3:2
// rectangle (size is the height), with nothing behind it and nothing
// stretched. An unknown code shows a plain neutral circle, never a wrong
// flag.
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';

import { hairline, radius } from '@/constants/futty-theme';
import { flagName, flagSvg, type FlagShape } from '@/lib/flags';
import { useTheme } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';

/** A rectangle flag is 3:2. */
export const FLAG_RECT_RATIO = 1.5;

export type FlagProps = {
  /** ISO 3166-1 alpha-2, GB-ENG / ENG…, or an old country's code (FRG, GDR, URS, YUG, TCH). */
  code: string | null | undefined;
  /** The circle's diameter, or the rectangle's height. */
  size: number;
  shape?: FlagShape;
  /** Defaults to "Flag of <country>". */
  accessibilityLabel?: string;
  testID?: string;
};

export function Flag({ code, size, shape = 'round', accessibilityLabel, testID }: FlagProps) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const svg = flagSvg(code, shape);
  const label = accessibilityLabel ?? (svg ? t('ui.flagOf', { country: flagName(code) }) : t('ui.unknownCountry'));

  if (!svg) {
    return (
      <View
        testID={testID ? `${testID}-unknown` : 'flag-unknown'}
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
        style={{
          width: size,
          height: size,
          borderRadius: radius.pill,
          backgroundColor: colors.fill,
          borderWidth: hairline,
          borderColor: colors.border,
        }}
      />
    );
  }

  const width = shape === 'round' ? size : size * FLAG_RECT_RATIO;
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={{ width, height: size, borderRadius: shape === 'round' ? radius.pill : 0, overflow: 'hidden' }}>
      <SvgXml xml={svg} width={width} height={size} />
    </View>
  );
}
