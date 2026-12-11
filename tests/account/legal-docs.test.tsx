// The privacy policy and terms for launch: the privacy policy covers the
// camera, photos, match records, venues and venue-offered players; the
// contact email is support@futty.app; and both screens show Greek on a phone
// set to Greek. tests/site/site-matches-app.test.tsx checks the website says
// the same.
import './mocks';

import { render, screen } from '@testing-library/react-native';

import PrivacyPolicyScreen from '@/app/account/privacy-policy';
import TermsOfUseScreen from '@/app/account/terms';
import { CONTACT_EMAIL } from '@/lib/contact';

let mockLanguage: 'en' | 'el' = 'en';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/language', () => ({ deviceLanguage: () => mockLanguage }));
jest.mock('@/lib/use-rules', () => {
  const { SPEC_RULES: rules } = jest.requireActual<typeof import('@/lib/rules.fixtures')>('@/lib/rules.fixtures');
  return { useRules: () => ({ state: { status: 'ready', rules }, reload: jest.fn() }) };
});

const headings = () => screen.getAllByRole('header').map((h) => [h.props.children].flat().join(''));

beforeEach(() => {
  mockLanguage = 'en';
});

describe('Privacy policy screen', () => {
  it('covers the camera, photos, match records, venues and venue-offered players', async () => {
    await render(<PrivacyPolicyScreen />);
    expect(headings()).toHaveLength(20);
    expect(headings()).toEqual(
      expect.arrayContaining(['Camera', 'Photos', 'Match records', 'What venues see', 'Players offered by a venue', 'Calendar', 'Age and young players', 'Messages and friends', 'Futty AI']),
    );
    expect(screen.getByText(/The picture is read on your phone to find the code and is never saved or sent/)).toBeTruthy();
    expect(screen.getByText(/Futty never reads players' photo libraries\./)).toBeTruthy();
    expect(screen.getByText('A venue never sees your bookings, payments, debts or no-shows at another venue.')).toBeTruthy();
    expect(screen.getByText(/Staff type only that player's first name\./)).toBeTruthy();
  });

  it('keeps the AI chat, payment record and deleted-player disclosures', async () => {
    await render(<PrivacyPolicyScreen />);
    // S13A: chats and photos, who processes them, and the 7 days.
    expect(screen.getByText(/Futty AI \(Tina\) chats: your questions, any photos you attach and the answers/)).toBeTruthy();
    expect(screen.getByText(/sent only to Futty and to Anthropic, the AI provider that writes the answers/)).toBeTruthy();
    expect(screen.getByText(/deleted automatically 7 days after the last message, and straight away if you delete your account/)).toBeTruthy();
    expect(screen.getByText(/We keep a record of what you paid for, how much, and its status \(held, charged, refunded\)\./)).toBeTruthy();
    expect(screen.getByText(/stay in league tables under "Former player" so other teams' records stay accurate/)).toBeTruthy();
  });

  it("S7b: Panos's wording of 28 November: the check of posts (Anthropic, Google Cloud Vision) and the 12-month log", async () => {
    await render(<PrivacyPolicyScreen />);
    expect(
      screen.getByText(
        'Posts and comments: what you write is checked by an automated service (Anthropic), and photos by Google Cloud Vision, before they are published.',
      ),
    ).toBeTruthy();
    expect(screen.getByText(/Anthropic \(processes Futty AI chat messages and photos to generate answers, and checks posts and comments before they are published\), Google \(Cloud Vision checks photos in posts before they are published\) and Meta/)).toBeTruthy();
    expect(
      screen.getByText(
        'If you delete your account, we keep the record of moderation decisions about you, without the content of your posts, for 12 months, then delete it.',
      ),
    ).toBeTruthy();
    mockLanguage = 'el';
    await render(<PrivacyPolicyScreen />);
    expect(
      screen.getByText(
        'Δημοσιεύσεις και σχόλια: ό,τι γράφετε ελέγχεται από αυτόματη υπηρεσία (Anthropic) και οι φωτογραφίες από το Google Cloud Vision πριν δημοσιευτούν.',
      ),
    ).toBeTruthy();
    expect(screen.getByText(/Google \(το Cloud Vision ελέγχει τις φωτογραφίες στις δημοσιεύσεις πριν δημοσιευτούν\) και Meta/)).toBeTruthy();
    expect(
      screen.getByText(
        'Αν διαγράψετε τον λογαριασμό σας, κρατάμε το αρχείο των αποφάσεων εποπτείας που σας αφορούν, χωρίς το περιεχόμενο των δημοσιεύσεών σας, για 12 μήνες και μετά το διαγράφουμε.',
      ),
    ).toBeTruthy();
  });

  it('S17: one line on location: only for Around me, rounded, never sent or kept', async () => {
    await render(<PrivacyPolicyScreen />);
    expect(
      screen.getByText(
        'Location (optional): only when you tap "Around me", rounded to about 1 km, to sort venues by distance on your phone. It is never sent to us or kept.',
      ),
    ).toBeTruthy();
    mockLanguage = 'el';
    await render(<PrivacyPolicyScreen />);
    expect(screen.getByText(/^Τοποθεσία \(προαιρετικά\): μόνο όταν πατάτε «Around me»/)).toBeTruthy();
  });

  it('is in Greek on a phone set to Greek, with the same sections', async () => {
    mockLanguage = 'el';
    await render(<PrivacyPolicyScreen />);
    expect(screen.getByText('Τελευταία ενημέρωση: Δεκέμβριος 2026')).toBeTruthy();
    expect(headings()).toHaveLength(20); // as many sections as the English
    expect(headings()).toEqual(expect.arrayContaining(['Κάμερα', 'Στοιχεία αγώνων', 'Επικοινωνία', 'Ηλικία και νεαροί παίκτες', 'Μηνύματα και φίλοι', 'Futty AI']));
    expect(screen.queryByText('Camera')).toBeNull();
    // Tina (Panos, 11 December): named once, at the first mention.
    expect(screen.getByText(/Futty AI \(Τίνα\): οι ερωτήσεις σας/)).toBeTruthy();
    expect(screen.queryAllByText(/Τίνα/)).toHaveLength(1);
    expect(screen.getByText(CONTACT_EMAIL)).toBeTruthy();
  });
});

describe('Privacy policy brought up to date (Panos, 11 December)', () => {
  it('Premium has no team plan, and bookings, La Rouleta and menu orders are paid by card through Stripe', async () => {
    await render(<PrivacyPolicyScreen />);
    expect(screen.getByText('Last updated: December 2026')).toBeTruthy();
    expect(screen.queryByText(/personal and team/)).toBeNull();
    expect(
      screen.getByText(
        /^Futty Premium is bought through Apple's App Store\. Pitch bookings, La Rouleta and food and drink orders from a venue's menu are paid by card through Stripe\. In both cases/,
      ),
    ).toBeTruthy();
    mockLanguage = 'el';
    await render(<PrivacyPolicyScreen />);
    expect(screen.queryByText(/προσωπικό και ομάδας/)).toBeNull();
    expect(
      screen.getByText(
        /^Το Futty Premium αγοράζεται μέσω του App Store της Apple\. Οι κρατήσεις γηπέδων, τα La Rouleta και οι παραγγελίες φαγητού και ποτού από το μενού ενός γηπέδου πληρώνονται με κάρτα μέσω της Stripe\. Και στις δύο/,
      ),
    ).toBeTruthy();
  });

  it('venues see your orders there, awards lists show Premium, and the language is on your profile', async () => {
    await render(<PrivacyPolicyScreen />);
    expect(screen.getByText('your food and drink orders at that venue;')).toBeTruthy();
    expect(
      screen.getByText(
        'Awards lists (the Golden Boot, and Player and Team of the tournament or season) are seen by everyone signed in, and show whether each player has Premium: a player without it is marked "No Premium".',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Language: your choice in Settings is kept on your phone only. The language the app uses is saved on your profile, so emails and notifications come in that language.',
      ),
    ).toBeTruthy();
    mockLanguage = 'el';
    await render(<PrivacyPolicyScreen />);
    expect(screen.getByText('τις παραγγελίες φαγητού και ποτού σας σε αυτό το γήπεδο·')).toBeTruthy();
    expect(
      screen.getByText(
        'Τις λίστες των βραβείων (Χρυσό παπούτσι, Αστέρι και Ομάδα του τουρνουά ή της σεζόν) τις βλέπουν όλοι οι συνδεδεμένοι χρήστες, και δείχνουν αν κάθε μέλος έχει Premium: όποιο δεν έχει σημειώνεται «Χωρίς Premium».',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Γλώσσα: η επιλογή σας στις Ρυθμίσεις κρατιέται μόνο στο κινητό σας. Η γλώσσα που χρησιμοποιεί η εφαρμογή αποθηκεύεται στο προφίλ σας, ώστε τα email και οι ειδοποιήσεις να έρχονται σε αυτή τη γλώσσα.',
      ),
    ).toBeTruthy();
  });
});

describe('Contact email', () => {
  it('is support@futty.app', async () => {
    expect(CONTACT_EMAIL).toBe('support@futty.app');
    await render(<PrivacyPolicyScreen />);
    expect(screen.getByText('support@futty.app')).toBeTruthy();
  });
});

describe('Terms of use screen', () => {
  it('is in English on a phone set to English', async () => {
    await render(<TermsOfUseScreen />);
    expect(screen.getByText('Last updated: December 2026')).toBeTruthy();
    expect(screen.getByText('No-shows')).toBeTruthy();
    expect(screen.getByText('Money you owe')).toBeTruthy();
    expect(screen.getByText('support@futty.app')).toBeTruthy();
  });

  it('is in Greek on a phone set to Greek, with the rules’ numbers', async () => {
    mockLanguage = 'el';
    await render(<TermsOfUseScreen />);
    expect(screen.getByText('Τελευταία ενημέρωση: Δεκέμβριος 2026')).toBeTruthy();
    expect(screen.getByText('Μη εμφάνιση')).toBeTruthy();
    expect(screen.getByText('Χρήματα που οφείλετε')).toBeTruthy();
    expect(screen.getByText('Επικοινωνία')).toBeTruthy();
    expect(screen.getByText(/Η πίστωση λήγει 12 μήνες/)).toBeTruthy();
    expect(screen.queryByText('Money you owe')).toBeNull();
    expect(screen.getByText('support@futty.app')).toBeTruthy();
  });
});
