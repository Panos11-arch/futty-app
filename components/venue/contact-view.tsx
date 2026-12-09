// The venue's phone and website (S5), behind Call and Website on its page,
// its Google review link (N3), offered to players after they rate a game,
// and its contact email (N1), where the Monday report goes. The switch that
// turns that email off is on the Insights screen only (decision 7, Panos,
// 6 December; one switch, Anghelo's call). Staff of that venue only; the
// server checks the caller and every value (set_venue_contact). Blank clears
// a field. The email is read from venue_weekly_email_settings, never from the
// public venue page.
import { useState } from 'react';

import { Banner, Button, SectionHeader, TextField } from '@/components/ui';
import { SetupFrame, type FrameState } from '@/components/venue/setup-parts';
import { useLoad } from '@/lib/booking-search';
import { t, useTranslation } from '@/lib/i18n';
import { fetchWeeklyEmailSettings, saveVenueContact, type VenueContact } from '@/lib/venue-contact';
import { useVenuePage } from '@/lib/use-venue-page';

export function ContactView({ venueId }: { venueId: string }) {
  const { state, reload } = useVenuePage(venueId);
  const settings = useLoad(`weekly-email|${venueId}`, () => fetchWeeklyEmailSettings(venueId));
  const frame: FrameState<VenueContact> =
    state.status === 'ready' && settings.state.status === 'ready'
      ? {
          status: 'ready',
          setup: {
            phone: state.data.venue.phone,
            website: state.data.venue.website,
            google_review_url: state.data.venue.google_review_url ?? null,
            email: settings.state.data.email,
          },
        }
      : state.status === 'loading' || settings.state.status === 'loading'
        ? { status: 'loading' }
        : { status: 'error', message: t('venueSetup.checklist.loadFailed') };
  return (
    <SetupFrame
      state={frame}
      retry={() => {
        void reload();
        void settings.reload();
      }}>
      {(setup) => (
        <ContactForm
          initial={setup}
          onSave={(phone, website, review, email) => saveVenueContact(venueId, phone, website, review, email)}
        />
      )}
    </SetupFrame>
  );
}

export function ContactForm({
  initial,
  onSave,
}: {
  initial: VenueContact;
  onSave: (
    phone: string,
    website: string,
    googleReviewUrl: string,
    email: string,
  ) => Promise<{ saved: VenueContact | null; error: string | null; field?: 'google_review_url' | 'email' }>;
}) {
  const { t } = useTranslation();
  const [phone, setPhone] = useState(initial.phone ?? '');
  const [website, setWebsite] = useState(initial.website ?? '');
  const [review, setReview] = useState(initial.google_review_url ?? '');
  const [email, setEmail] = useState(initial.email ?? '');
  // N3 (Panos, 5 December): a link that isn't Google's, as one line under its field.
  const [reviewError, setReviewError] = useState<string | null>(null);
  // N1: an email that isn't one, the same way.
  const [emailError, setEmailError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: 'info' | 'danger'; message: string } | null>(null);

  async function save() {
    if (busy) return;
    setBusy(true);
    setResult(null);
    setReviewError(null);
    setEmailError(null);
    const { saved, error, field } = await onSave(phone, website, review, email);
    setBusy(false);
    if (saved) {
      setPhone(saved.phone ?? '');
      setWebsite(saved.website ?? '');
      setReview(saved.google_review_url ?? '');
      setEmail(saved.email ?? '');
      setResult({ tone: 'info', message: t('venueSetup.contact.saved') });
    } else if (field === 'google_review_url' && error) {
      setReviewError(error);
    } else if (field === 'email' && error) {
      setEmailError(error);
    } else {
      setResult({ tone: 'danger', message: error ?? t('venueToday.errors.generic') });
    }
  }

  return (
    <>
      <SectionHeader title={t('venueToday.dashboard.setup.contact')} />
      <TextField
        testID="venue-contact-phone"
        label={t('venueSetup.contact.phone')}
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        autoComplete="tel"
      />
      <TextField
        testID="venue-contact-website"
        label={t('venueSetup.contact.website')}
        value={website}
        onChangeText={setWebsite}
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
      />
      <TextField
        testID="venue-contact-google-review"
        label={t('venueSetup.contact.reviewLink')}
        value={review}
        onChangeText={(text) => {
          setReview(text);
          setReviewError(null);
        }}
        error={reviewError ?? undefined}
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
      />
      <TextField
        testID="contact-email"
        label={t('venueSetup.contact.email')}
        value={email}
        onChangeText={(text) => {
          setEmail(text);
          setEmailError(null);
        }}
        error={emailError ?? undefined}
        keyboardType="email-address"
        autoComplete="email"
        autoCapitalize="none"
        autoCorrect={false}
      />
      {result ? <Banner tone={result.tone} message={result.message} /> : null}
      <Button testID="venue-contact-save" label={t('venueSetup.contact.save')} loading={busy} onPress={save} />
    </>
  );
}
