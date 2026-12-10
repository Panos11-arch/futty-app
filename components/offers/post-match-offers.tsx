// The venue's post-match offers on the match screen (A8; spec 05 "Food and
// drink after the game", spec 13 "Post-match offers"). The server decides
// which show (a score is in, the item is on now in Cyprus time) and makes
// the code. Each offer is a photo card; Get code (S5A) shows "Show this at
// the counter" with it.
import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { SectionHeader } from '@/components/ui/section-header';
import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import {
  describeOfferError,
  offerPrices,
  openPostMatchOffer,
  usePostMatchOffers,
  type OfferCode,
  type PostMatchOffer,
} from '@/lib/post-match-offers';

export function PostMatchOffers({ matchId }: { matchId: string }) {
  const { t } = useTranslation();
  const { state, reload } = usePostMatchOffers(matchId);
  const [opening, setOpening] = useState<string | null>(null);
  const [code, setCode] = useState<OfferCode | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function open(offer: PostMatchOffer) {
    if (opening) return;
    setOpening(offer.id);
    setError(null);
    const { data, error: callError } = await openPostMatchOffer(matchId, offer.id);
    setOpening(null);
    if (callError) {
      setError(describeOfferError(callError));
      reload();
      return;
    }
    setCode(data as OfferCode);
  }

  if (state.status === 'loading') return null;
  if (state.status === 'error') {
    return <Banner tone="danger" message={state.message} action={{ label: t('payments.tryAgain'), onPress: reload }} />;
  }
  if (state.offers.length === 0) return null;

  return (
    <View style={styles.stack} testID="post-match-offers">
      <SectionHeader title={t('payments.offers.title')} />
      {error ? <Banner tone="danger" message={error} /> : null}
      {state.offers.map((offer) => (
        <OfferCard
          key={offer.id}
          offer={offer}
          photoUrl={offer.photo_path ? state.photoUrls[offer.photo_path] : undefined}
          opening={opening === offer.id}
          onPress={() => open(offer)}
        />
      ))}
      <Sheet visible={code !== null} onClose={() => setCode(null)} title={t('payments.offers.showAtCounter')}>
        {code ? <CodeView code={code} /> : null}
      </Sheet>
    </View>
  );
}

function Prices({ offer }: { offer: Pick<PostMatchOffer, 'price_cents' | 'offer_price_cents'> }) {
  const { t } = useTranslation();
  const prices = offerPrices(offer);
  if (!prices.now) return null;
  return (
    <View style={styles.prices}>
      {prices.was ? (
        <Text variant="callout" tone="inkMuted" tabular style={styles.struck} accessibilityLabel={t('payments.offers.wasLabel', { price: prices.was })}>
          {prices.was}
        </Text>
      ) : null}
      <Text variant="headline" tabular>
        {prices.now}
      </Text>
    </View>
  );
}

/** S5A: a photo card with the offer price (the normal one struck through) and Get code. */
function OfferCard({
  offer,
  photoUrl,
  opening,
  onPress,
}: {
  offer: PostMatchOffer;
  photoUrl?: string;
  opening: boolean;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Card padded={false} testID={`post-match-offer-${offer.id}`}>
      {photoUrl ? (
        <Image source={{ uri: photoUrl }} contentFit="cover" accessibilityLabel={offer.name} style={styles.photo} />
      ) : null}
      <View style={styles.body}>
        <View style={styles.title}>
          <Text variant="headline" style={styles.flex}>
            {offer.name}
          </Text>
          <Prices offer={offer} />
        </View>
        {offer.offer_text ? <Text variant="callout">{offer.offer_text}</Text> : null}
        <View style={styles.action}>
          <Button
            testID={`post-match-offer-${offer.id}-get-code`}
            label={t('payments.offers.getCode')}
            size="compact"
            loading={opening}
            onPress={onPress}
          />
        </View>
      </View>
    </Card>
  );
}

function CodeView({ code }: { code: OfferCode }) {
  const { t } = useTranslation();
  return (
    <View style={styles.stack} testID="offer-code">
      <Text variant="display" tabular accessibilityLabel={t('payments.offers.codeLabel', { digits: code.code.split('').join(' ') })} style={styles.code}>
        {code.code}
      </Text>
      <View style={styles.title}>
        <Text variant="headline" style={styles.flex}>
          {code.offer.name}
        </Text>
        <Prices offer={code.offer} />
      </View>
      {code.offer.offer_text ? <Text variant="callout">{code.offer.offer_text}</Text> : null}
      <Text variant="callout" tone={code.redeemed_at ? 'success' : 'inkMuted'}>
        {code.redeemed_at ? t('payments.offers.redeemed') : t('payments.offers.oneUse')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.md },
  flex: { flex: 1 },
  photo: { width: '100%', aspectRatio: 16 / 9, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  body: { padding: space.lg, gap: space.xs },
  title: { flexDirection: 'row', alignItems: 'baseline', gap: space.md },
  prices: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
  struck: { textDecorationLine: 'line-through' },
  code: { textAlign: 'center', letterSpacing: space.xs },
  action: { alignSelf: 'flex-start', marginTop: space.sm },
});
