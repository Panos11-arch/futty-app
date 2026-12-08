// N4b-0: the English list. Every file in app/, components/ and lib/ that
// still has words on screen (or words VoiceOver reads) written in its code
// rather than in lib/i18n's words files, grouped by the N4b step that moves
// them, with a count. It doesn't fail on the counts yet: each later N4b step
// brings its own area to 0. Run it on its own to print the list:
//   npx jest tests/english-list --silent=false
import { AREAS, areaOf, NOT_LISTED, type Area } from '@/tests/english-areas';
import { expand, spokenStringsIn, type Found } from '@/tests/words-source';

/** Not words: a ${...} alone, a key, a share link, markup, a code like "FC". */
function isWord(f: Found): boolean {
  const text = f.text.replace(/\bx\b/g, '').trim();
  if (!/\p{L}/u.test(text)) return false;
  if (/^[a-z][A-Za-z]*(\.[A-Za-z_]+)+\.?$/.test(text)) return false; // an i18n key
  if (/^[a-z][A-Za-z]*(\.[A-Za-z_]+)*\.\s?x(\s?[A-Z])?$/.test(f.text)) return false; // a key built from a list
  if (/^M\s*-?\d/.test(text)) return false; // an SVG path
  if (/^Futty( Premium| Support)?$/.test(text)) return false; // names, not words
  if (/^[a-z-]+$/.test(text) || /^[a-z][\w-]*- ?$/.test(text)) return false; // an id or testID prefix
  if (/^<|="|:\/\/|^[\w+]+:/.test(text)) return false; // markup, links
  if (/^[A-Z]{1,4}(-[A-Z]{2,3})?$/.test(text)) return false; // FC, GB-ENG, UTC
  if (/^[A-Z][a-z]+\/[A-Z]/.test(text)) return false; // a time zone (Asia/Nicosia)
  if (/needs an |did not load|takes integer cents|^Missing Supabase credentials/.test(text)) return false; // a developer's error
  return true;
}

type Row = { file: string; area: Area; count: number };

function englishList(): Row[] {
  return ['app', 'components', 'lib']
    .flatMap((dir) => expand(dir))
    .map((file) => file.replace(/\\/g, '/'))
    .filter((file) => !NOT_LISTED.some((p) => p.test(file)))
    .map((file) => ({ file, area: areaOf(file), count: spokenStringsIn(file).filter(isWord).length }))
    .filter((row) => row.count > 0);
}

describe('the English list', () => {
  const rows = englishList();

  it('prints every file still showing English, by N4b area', () => {
    const lines = AREAS.map((area) => {
      const inArea = rows.filter((r) => r.area === area).sort((a, b) => b.count - a.count);
      const total = inArea.reduce((sum, r) => sum + r.count, 0);
      return [`${area}: ${inArea.length} files, ${total} strings`, ...inArea.map((r) => `  ${r.count}\t${r.file}`)].join('\n');
    });
    // eslint-disable-next-line no-console
    console.log(`English list (N4b-0)\n\n${lines.join('\n\n')}`);
    expect(rows.length).toBeGreaterThan(0);
  });

  it('components/ui (N4b-0) is done: no English left', () => {
    expect(rows.filter((r) => r.area === 'N4b-0 components/ui')).toEqual([]);
  });

  it('the screens already translated stay at 0', () => {
    const done = [
      'app/account/settings/index.tsx',
      'app/account/help.tsx',
      'components/venue/review-item.tsx',
      'components/match/efek-card.tsx',
      'components/ui/status-pill.tsx',
      'components/ui/result-icon.tsx',
    ];
    expect(rows.filter((r) => done.includes(r.file))).toEqual([]);
  });

  it('N4b-shared is done: only the e2e guard (test-only, stays English) is Unassigned', () => {
    expect(rows.filter((r) => r.area === 'Unassigned').map((r) => r.file)).toEqual(['lib/e2e-guard.ts']);
  });

  it('places files in the right area', () => {
    expect(areaOf('app/book.tsx')).toBe('N4b-4 Booking and payments');
    expect(areaOf('app/(tabs)/index.tsx')).toBe('N4b-2 Home and Notifications');
    expect(areaOf('app/(tabs)/community.tsx')).toBe('N4b-3 Community and profiles');
    expect(areaOf('app/(tabs)/leagues/index.tsx')).toBe('N4b-5 Games, leagues and matches');
    expect(areaOf('app/venue-dashboard.tsx')).toBe('N4b-6 Venues');
    expect(areaOf('app/sign-in.tsx')).toBe('N4b-1 Sign in and Account');
    expect(areaOf('lib/something-new.ts')).toBe('Unassigned');
  });

  it('counts the words VoiceOver reads, not ids', () => {
    expect(isWord({ where: '', text: 'Close', prop: 'accessibilityLabel', element: '' })).toBe(true);
    expect(isWord({ where: '', text: 'ui.close', prop: '', element: '' })).toBe(false);
    expect(isWord({ where: '', text: 'GB-ENG', prop: '', element: '' })).toBe(false);
    expect(isWord({ where: '', text: 'x per player', prop: '', element: '' })).toBe(true);
  });
});
