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

/** Keys on master that break a rule, each with the step that fixes it. */
export const KNOWN: readonly { key: string; rule: Rule; fixedBy: string }[] = [];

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
  // One break per rule, even when two banned forms match the same line.
  const greekOnly = (greek: string) => [...new Set(breaksOf({ k: 'x' }, { k: greek }))];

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
    // CLEAN (Anghelo, 10 December): person forms only.
    ['«δεν φορτώθηκε»', 'Η ομάδα σου δεν φορτώθηκε.'],
    ['«Δεν φόρτωσαν» at the start', 'Δεν φόρτωσαν οι κριτικές.'],
    ['«ο αρχηγός» about someone else', 'Μόνο ο αρχηγός μπορεί να το κάνει αυτό.'],
    ['«τον παίκτη»', 'Το γήπεδο αποσύρει τον παίκτη του'],
    ['«Ένας παίκτης»', 'Ένας παίκτης μπορεί να είναι σε μία ομάδα.'],
    ['«έναν παίκτη»', 'Απάντησε σε έναν παίκτη'],
    ['«αυτόν τον παίκτη»', 'Δεν μπορείς να προσθέσεις αυτόν τον παίκτη.'],
    ['«Αυτός ο παίκτης»', 'Αυτός ο παίκτης δεν είναι διαθέσιμος.'],
    ['«αυτού του παίκτη»', 'Αναφορά αυτού του παίκτη'],
    ['«άλλου παίκτη»', 'Πρόσκληση άλλου παίκτη'],
    ['«συμπαίκτη»', 'Κάλεσε έναν συμπαίκτη.'],
    ['«Προσθήκη φίλου»', 'Προσθήκη φίλου: {name};'],
    ['«Παίκτης» as a whole line', 'Παίκτης'],
    ['«{count} παίκτης»', '{count} παίκτης'],
    ['«{count} παίκτη»', 'Δεν είχε {count} παίκτη με Premium.'],
  ])('fails %s', (_name, greek) => {
    expect(greekOnly(greek)).toEqual(['k banned']);
  });

  it.each([
    ['«κωδικός χώρας»', 'Πρόσθεσε τον κωδικό χώρας.'],
    ['«Αποχώρηση»', 'Αποχώρηση'],
    ['«Αναπληρωματικός/ή»', 'Αναπληρωματικός/ή'],
    ['a captain who is someone else, as «ο/η αρχηγός»', 'Μόνο ο/η αρχηγός μπορεί να το κάνει αυτό.'],
    ['«του/της αρχηγού»', 'Το σκορ του/της αρχηγού.'],
    ['«Είσαι αρχηγός»', 'Είσαι αρχηγός.'],
    ['«αυτόν τον αγώνα»', 'Ακύρωσε αυτόν τον αγώνα.'],
    ['a plural «παίκτες»', 'Ψάχνει παίκτες.'],
    ['«Παίκτης» inside a longer line', 'Παίκτης: Maria'],
    ['«Προσθήκη στους φίλους»', 'Προσθήκη στους φίλους: Maria;'],
    ['«{count} άτομο»', '{count} άτομο'],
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
    expect(breaksOf({ 'nav.card.player': 'Player' }, { 'nav.card.player': 'Μέλος Futty' })).toEqual([]);
    expect(breaksOf({ 'other.player': 'Player' }, { 'other.player': 'Μέλος Futty' })).toEqual(['other.player term']);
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

  it('reads Formation as «Σύστημα», never «Διάταξη»', () => {
    expect(breaksOf({ k: 'Formation' }, { k: 'Διάταξη' })).toEqual(['k term']);
    expect(breaksOf({ k: 'Formation' }, { k: 'Σύστημα' })).toEqual([]);
  });

  it('names who decided, never a step', () => {
    const sources = [...GLOSSARY.terms, ...GLOSSARY.patterns, ...GLOSSARY.banned].map((e) => e.decidedBy);
    expect(sources.filter((s) => /step|plan/i.test(s))).toEqual([]);
  });

  it('fails an old load error and passes the new one', () => {
    expect(breaksOf({ k: 'Couldn’t load your team.' }, { k: 'Δεν φορτώθηκε η ομάδα σου.' })).toEqual(['k banned', 'k loadError']);
    expect(breaksOf({ k: "Couldn't load reviews." }, { k: 'Δεν ήταν δυνατή η φόρτωση των κριτικών.' })).toEqual([]);
  });

  it('fails a key added to the known list', () => {
    const grown = [...KNOWN.map(id), 'home.title term'];
    expect(grown.filter((k) => !BASELINE_9_DECEMBER.includes(k))).toEqual(['home.title term']);
  });

  it('fails when the words and the known list disagree', () => {
    // FMT fixed the last known keys, so break one on purpose: the old
    // «… {format} παικτών» is no longer on the list and must fail.
    const broken = { ...EL, 'games.dream.yours': 'Η ομάδα σου {format} παικτών' };
    expect(sorted(findBreaks(EN, broken, GLOSSARY).map(id))).toEqual(['games.dream.yours term']);
    expect(sorted(findBreaks(EN, broken, GLOSSARY).map(id))).not.toEqual(sorted(KNOWN.map(id)));
  });
});
