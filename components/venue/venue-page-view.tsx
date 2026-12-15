// The venue page (S5; docs/specs/15-design.md section 0.6, image
// 03-venue-book-tab): swipeable photos with Back and Share, a card with the
// name, area and amenities and Directions · Website · Call, then three tabs,
// Home | Book | Facilities. On Book a sticky bar shows the choice and
// Continue, which opens Booking v2's payment sheet (the screen owns it).
// Takes every state as props so each can be tested; the screen
// (app/venue/[id].tsx) loads them.
//
// R5b (Futty Redesign 2): the photos inset with radius 24, then one night
// hero (the venue's circle, name, address, the city and its formats as
// translucent pills, Ask Futty AI and Share as 44pt circles), Directions,
// Website and Call as circle actions, the amenities as pills, and Home | Book
// | Facilities as R0's segmented pills. On Book, Continue is the one
// full-width pill at the bottom.
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Banner, Button, EmptyState, IconButton, SegmentedControl, SkeletonBlock, SkeletonText, Text } from '@/components/ui';
import { AskTinaButton } from '@/components/futty-ai/tina-avatar';
import { LabelRow } from '@/components/booking/whole-words';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { VenueBookTab, chosenPitch, type VenueBookProps } from '@/components/venue/venue-book-tab';
import { VenueFacilitiesTab } from '@/components/venue/venue-facilities-tab';
import { AmenityIcons } from '@/components/venue/venue-extras';
import { VenueGallery } from '@/components/venue/venue-gallery';
import { VenueHomeTab, type VenueHomeProps } from '@/components/venue/venue-home-tab';
import { CircleAction, FactPill, FactRow, NightHero, VenueCircle } from '@/components/venue/venue-parts';
import { radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';
import type { VenuePageState } from '@/lib/use-venue-page';
import { continueLine } from '@/lib/venue-book';
import { phoneUrl, websiteUrl, type VenuePageData, type VenueTab } from '@/lib/venue-page';
import { cityLabel } from '@/lib/find-match';
import { formatDecimal, tCount } from '@/lib/i18n/format';
import { useTranslation } from '@/lib/i18n';
import { formatLabel } from '@/lib/venue-today';

export type VenuePageViewProps = {
  state: VenuePageState;
  tab: VenueTab;
  onTabChange: (tab: VenueTab) => void;
  onRetry: () => void;
  onBack: () => void;
  onShare: () => void;
  /** The "?" beside Share (S13A): opens a new Futty AI chat. */
  onHelp?: () => void;
  onDirections: () => void;
  /** P3b: the venue's menu, first of the round buttons; absent when it has no menu. */
  onMenu?: () => void;
  /** Website and Call: a web address or a tel: link. */
  onOpenUrl: (url: string) => void;
  home: VenueHomeProps;
  book: VenueBookProps;
};

const TABS: { value: VenueTab; labelKey: string; testID: string }[] = [
  { value: 'home', labelKey: 'venuePage.tabs.home', testID: 'venue-tab-home' },
  { value: 'book', labelKey: 'venuePage.tabs.book', testID: 'venue-tab-book' },
  { value: 'facilities', labelKey: 'venuePage.tabs.facilities', testID: 'venue-tab-facilities' },
];

/** The hero's facts: the city (in the language shown), then each format the venue's pitches offer, once. */
export function venueFacts(data: Pick<VenuePageData, 'venue' | 'pitches'>): string[] {
  const formats = [...new Set(data.pitches.flatMap((p) => p.formats))];
  return [data.venue.city && cityLabel(data.venue.city), ...formats.map(formatLabel)].filter((f): f is string => Boolean(f));
}

/** N3: the venue's rating as two facts, from the server once it has enough. */
export function ratingFacts(rating: VenuePageData['rating']): { average: string; count: string } | null {
  if (!rating) return null;
  const average = formatDecimal(rating.average, 1);
  return { average, count: tCount('venuePage.ratings', rating.count) };
}

export function VenuePageView(props: VenuePageViewProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const { state, tab, onTabChange, onOpenUrl, book } = props;
  if (state.status === 'loading') return <VenuePageSkeleton />;
  if (state.status === 'not_found') {
    return (
      <View style={styles.screen}>
        <EmptyState icon="building.2.fill" message={t('venuePage.notOnFutty')} action={{ label: t('venueToday.sheet.goBack'), onPress: props.onBack }} />
      </View>
    );
  }
  if (state.status === 'error') {
    return (
      <View style={[styles.screen, styles.padded]}>
        <Banner tone="danger" message={t('venuePage.loadFailed')} action={{ label: t('ui.tryAgain'), onPress: props.onRetry }} />
      </View>
    );
  }

  const { data, photoUrls } = state;
  const { venue } = data;
  const website = websiteUrl(venue.website);
  const call = phoneUrl(venue.phone);
  const facts = venueFacts(data);
  const rating = ratingFacts(data.rating);

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + space.sm }]}
        testID="venue-page">
        <VenueGallery
          name={venue.name}
          urls={data.photos.map((p) => photoUrls[p.storage_path]).filter(Boolean)}
          onBack={props.onBack}
        />

        <NightHero testID="venue-hero">
          <View style={styles.heroTop}>
            <VenueCircle name={venue.name} testID="venue-hero-circle" />
            <View style={styles.grow}>
              <Text variant="title" tone="onNight" accessibilityRole="header">
                {venue.name}
              </Text>
              {venue.address ? (
                <Text variant="callout" tone="onNightMuted">
                  {venue.address}
                </Text>
              ) : null}
            </View>
            <View style={styles.heroActions}>
              {props.onHelp ? (
                <AskTinaButton testID="venue-ask-ai" accessibilityLabel={t('venuePage.askAi')} onPress={props.onHelp} />
              ) : null}
              <IconButton testID="venue-share" icon="square.and.arrow.up" accessibilityLabel={t('venuePage.share')} onPress={props.onShare} variant="surface" />
            </View>
          </View>
          {facts.length > 0 || rating ? (
            <FactRow testID="venue-hero-facts">
              {facts.map((f) => (
                <FactPill key={f} label={f} onNight />
              ))}
              {rating ? (
                <>
                  <FactPill
                    testID="venue-rating-average"
                    label={t('venuePage.ratingStars', { average: rating.average })}
                    accessibilityLabel={t('venueReviews.starsLabel', { stars: rating.average })}
                    onNight
                  />
                  <FactPill testID="venue-rating-count" label={rating.count} onNight />
                </>
              ) : null}
            </FactRow>
          ) : null}
        </NightHero>

        {/* Re-check 15 December, New 2: one label size for the whole row. */}
        <LabelRow style={styles.actions}>
          {props.onMenu ? <CircleAction testID="venue-menu" icon="cup.and.saucer.fill" label={t('venuePage.menu')} onPress={props.onMenu} /> : null}
          <CircleAction testID="venue-directions" icon="arrow.triangle.turn.up.right.diamond.fill" label={t('venuePage.directions')} onPress={props.onDirections} />
          {website ? <CircleAction testID="venue-website" icon="paperplane.fill" label={t('venuePage.website')} onPress={() => onOpenUrl(website)} /> : null}
          {call ? <CircleAction testID="venue-call" icon="phone.fill" label={t('venuePage.call')} onPress={() => onOpenUrl(call)} /> : null}
        </LabelRow>

        {/* S5A: the amenities, on every tab; R5b: as pills that wrap. */}
        <AmenityIcons testID="venue-amenities" amenities={data.amenities} labels />

        <SegmentedControl
          accessibilityLabel={t('venuePage.tabsLabel')}
          options={TABS.map(({ value, labelKey, testID }) => ({ value, label: t(labelKey), testID }))} value={tab} onChange={onTabChange} />

        <View>
          {tab === 'home' ? (
            <VenueHomeTab data={data} photoUrls={photoUrls} home={props.home} onBookTab={() => onTabChange('book')} />
          ) : null}
          {tab === 'book' ? <VenueBookTab book={book} allowsSixOnFive={venue.allows_6v6_on_5s === true} /> : null}
          {tab === 'facilities' ? <VenueFacilitiesTab data={data} photoUrls={photoUrls} /> : null}
        </View>
      </ScrollView>

      {/* Bug hunt 1a, bug 25: the page has no header, so its content scrolled
          under the status bar's clock and icons. A solid strip of the page's
          colour, the status bar's height, sits over it. */}
      <View testID="venue-status-bar" pointerEvents="none" style={[styles.statusBar, { height: insets.top }]} />

      {tab === 'book' ? <ContinueBar bookable={data.bookable} book={book} /> : null}
    </View>
  );
}

/** The one main action, a full-width pill at the bottom, with the choice over it. */
function ContinueBar({ bookable, book }: { bookable: boolean; book: VenueBookProps }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const pitch = chosenPitch(book);
  const { selection } = book;
  const summary = selection.start && selection.format ? continueLine(selection.day, selection.start, pitch?.label ?? null, formatLabel(selection.format)) : null;
  const canContinue = bookable && pitch !== null && !book.debtMessage;
  return (
    <View testID="venue-continue-bar" style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space.lg) }]}>
      {summary ? (
        <View testID="venue-continue-summary" style={styles.summary}>
          <Text variant="headline" tabular>
            {summary.title}
          </Text>
          <Text variant="callout" tone="inkMuted">
            {summary.subtitle}
          </Text>
        </View>
      ) : null}
      <Button
        testID="venue-book"
        label={bookable ? t('venuePage.continue') : t('venuePage.notTaking')}
        size="lg"
        disabled={!canContinue}
        onPress={() => {
          if (canContinue && pitch) book.onContinue(pitch.pitch_ids.join(','));
        }}
        fullWidth
      />
    </View>
  );
}

function VenuePageSkeleton() {
  const styles = useStyles();
  return (
    <View style={styles.screen} testID="venue-page-loading">
      <View style={styles.padded}>
        <SkeletonBlock width="100%" height={space.xxl * 7} rounded="card" />
      </View>
      <View style={[styles.padded, styles.skeleton]}>
        <SkeletonText lines={2} variant="title" />
        <SkeletonBlock width="100%" height={MIN_TOUCH} rounded="control" />
        <SkeletonText lines={3} />
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  statusBar: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: colors.canvas },
  padded: { padding: space.lg },
  skeleton: { gap: space.lg },
  // Room under the last card for the Continue bar's shadow side.
  content: { paddingHorizontal: space.lg, paddingBottom: space.xxl * 2, gap: space.lg },
  grow: { flex: 1, gap: space.xs },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, flexWrap: 'wrap' },
  heroActions: { flexDirection: 'row', gap: space.sm },
  actions: { flexDirection: 'row', gap: space.sm },
  bar: {
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
  },
  summary: { gap: space.xs / 2 },
}));
