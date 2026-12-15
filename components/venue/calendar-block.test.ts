import {
  BLOCK_GAP,
  blockDetail,
  blockFormat,
  blockKind,
  blockLines,
  blockTextWidth,
  fitDetail,
  KIND_LOOK,
  linesThatFit,
} from '@/components/venue/calendar-block';
import { calendarSizes } from '@/components/venue/day-calendar';
import { i18n } from '@/lib/i18n';
import { appBooking, phoneBooking, walkIn } from '@/lib/venue-today.fixtures';

// iPhone retest, 14 December: a block shows whole lines only. Line 1 the
// name (always kept), line 2 the time first, then format and pitches, line 3
// the status; with too little room line 3 goes, then line 2. Dimitris's
// review of #535: line 2's time is never cut. Its extras go from the end
// (the pitch count, then the format), and a time that still doesn't fit
// wraps to two lines.

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

/** A block's height on the grid: `span` half hours at a text scale. */
function blockHeight(span: number, scale: number): number {
  return span * calendarSizes(scale).row - BLOCK_GAP;
}

/** A 390-point phone: what the pitch columns get beside the times. */
function room(scale: number) {
  const { gutter } = calendarSizes(scale);
  return { width: blockTextWidth(calendarSizes(scale, 1, Number.POSITIVE_INFINITY, 390 - gutter).column), scale };
}

function shown(booking = appBooking(), span = 2, scale = 1, extras = {}) {
  const lines = blockLines(booking, extras, room(scale));
  return lines.slice(0, linesThatFit(lines, blockHeight(span, scale), scale)).map((l) => l.key);
}

/** Line 2 of a booking over two pitches, 11:30–12:30, on that phone. */
function detailAt(scale: number) {
  return blockLines(appBooking({ start_time: '11:30:00', end_time: '12:30:00', pitch_ids: ['p1', 'p2'] }), {}, room(scale))[1];
}

describe('booking block lines', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('colours each kind with its soft role colour', () => {
    expect(KIND_LOOK[blockKind(appBooking())].fill).toBe('greenSoft');
    expect(KIND_LOOK[blockKind(walkIn())].fill).toBe('warningLight');
    expect(KIND_LOOK[blockKind(phoneBooking())].fill).toBe('infoLight');
  });

  it('puts the time first, then the format, then the pitches it spans', () => {
    expect(blockDetail(appBooking())).toBe('18:00–19:00 · 5x5');
    expect(blockDetail(appBooking({ pitch_ids: ['p1', 'p2'] }))).toBe('18:00–19:00 · 5x5 · 2 pitches');
    expect(blockDetail(appBooking({ format: null }))).toBe('18:00–19:00');
  });

  it('reads in Greek', async () => {
    await i18n.changeLanguage('el');
    expect(blockDetail(appBooking({ start_time: '11:30:00', end_time: '12:30:00' }))).toBe('11:30–12:30 · 5x5');
    expect(blockDetail(appBooking({ pitch_ids: ['p1', 'p2'] }))).toBe('18:00–19:00 · 5x5 · 2 γήπεδα');
    const lines = blockLines(walkIn());
    expect(lines.map((l) => l.text)).toEqual(['Andreas', '20:00–21:00 · 5x5', expect.stringMatching(/45,50/)]);
  });

  it('name, time and format, status: the status has an icon', () => {
    const lines = blockLines(appBooking());
    expect(lines.map((l) => l.text)).toEqual([
      'Nikos Georgiou',
      '18:00–19:00 · 5x5',
      '7 of 10 in · 1 unpaid · 2 cash to tick',
    ]);
    expect(lines[2].icon).toBe('person.2.fill');
    expect(blockLines(walkIn())[2]).toMatchObject({
      text: 'Paid cash · €45.50',
      icon: 'creditcard.fill',
    });
  });

  describe.each([
    ['English', 'en'],
    ['Greek', 'el'],
  ])('%s', (_name, language) => {
    beforeEach(async () => {
      await i18n.changeLanguage(language);
    });

    it.each([
      ['1-hour', 2, 1],
      ['1-hour', 2, 2],
      ['90-minute', 3, 1],
      ['90-minute', 3, 2],
    ])('a %s block at %sx text shows all three lines', (_label, span, scale) => {
      expect(shown(appBooking(), span, scale)).toEqual(['name', 'detail', 'status']);
      expect(shown(walkIn(), span, scale)).toEqual(['name', 'detail', 'status']);
    });

    it('a half-hour block keeps only the name at 100%, and two lines at 200%', () => {
      expect(shown(appBooking(), 1, 1)).toEqual(['name']);
      expect(shown(appBooking(), 1, 2)).toEqual(['name', 'detail']);
    });

    it.each([1, 2])('line 2 at %sx: the time whole and first, never with an ellipsis', (scale) => {
      const detail = detailAt(scale);
      expect(detail.text.startsWith('11:30–12:30')).toBe(true);
      expect(detail.wrap).toBe(true);
      expect(detail.lines).toBe(1);
    });
  });

  it('a block says «5x5» and «7x7» in English too; a format with no size as the app names it', async () => {
    expect(blockFormat('5-a-side')).toBe('5x5');
    expect(blockFormat('7-a-side')).toBe('7x7');
    expect(blockFormat('futsal')).toBe('futsal');
    await i18n.changeLanguage('el');
    expect(blockFormat('7-a-side')).toBe('7x7');
  });

  // On a 390-point phone: 116 points of text at 100%, 254 at 200%. Bug hunt
  // 15 December (venue 1): on Android «11:30–12:30 · 5x5» wraps at 116
  // points, so the guess keeps a margin and drops the format there; the
  // phone's own measure (day-calendar.tsx) puts it back when it fits.
  it.each([
    ['en', 1, '11:30–12:30'],
    ['en', 2, '11:30–12:30 · 5x5'],
    ['el', 1, '11:30–12:30'],
    ['el', 2, '11:30–12:30 · 5x5'],
  ])('%s at %sx: the extras go from the end, the pitch count first, then the format', async (language, scale, text) => {
    await i18n.changeLanguage(language);
    expect(detailAt(scale as number).text).toBe(text);
  });

  it('with room, line 2 keeps everything', () => {
    expect(fitDetail(['11:30–12:30', '5x5', '2 γήπεδα'], 400, 1)).toEqual({ text: '11:30–12:30 · 5x5 · 2 γήπεδα', lines: 1 });
    expect(fitDetail(['11:30–12:30', '5x5', '2 γήπεδα'], 130, 1).text).toBe('11:30–12:30 · 5x5');
    expect(fitDetail(['11:30–12:30', '5x5', '2 γήπεδα'], 116, 1).text).toBe('11:30–12:30');
    expect(fitDetail(['11:30–12:30', '5x5', '2 γήπεδα'], 100, 1).text).toBe('11:30–12:30');
  });

  it('a time that alone does not fit wraps to two lines, and the block plans for them', () => {
    expect(fitDetail(['11:30–12:30', '5x5'], 100, 2)).toEqual({ text: '11:30–12:30', lines: 2 });
    const lines = blockLines(appBooking(), {}, { width: 100, scale: 2 });
    expect(lines[1]).toMatchObject({ text: '18:00–19:00', lines: 2, wrap: true });
    // 2 rows at 200%: 172 points, 164 inside; name 40 + two lines of 36 + status 36 = 148.
    expect(linesThatFit(lines, 172, 2)).toBe(3);
    // Half an hour at 200%: 76 inside; the name (40) and no room for two lines of 36.
    expect(linesThatFit(lines, 84, 2)).toBe(1);
  });

  it('drops the extra lines first, then line 3, then line 2', () => {
    const lines = blockLines(appBooking(), { awaiting: true, flagged: true });
    expect(lines.map((l) => l.key)).toEqual(['name', 'detail', 'status', 'awaiting', 'conditions']);
    expect(linesThatFit(lines, 300, 1)).toBe(5);
    expect(linesThatFit(lines, 8 + 20 + 18 + 18, 1)).toBe(3);
    expect(linesThatFit(lines, 8 + 20 + 18 + 17, 1)).toBe(2);
    expect(linesThatFit(lines, 8 + 20 + 17, 1)).toBe(1);
    // The name always stays, even with no room for it.
    expect(linesThatFit(lines, 10, 2)).toBe(1);
  });

  it('line 2 carries every way it can be written, longest last, for the phone to measure', () => {
    expect(detailAt(1).options).toEqual(['11:30–12:30', '11:30–12:30 · 5x5', '11:30–12:30 · 5x5 · 2 pitches']);
    const earlier = blockLines(appBooking(), { earlier: true }, room(1))[1];
    expect(earlier.options).toEqual(['Earlier start · 18:00–19:00', 'Earlier start · 18:00–19:00 · 5x5']);
  });

  it('says when it started earlier, the time never cut: it wraps instead', () => {
    const lines = blockLines(appBooking(), { earlier: true }, room(2));
    expect(lines[1].text).toBe('Earlier start · 18:00–19:00');
    expect(lines[1].wrap).toBe(true);
  });
});
