// A real footballer's round flag, beside his name. The same codes and
// drawings as the Grid's country headers. No nationality, or one lib/flags
// doesn't know: nothing at all, never a placeholder and never a wrong flag.
import { Flag } from '@/components/ui/flag';
import type { Footballer } from '@/lib/dream-teams';
import { countryText, normalizeFlagCode } from '@/lib/flags';
import { useTranslation } from '@/lib/i18n';

export function FootballerFlag({
  footballer,
  size,
  testID,
}: {
  footballer: Pick<Footballer, 'countryCode' | 'nationality'>;
  size: number;
  testID?: string;
}) {
  // Read again when the language changes: the label is the country in words.
  useTranslation();
  const code = normalizeFlagCode(footballer.countryCode);
  if (!code) return null;
  // No nationality name: the Flag's own label ("Flag of Spain", in the language shown).
  const label = footballer.nationality ? (countryText(footballer.nationality, code) ?? undefined) : undefined;
  return <Flag code={code} size={size} accessibilityLabel={label} testID={testID} />;
}
