// Prices (P6e; spec 13 "Venue setup", "Prices and fees"; spec 05 section 12,
// item 3): one row a format with the server's prices, shown unchanged. Tap a
// format, change it, save: two taps. A new price applies to new bookings only.
import { useState } from 'react';

import { Banner, ListRow, SectionHeader } from '@/components/ui';
import { PriceSheet } from '@/components/venue/price-sheet';
import { SetupFrame } from '@/components/venue/setup-parts';
import { useTranslation } from '@/lib/i18n';
import { useVenueSetup } from '@/lib/use-venue-setup';
import { FORMATS, newPricesNote, priceSummary, removePriceRule, setPriceRule } from '@/lib/venue-setup';
import { formatLabel } from '@/lib/venue-today';

export function PricesView({ venueId }: { venueId: string }) {
  const { t } = useTranslation();
  const { state, write, retry } = useVenueSetup(venueId);
  const [format, setFormat] = useState<string | null>(null);

  return (
    <SetupFrame state={state} retry={retry}>
      {(setup) => (
        <>
          <SectionHeader title={t('venueSetup.prices.title')} />
          <Banner tone="info" message={newPricesNote()} />
          {FORMATS.map((f) => {
            const rule = setup.prices.find((r) => r.format === f);
            return (
              <ListRow
                variant="pill"
                key={f}
                testID={`price-${f}`}
                title={formatLabel(f)}
                subtitle={rule ? priceSummary(rule) : t('venueSetup.prices.none')}
                leading={{ icon: 'creditcard.fill' }}
                chevron
                onPress={() => setFormat(f)}
              />
            );
          })}
          {format !== null ? (
            <PriceSheet
              key={format}
              format={format}
              rule={setup.prices.find((r) => r.format === format)}
              onClose={() => setFormat(null)}
              onSave={(input) => write(setPriceRule(venueId, input))}
              onRemove={() => write(removePriceRule(venueId, format))}
            />
          ) : null}
        </>
      )}
    </SetupFrame>
  );
}
