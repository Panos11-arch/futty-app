// GLOSSARY guard. lib/i18n/greek-glossary.json is the single source for the
// Greek words Anghelo and Claude check in every PR. This test fails CI when:
//   (a) an el.json value holds a banned form (outside its exceptions),
//   (b) an en.json value equals a glossary term's English exactly but its
//       el.json value isn't the glossary's Greek,
//   (c) an en.json value starts with "Couldn't load" and the Greek doesn't
//       start with «Δεν ήταν δυνατή η φόρτωση»,
//   (d) any key breaks (a) to (c) that isn't in KNOWN below.
// KNOWN can only shrink: every entry must be in BASELINE_9_DECEMBER, and an
// entry whose key no longer breaks its rule fails until it is removed.
import el from '@/lib/i18n/el.json';
import en from '@/lib/i18n/en.json';
import glossary from '@/lib/i18n/greek-glossary.json';

type Tree = { [key: string]: string | Tree };
type Words = Record<string, string>;
type Rule = 'banned' | 'term' | 'loadError';
type Break = { key: string; rule: Rule; detail: string };

type Term = {
  en: string[];
  el: string;
  appliesTo: string;
  decidedBy: string;
  date: string;
  note: string;
  otherMeanings?: Record<string, string>;
  slotForms?: Record<string, string>;
};
type Banned = {
  form: string;
  match: string;
  stem?: boolean;
  why: string;
  exceptions: string[];
  decidedBy: string;
  date: string;
};
type Pattern = { name: string; enTrigger: string; el: string; note: string; decidedBy: string; date: string; guarded: boolean };
type Glossary = { note: string; terms: Term[]; patterns: Pattern[]; banned: Banned[] };

function flatten(tree: Tree, prefix = ''): Words {
  return Object.entries(tree).reduce<Words>((all, [key, value]) => {
    const full = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string' ? { ...all, [full]: value } : { ...all, ...flatten(value, full) };
  }, {});
}

const EN = flatten(en as Tree);
const EL = flatten(el as Tree);
const GLOSSARY = glossary as Glossary;

/** A banned form as a whole word (a stem only needs a word start), any case. */
function bannedRegExp(b: Banned): RegExp {
  const end = b.stem ? '' : '(?!\\p{L})';
  return new RegExp(`(?<!\\p{L})(?:${b.match})${end}`, 'iu');
}

const LOAD_ERROR_EN = /^(Couldn['’]t load|Could not load)/;
const LOAD_ERROR_EL = 'Δεν ήταν δυνατή η φόρτωση';
const fold = (text: string) => text.trim().toLocaleLowerCase('el-GR');

export function findBreaks(enWords: Words, elWords: Words, g: Glossary): Break[] {
  const breaks: Break[] = [];
  const banned = g.banned.map((b) => ({ b, re: bannedRegExp(b) }));
  for (const [key, greek] of Object.entries(elWords)) {
    for (const { b, re } of banned) {
      if (re.test(greek)) breaks.push({ key, rule: 'banned', detail: b.form });
    }
  }
  for (const [key, english] of Object.entries(enWords)) {
    const greek = elWords[key] ?? '';
    for (const term of g.terms) {
      if (!term.en.includes(english) || term.otherMeanings?.[key]) continue;
      const allowed = [term.el, term.slotForms?.[key]].filter((x): x is string => !!x).map(fold);
      if (!allowed.includes(fold(greek))) breaks.push({ key, rule: 'term', detail: term.el });
    }
    if (LOAD_ERROR_EN.test(english) && !greek.startsWith(LOAD_ERROR_EL)) {
      breaks.push({ key, rule: 'loadError', detail: LOAD_ERROR_EL });
    }
  }
  return breaks;
}

const id = (b: { key: string; rule: Rule }) => `${b.key} ${b.rule}`;

// The keys on master on 9 December that break a rule. Never add to this list:
// fix the Greek instead. Remove each line once its key is fixed.
const BASELINE_9_DECEMBER: readonly string[] = Object.freeze([
  'notificationSettings.loadFailed banned',
  'notificationSettings.loadFailed loadError',
  'whatsapp.loadFailed banned',
  'whatsapp.loadFailed loadError',
  'venueReviews.loadError banned',
  'venueReviews.loadError loadError',
  'nav.savedSearches.loadFailed banned',
  'nav.savedSearches.loadFailed loadError',
  'nav.savedSearches.placesFailed banned',
  'nav.savedSearches.placesFailed loadError',
  'nav.card.loadFailed banned',
  'account.docs.terms.error banned',
  'efek.loadFailed loadError',
  'efek.teamLoadFailed loadError',
  'cancel.venue.loadFailed loadError',
  'cancel.cash.loadFailed loadError',
  'notifications.types.motm_vote_open banned',
  'inbox.types.tournament_sub_dropped banned',
  'help.faq.deleteA banned',
  'efek.rulesCaptain banned',
  'games.dream.yours term',
  'games.dream.owners term',
  'games.dream.formatTeam term',
]);

const CLEAN_1 = 'CLEAN-1 (right after GLOSSARY)';
const FMT = 'FMT (with its format helper)';

/** Keys on master that break a rule, each with the step that fixes it. */
export const KNOWN: readonly { key: string; rule: Rule; fixedBy: string }[] = [
  // «δεν φόρτωσαν» and not «Δεν ήταν δυνατή η φόρτωση …».
  { key: 'notificationSettings.loadFailed', rule: 'banned', fixedBy: CLEAN_1 },
  { key: 'notificationSettings.loadFailed', rule: 'loadError', fixedBy: CLEAN_1 },
  { key: 'whatsapp.loadFailed', rule: 'banned', fixedBy: CLEAN_1 },
  { key: 'whatsapp.loadFailed', rule: 'loadError', fixedBy: CLEAN_1 },
  { key: 'venueReviews.loadError', rule: 'banned', fixedBy: CLEAN_1 },
  { key: 'venueReviews.loadError', rule: 'loadError', fixedBy: CLEAN_1 },
  { key: 'nav.savedSearches.loadFailed', rule: 'banned', fixedBy: CLEAN_1 },
  { key: 'nav.savedSearches.loadFailed', rule: 'loadError', fixedBy: CLEAN_1 },
  { key: 'nav.savedSearches.placesFailed', rule: 'banned', fixedBy: CLEAN_1 },
  { key: 'nav.savedSearches.placesFailed', rule: 'loadError', fixedBy: CLEAN_1 },
  { key: 'nav.card.loadFailed', rule: 'banned', fixedBy: CLEAN_1 },
  // Keeps the Terms screen's formal voice («… Δοκιμάστε ξανά.»). Panos's review.
  { key: 'account.docs.terms.error', rule: 'banned', fixedBy: CLEAN_1 },
  // «Δεν φορτώθηκε …» and not «Δεν ήταν δυνατή η φόρτωση …».
  { key: 'efek.loadFailed', rule: 'loadError', fixedBy: CLEAN_1 },
  { key: 'efek.teamLoadFailed', rule: 'loadError', fixedBy: CLEAN_1 },
  // cancel.*: Panos's review.
  { key: 'cancel.venue.loadFailed', rule: 'loadError', fixedBy: CLEAN_1 },
  { key: 'cancel.cash.loadFailed', rule: 'loadError', fixedBy: CLEAN_1 },
  // «παίκτη του αγώνα»: Man of the match is «αστέρι του αγώνα».
  { key: 'notifications.types.motm_vote_open', rule: 'banned', fixedBy: CLEAN_1 },
  // A bare «αναπληρωματικός» without «/ή».
  { key: 'inbox.types.tournament_sub_dropped', rule: 'banned', fixedBy: CLEAN_1 },
  // «λιγκών»: League is «Πρωτάθλημα».
  { key: 'help.faq.deleteA', rule: 'banned', fixedBy: CLEAN_1 },
  // «εσύ, ο αρχηγός» about the reader.
  { key: 'efek.rulesCaptain', rule: 'banned', fixedBy: CLEAN_1 },
  // «… {format} παικτών» is right until FMT shows {format} as «5x5».
  { key: 'games.dream.yours', rule: 'term', fixedBy: FMT },
  { key: 'games.dream.owners', rule: 'term', fixedBy: FMT },
  { key: 'games.dream.formatTeam', rule: 'term', fixedBy: FMT },
];

const sorted = (ids: string[]) => [...new Set(ids)].sort();

describe('Greek glossary', () => {
  it('every entry says what it is, who decided and when', () => {
    expect(GLOSSARY.note).toBeTruthy();
    for (const t of GLOSSARY.terms) {
      expect([t.en.length > 0, !!t.el, !!t.appliesTo, !!t.decidedBy, !!t.date, !!t.note]).toEqual([
        true, true, true, true, true, true,
      ]);
      for (const reason of Object.values(t.otherMeanings ?? {})) expect(reason).toBeTruthy();
    }
    for (const p of GLOSSARY.patterns) {
      expect([!!p.name, !!p.el, !!p.note, !!p.decidedBy, !!p.date]).toEqual([true, true, true, true, true]);
    }
    for (const b of GLOSSARY.banned) {
      expect([!!b.form, !!b.match, !!b.why, Array.isArray(b.exceptions), !!b.decidedBy, !!b.date]).toEqual([
        true, true, true, true, true, true,
      ]);
      expect(() => bannedRegExp(b)).not.toThrow();
    }
  });

  it('gives each English word one Greek only', () => {
    const all = GLOSSARY.terms.flatMap((t) => t.en);
    expect(all.length).toBe(new Set(all).size);
  });

  it('names only keys that exist as other meanings and slot forms', () => {
    for (const t of GLOSSARY.terms) {
      for (const key of [...Object.keys(t.otherMeanings ?? {}), ...Object.keys(t.slotForms ?? {})]) {
        expect({ key, inEn: key in EN }).toEqual({ key, inEn: true });
      }
    }
  });

  it('finds no break on master outside the known list (d)', () => {
    expect(sorted(findBreaks(EN, EL, GLOSSARY).map(id))).toEqual(sorted(KNOWN.map(id)));
  });

  it('known list can only shrink', () => {
    const extra = KNOWN.map(id).filter((k) => !BASELINE_9_DECEMBER.includes(k));
    expect(extra).toEqual([]);
    expect(KNOWN.map(id).length).toBe(new Set(KNOWN.map(id)).size);
    for (const k of KNOWN) expect(k.fixedBy).toBeTruthy();
  });
});

describe('Greek glossary guard on fixtures', () => {
  const breaksOf = (enWords: Words, elWords: Words) => findBreaks(enWords, elWords, GLOSSARY).map(id);
  const greekOnly = (greek: string) => breaksOf({ k: 'x' }, { k: greek });

  it.each([
    ['«χώρος» for venue', 'Ο χώρος είναι κλειστός.'],
    ['«χώρου»', 'Η διαχείριση του χώρου.'],
    ['«λίγκα»', 'Μπες σε λίγκα.'],
    ['«λιγκών»', 'Οι πίνακες των λιγκών.'],
    ['«οποιοσδήποτε»', 'Μπορεί να μπει οποιοσδήποτε.'],
    ['a bare «Αναπληρωματικός»', 'Αναπληρωματικός'],
    ['a bare «αναπληρωματικός» in a sentence', 'Τουρνουά: αφαιρέθηκε αναπληρωματικός'],
    ['«Παίκτης της εβδομάδας»', 'Παίκτης της εβδομάδας'],
    ['«παίκτη του αγώνα»', 'Ψηφοφορία για τον παίκτη του αγώνα'],
    ['«παίκτης του αγώνα»', 'Ο παίκτης του αγώνα'],
    ['«Αγαπημένος παίκτης»', 'Αγαπημένος παίκτης'],
    ['«Μποτ»', 'Μποτ'],
    ['«δεν φόρτωσε»', 'Η κάρτα σου δεν φόρτωσε.'],
    ['«δεν φόρτωσαν»', 'Οι κριτικές δεν φόρτωσαν.'],
    ['«εσύ, ο αρχηγός»', 'Μόνο εσύ, ο αρχηγός, προσκαλείς.'],
    ['«είσαι ο αρχηγός»', 'Τώρα είσαι ο αρχηγός.'],
  ])('fails %s', (_name, greek) => {
    expect(greekOnly(greek)).toEqual(['k banned']);
  });

  it.each([
    ['«κωδικός χώρας»', 'Πρόσθεσε τον κωδικό χώρας.'],
    ['«Αποχώρηση»', 'Αποχώρηση'],
    ['«Αναπληρωματικός/ή»', 'Αναπληρωματικός/ή'],
    ['a captain who is someone else', 'Μόνο ο αρχηγός μπορεί να το κάνει αυτό.'],
    ['«Δεν ήταν δυνατή η φόρτωση»', 'Δεν ήταν δυνατή η φόρτωση των κριτικών.'],
  ])('passes %s', (_name, greek) => {
    expect(greekOnly(greek)).toEqual([]);
  });

  it('fails a term with the wrong Greek and passes the glossary Greek', () => {
    expect(breaksOf({ k: 'Captain' }, { k: 'Καπετάνιος' })).toEqual(['k term']);
    expect(breaksOf({ k: 'Captain' }, { k: 'Αρχηγός' })).toEqual([]);
    expect(breaksOf({ k: 'Venue' }, { k: 'Χώρος' })).toEqual(['k banned', 'k term']);
  });

  it('skips a key with another meaning and allows a slot form', () => {
    expect(breaksOf({ 'efek.player': 'Player' }, { 'efek.player': 'Παίκτης' })).toEqual([]);
    expect(breaksOf({ 'other.player': 'Player' }, { 'other.player': 'Παίκτης' })).toEqual(['other.player term']);
    expect(breaksOf({ 'games.duo.bot': 'Bot' }, { 'games.duo.bot': 'Η/Υ' })).toEqual([]);
    expect(breaksOf({ 'other.bot': 'Bot' }, { 'other.bot': 'Η/Υ' })).toEqual(['other.bot term']);
  });

  it.each([
    ['5-a-side', '5x5'],
    ['6-a-side', '6x6'],
    ['7-a-side', '7x7'],
    ['9-a-side', '9x9'],
    ['11-a-side', '11x11'],
  ])('reads %s as «%s» and no other format', (english, greek) => {
    expect(breaksOf({ k: english }, { k: greek })).toEqual([]);
    expect(breaksOf({ k: english }, { k: greek === '5x5' ? '7x7' : '5x5' })).toEqual(['k term']);
  });

  it('names who decided, never a step', () => {
    const sources = [...GLOSSARY.terms, ...GLOSSARY.patterns, ...GLOSSARY.banned].map((e) => e.decidedBy);
    expect(sources.filter((s) => /step|plan/i.test(s))).toEqual([]);
  });

  it('fails an old load error and passes the new one', () => {
    expect(breaksOf({ k: 'Couldn’t load your team.' }, { k: 'Δεν φορτώθηκε η ομάδα σου.' })).toEqual(['k loadError']);
    expect(breaksOf({ k: "Couldn't load reviews." }, { k: 'Δεν ήταν δυνατή η φόρτωση των κριτικών.' })).toEqual([]);
  });

  it('fails a key added to the known list', () => {
    const grown = [...KNOWN.map(id), 'home.title term'];
    expect(grown.filter((k) => !BASELINE_9_DECEMBER.includes(k))).toEqual(['home.title term']);
  });

  it('fails a known key that is already fixed', () => {
    const fixed = { ...EL, 'efek.loadFailed': 'Δεν ήταν δυνατή η φόρτωση του τουρνουά ΕΦΕΚ.' };
    expect(sorted(findBreaks(EN, fixed, GLOSSARY).map(id))).not.toEqual(sorted(KNOWN.map(id)));
  });
});
