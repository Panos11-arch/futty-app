// Bug hunt 15 Dec, bugs 16 and 21: at 200% a section title beside its button
// («Πρόσφατα αποτελέσματα» and «Δες όλα») broke in the middle of a word. At
// large text the title gets the whole width and the same button sits on a
// line of its own under it; at 100% this is SectionHeader as it was. Used by
// Home's Recent results and Profile's Recent games (components/ui's
// SectionHeader itself is shared; this keeps the change in these screens).
import { View } from 'react-native';

import { Button } from '@/components/ui/button';
import { SectionHeader, type SectionHeaderProps } from '@/components/ui/section-header';
import { space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';
import { useTextScale } from '@/lib/use-text-scale';

export function StackedSectionHeader({ action, ...header }: SectionHeaderProps) {
  const styles = useStyles();
  const { large } = useTextScale();
  if (!large || !action) return <SectionHeader {...header} action={action} />;
  return (
    <View style={styles.stack}>
      <SectionHeader {...header} />
      <View style={styles.below} testID="section-header-below">
        <Button label={action.label} variant="secondary" size="sm" onPress={action.onPress} testID={action.testID} />
      </View>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  stack: { gap: space.sm },
  below: { flexDirection: 'row' },
}));
