// N4b-3a: the Community and posts lib lines on a Greek phone, read when they
// are called (never frozen when a file is imported), and English word for
// word after switching back. English is pinned by each file's own tests.
import { i18n } from '@/lib/i18n';
import {
  postSubtitle,
  resultSubtitle,
  scoreLabel,
  scoreText,
  spotsLabel,
  timeAgo,
} from '@/lib/community-feed';
import { CHILD_SAFETY, GUIDELINES, SAFETY_EMAIL, TERMS_CHILD_SAFETY_EL, TERMS_POSTS_EL } from '@/lib/posts/guidelines';
import { postInviteErrorMessage } from '@/lib/posts/post-invites';
import { AUDIENCE_LABEL, FLAG_CATEGORY_WORDS, agreeGuidelines, postErrorMessage, postUnavailable } from '@/lib/posts/posts';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));

const NOW = new Date('2026-12-08T12:00:00Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
const MIN = 60_000;

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('Greek', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('el');
  });

  it('time since a post: the inbox’s short Greek units (N4b-2)', () => {
    expect(timeAgo(ago(10_000), NOW)).toBe('τώρα');
    expect(timeAgo(ago(5 * MIN), NOW)).toBe('5 λ');
    expect(timeAgo(ago(2 * 60 * MIN), NOW)).toBe('2 ώ');
    expect(timeAgo(ago(26 * 60 * MIN), NOW)).toBe('1 ημ');
    expect(timeAgo(ago(15 * 24 * 60 * MIN), NOW)).toBe('2 εβδ');
  });

  it('spots, subtitles and the score words', () => {
    expect(spotsLabel(1)).toBe('1 θέση');
    expect(spotsLabel(4)).toBe('4 θέσεις');
    expect(spotsLabel(null)).toBeNull();
    expect(postSubtitle({ post_type: 'players', sort_at: ago(4 * 60 * MIN) }, NOW)).toBe('Ψάχνει παίκτες · 4 ώ');
    expect(postSubtitle({ post_type: 'opposition', sort_at: ago(4 * 60 * MIN) }, NOW)).toBe('Ψάχνει αντίπαλο · 4 ώ');
    expect(resultSubtitle({ sort_at: ago(7 * 24 * 60 * MIN) }, NOW)).toBe('Αποτέλεσμα αγώνα · 1 εβδ');
    const forfeit = { side_a_label: 'Kato', side_b_label: 'Lions', side_a_score: null, side_b_score: null, forfeit_side: 'a' as const };
    expect(scoreText(forfeit)).toBe('Άνευ αγώνα');
    expect(scoreLabel(forfeit)).toBe('Lions: νίκη άνευ αγώνα');
  });

  it('who can see a post', () => {
    expect({ ...AUDIENCE_LABEL }).toEqual({ everyone: 'Όλοι', followers: 'Ακόλουθοι', city: 'Η πόλη μου' });
  });

  it('a refused post or comment: one Greek line, the category in Greek', () => {
    expect(postErrorMessage('text_flagged', 'spam')).toBe('Αυτή η ανάρτηση δεν μπορεί να δημοσιευτεί: μοιάζει με spam');
    expect(postErrorMessage('text_flagged', 'threat', 'comment')).toBe('Αυτό το σχόλιο δεν μπορεί να δημοσιευτεί: μοιάζει με απειλή');
    expect(postErrorMessage('text_flagged', 'other', 'comment')).toBe('Αυτό το σχόλιο δεν μπορεί να δημοσιευτεί.');
    expect(FLAG_CATEGORY_WORDS.harassment).toBe('παρενόχληση');
    expect(postErrorMessage('daily_limit')).toBe('Έφτασες το όριο αναρτήσεων για σήμερα. Δοκίμασε ξανά αύριο.');
    expect(postErrorMessage('body_too_long')).toBe('Έως 1000 χαρακτήρες.');
    expect(postErrorMessage('comment_length')).toBe('Τα σχόλια έχουν από 1 έως 500 χαρακτήρες.');
    expect(postErrorMessage('not_found')).toBe('Αυτή η ανάρτηση δεν είναι διαθέσιμη.');
    expect(postErrorMessage('xyz')).toBe('Κάτι πήγε στραβά. Δοκίμασε ξανά.');
    expect(postUnavailable()).toBe('Αυτή η ανάρτηση δεν είναι διαθέσιμη.');
  });

  it('every refusal code has a Greek line with no English left', () => {
    const codes = [
      'photo_flagged', 'check_unavailable', 'daily_limit', 'account_suspended', 'account_banned',
      'date_of_birth_required', 'too_young', 'guidelines_required', 'posts_disabled', 'post_not_found',
      'community_mismatch', 'followers_only', 'audience_not_allowed', 'invalid_audience', 'city_required',
      'match_not_shareable', 'post_empty', 'body_too_long', 'comment_length', 'photo_missing', 'invalid_photos',
      'upload_failed', 'minor_photos_refused', 'not_yours', 'cannot_report_self',
    ];
    for (const code of codes) expect(postErrorMessage(code)).toMatch(/^[^A-Za-z]*(Futty[^A-Za-z]*)?$/);
  });

  it('saving the guidelines agreement', async () => {
    mockRpc.mockResolvedValueOnce({ error: { message: 'x' } });
    await expect(agreeGuidelines()).resolves.toEqual({ error: 'Δεν αποθηκεύτηκε. Δοκίμασε ξανά.' });
  });

  it('a refused post invite', () => {
    expect(postInviteErrorMessage('not_friends')).toBe('Δεν είστε πια φίλοι.');
    expect(postInviteErrorMessage('post_not_found')).toBe('Αυτή η ανάρτηση δεν υπάρχει πια.');
    expect(postInviteErrorMessage('anything')).toBe('Η πρόσκληση δεν στάλθηκε. Δοκίμασε ξανά.');
  });

  it('the guidelines in Greek; the child-safety lines match the Terms where they say the same', () => {
    expect(GUIDELINES.map((s) => s.heading)).toEqual([
      'Σεβασμός',
      'Καθαρό περιεχόμενο',
      'Σεβασμός ιδιωτικότητας',
      'Κάτω των 18',
      'Ασφάλεια παιδιών',
      'Παραβάσεις',
    ]);
    expect(GUIDELINES).toContain(CHILD_SAFETY);
    expect(CHILD_SAFETY.heading).toBe(TERMS_CHILD_SAFETY_EL.heading);
    // "We act on every report within 24 hours." is the Terms' own Greek sentence.
    expect(CHILD_SAFETY.points[2]).toBe('Εξετάζουμε κάθε αναφορά μέσα σε 24 ώρες.');
    expect(TERMS_POSTS_EL.bullets.join(' ')).toContain(CHILD_SAFETY.points[2]);
    expect(CHILD_SAFETY.points.join(' ')).toContain(SAFETY_EMAIL);
    expect(GUIDELINES.at(-1)?.points[1]).toBe(`Για ένσταση, στείλε email στο ${SAFETY_EMAIL}.`);
    for (const s of GUIDELINES) {
      expect(s.heading).not.toMatch(/[A-Za-z]/);
      for (const p of s.points) expect(p.replace(SAFETY_EMAIL, '').replace(/spam|email/g, '')).not.toMatch(/[A-Za-z]/);
    }
  });
});

describe('a live switch, without reloading any file', () => {
  it('English, then Greek, then English again', async () => {
    expect(spotsLabel(2)).toBe('2 spots');
    expect(AUDIENCE_LABEL.city).toBe('My city');
    expect(CHILD_SAFETY.heading).toBe('Child safety');
    expect(GUIDELINES[0].points[1]).toBe('Argue about football, not about people.');
    expect(postErrorMessage('text_flagged', 'sexual')).toBe("This post can't be published: it looks like sexual content");

    await i18n.changeLanguage('el');
    expect(spotsLabel(2)).toBe('2 θέσεις');
    expect(AUDIENCE_LABEL.city).toBe('Η πόλη μου');
    expect(CHILD_SAFETY.heading).toBe('Ασφάλεια παιδιών');
    expect(timeAgo(ago(30_000), NOW)).toBe('τώρα');

    await i18n.changeLanguage('en');
    expect(timeAgo(ago(30_000), NOW)).toBe('now');
    expect(timeAgo(ago(3 * MIN), NOW)).toBe('3 min');
    expect(CHILD_SAFETY.points).toEqual([
      'Zero tolerance for child sexual abuse or exploitation.',
      `Report it in the app or email ${SAFETY_EMAIL}.`,
      'We act on every report within 24 hours.',
    ]);
    expect(postUnavailable()).toBe("This post isn't available.");
    expect(postInviteErrorMessage('not_author')).toBe('Only the author can invite.');
  });
});
