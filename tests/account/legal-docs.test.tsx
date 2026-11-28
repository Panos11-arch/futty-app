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
    expect(screen.getByText(/Futty AI chats: your questions, any photos you attach and the answers/)).toBeTruthy();
    expect(screen.getByText(/sent only to Futty and to Anthropic, the AI provider that writes the answers/)).toBeTruthy();
    expect(screen.getByText(/deleted automatically 7 days after the last message, and straight away if you delete your account/)).toBeTruthy();
    expect(screen.getByText(/We keep a record of what you paid for, how much, and its status \(held, charged, refunded\)\./)).toBeTruthy();
    expect(screen.getByText(/stay in league tables under "Deleted player" so other teams' records stay accurate/)).toBeTruthy();
  });

  it('S7b: one line on the automatic check of posts and comments (Anthropic)', async () => {
    await render(<PrivacyPolicyScreen />);
    expect(screen.getByText('Posts and comments: what you write is checked by an automated service (Anthropic) before it is published.')).toBeTruthy();
    expect(screen.getByText(/Anthropic \(processes Futty AI chat messages and photos to generate answers, and checks posts and comments before they are published\)/)).toBeTruthy();
    mockLanguage = 'el';
    await render(<PrivacyPolicyScreen />);
    expect(screen.getByText('Δημοσιεύσεις και σχόλια: ό,τι γράφετε ελέγχεται από αυτόματη υπηρεσία (Anthropic) πριν δημοσιευτεί.')).toBeTruthy();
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
    expect(screen.getByText('Τελευταία ενημέρωση: Νοέμβριος 2026')).toBeTruthy();
    expect(headings()).toHaveLength(20); // as many sections as the English
    expect(headings()).toEqual(expect.arrayContaining(['Κάμερα', 'Στοιχεία αγώνων', 'Επικοινωνία', 'Ηλικία και νεαροί παίκτες', 'Μηνύματα και φίλοι', 'Futty AI']));
    expect(screen.queryByText('Camera')).toBeNull();
    expect(screen.getByText(CONTACT_EMAIL)).toBeTruthy();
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
    expect(screen.getByText('Last updated: November 2026')).toBeTruthy();
    expect(screen.getByText('No-shows')).toBeTruthy();
    expect(screen.getByText('Money you owe')).toBeTruthy();
    expect(screen.getByText('support@futty.app')).toBeTruthy();
  });

  it('is in Greek on a phone set to Greek, with the rules’ numbers', async () => {
    mockLanguage = 'el';
    await render(<TermsOfUseScreen />);
    expect(screen.getByText('Τελευταία ενημέρωση: Νοέμβριος 2026')).toBeTruthy();
    expect(screen.getByText('Μη εμφάνιση')).toBeTruthy();
    expect(screen.getByText('Χρήματα που οφείλετε')).toBeTruthy();
    expect(screen.getByText('Επικοινωνία')).toBeTruthy();
    expect(screen.getByText(/Η πίστωση λήγει 12 μήνες/)).toBeTruthy();
    expect(screen.queryByText('Money you owe')).toBeNull();
    expect(screen.getByText('support@futty.app')).toBeTruthy();
  });
});
