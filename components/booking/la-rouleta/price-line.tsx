// La Rouleta's price as one line ("€12.00 per player") with a small "How it
// works" pill; the details (spec 13's money and rules lines, word for word)
// sit in its sheet (Panos, 11 December). Every amount is the server's: the
// screen passes the line and the details already in words.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Sheet, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';

export type LaRouletaPriceLineProps = {
  /** "€12.00 per player"; null when the server gave no amount. */
  line: string | null;
  details: string[];
  testID: string;
};

export function LaRouletaPriceLine({ line, details, testID }: LaRouletaPriceLineProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <View style={styles.row}>
        {line !== null ? (
          <Text variant="title" testID={testID} style={styles.line}>
            {line}
          </Text>
        ) : (
          <View style={styles.line} />
        )}
        <Button
          testID={`${testID}-how`}
          label={t('laRouleta.howItWorks')}
          size="sm"
          variant="secondary"
          icon="info.circle.fill"
          onPress={() => setOpen(true)}
        />
      </View>
      <Sheet visible={open} onClose={() => setOpen(false)} title={t('laRouleta.howItWorks')}>
        <View style={styles.details} testID={`${testID}-details`}>
          {details.map((detail) => (
            <Text key={detail} variant="body">
              {detail}
            </Text>
          ))}
        </View>
      </Sheet>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm },
  line: { flexGrow: 1, flexShrink: 1 },
  details: { gap: space.sm },
});
