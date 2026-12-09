// The venue's phone and website (S5), behind Call and Website on its page,
// its Google review link (N3), offered to players after they rate a game,
// and its contact email (N1), where the Monday report goes. The switch that
// turns that email off is on the Insights screen only (decision 7, Panos,
// 6 December; one switch, Anghelo's call). Staff of that venue only; the
// server checks the caller and every value (set_venue_contact). Blank clears
// a field. The email is read from venue_weekly_email_settings, never from the
// public venue page.
//
// N4c-2a: under the email, the language the Monday email is written in
// (decision 4, Panos, 8 December: Greek by default), for that venue's staff
// only; set_venue_email_language checks the caller. It saves on tap
// (Dimitris, 9 December), not with Save contact, and its two options read
// «Ελληνικά» and "English" in every language (Dimitris, 9 December).
import { useRef, useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, SectionHeader, SegmentedControl, Text, TextField } from '@/components/ui';
import { SetupFrame, type FrameState } from '@/components/venue/setup-parts';
import { space } from '@/constants/futty-theme';
import { useLoad } from '@/lib/booking-search';
import { t, useTranslation } from '@/lib/i18n';
import {
  fetchWeeklyEmailSettings,
  saveVenueContact,
  setEmailLanguage,
  type EmailLanguage,
  type VenueContact,
} from '@/lib/venue-contact';
import { useVenuePage } from '@/lib/use-venue-page';
import { makeStyles } from '@/lib/theme';

export function ContactView({ venueId }: { venueId: string }) {
  const { state, reload } = useVenuePage(venueId);
  const settings = useLoad(`weekly-email|${venueId}`, () => fetchWeeklyEmailSettings(venueId));
  const frame: FrameState<VenueContact & { email_language: EmailLanguage }> =
    state.status === 'ready' && settings.state.status === 'ready'
      ? {
          status: 'ready',
          setup: {
            phone: state.data.venue.phone,
            website: state.data.venue.website,
            google_review_url: state.data.venue.google_review_url ?? null,
            email: settings.state.data.email,
            email_language: settings.state.data.email_language,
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
          language={{
            initial: setup.email_language,
            onChange: (language) => setEmailLanguage(venueId, language),
          }}
        />
      )}
    </SetupFrame>
  );
}

export function ContactForm({
  initial,
  onSave,
  language,
}: {
  initial: VenueContact;
  /** N4c-2a: the Monday email's language, saved on tap. */
  language?: EmailLanguageProps;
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
      {language ? <EmailLanguageSetting initial={language.initial} onChange={language.onChange} /> : null}
      {result ? <Banner tone={result.tone} message={result.message} /> : null}
      <Button testID="venue-contact-save" label={t('venueSetup.contact.save')} loading={busy} onPress={save} />
    </>
  );
}

type EmailLanguageProps = {
  initial: EmailLanguage;
  /** Saves the choice; returns the refusal in words, or null. */
  onChange: (language: EmailLanguage) => Promise<string | null>;
};

/**
 * N4c-2a: Greek or English, for the Monday email. The choice shows at once
 * and is saved; a refusal puts the last saved choice back with one line.
 */
export function EmailLanguageSetting({ initial, onChange }: EmailLanguageProps) {
  const { t } = useTranslation();
  const styles = useStyles();
  const [value, setValue] = useState<EmailLanguage>(initial);
  const [error, setError] = useState<string | null>(null);
  const saving = useRef(false);

  async function choose(next: EmailLanguage) {
    if (saving.current) return;
    saving.current = true;
    const before = value;
    setValue(next);
    setError(null);
    const refusal = await onChange(next);
    saving.current = false;
    if (refusal) {
      setValue(before);
      setError(refusal);
    }
  }

  return (
    <View style={styles.setting}>
      <Text variant="callout">{t('venueSetup.contact.emailLanguage')}</Text>
      <SegmentedControl<EmailLanguage>
        accessibilityLabel={t('venueSetup.contact.emailLanguage')}
        value={value}
        onChange={(next) => void choose(next)}
        options={[
          { value: 'el', label: t('venueSetup.contact.languages.el'), testID: 'contact-email-language-el' },
          { value: 'en', label: t('venueSetup.contact.languages.en'), testID: 'contact-email-language-en' },
        ]}
      />
      {error ? (
        <Text variant="caption" tone="danger">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  setting: { gap: space.xs },
}));
