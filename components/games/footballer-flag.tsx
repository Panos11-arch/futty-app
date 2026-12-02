// A real footballer's round flag, beside his name. The same codes and
// drawings as the Grid's country headers. No nationality, or one lib/flags
// doesn't know: nothing at all, never a placeholder and never a wrong flag.
import { Flag } from '@/components/ui/flag';
import type { Footballer } from '@/lib/dream-teams';
import { normalizeFlagCode } from '@/lib/flags';

export function FootballerFlag({
  footballer,
  size,
  testID,
}: {
  footballer: Pick<Footballer, 'countryCode' | 'nationality'>;
  size: number;
  testID?: string;
}) {
  const code = normalizeFlagCode(footballer.countryCode);
  if (!code) return null;
  return <Flag code={code} size={size} accessibilityLabel={footballer.nationality ?? undefined} testID={testID} />;
}
