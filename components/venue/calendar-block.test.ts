import { BLOCK_GAP, blockDetail, blockKind, blockLines, KIND_LOOK, linesThatFit } from '@/components/venue/calendar-block';
import { calendarSizes } from '@/components/venue/day-calendar';
import { i18n } from '@/lib/i18n';
import { appBooking, phoneBooking, walkIn } from '@/lib/venue-today.fixtures';

// iPhone retest, 14 December: a block shows whole lines only. Line 1 the
// name (always kept), line 2 format and time, line 3 the status; with too
// little room line 3 goes, then line 2.

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

/** A block's height on the grid: `span` half hours at a text scale. */
function blockHeight(span: number, scale: number): number {
  return span * calendarSizes(scale).row - BLOCK_GAP;
}

function shown(booking = appBooking(), span = 2, scale = 1, extras = {}) {
  const lines = blockLines(booking, extras);
  return lines.slice(0, linesThatFit(lines, blockHeight(span, scale), scale)).map((l) => l.key);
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

  it('puts the format first, then the time, then the pitches it spans', () => {
    expect(blockDetail(appBooking())).toBe('5-a-side · 18:00–19:00');
    expect(blockDetail(appBooking({ pitch_ids: ['p1', 'p2'] }))).toBe('5-a-side · 18:00–19:00 · 2 pitches');
    expect(blockDetail(appBooking({ format: null }))).toBe('18:00–19:00');
  });

  it('reads in Greek', async () => {
    await i18n.changeLanguage('el');
    expect(blockDetail(appBooking({ start_time: '11:30:00', end_time: '12:30:00' }))).toBe('5x5 · 11:30–12:30');
    expect(blockDetail(appBooking({ pitch_ids: ['p1', 'p2'] }))).toBe('5x5 · 18:00–19:00 · 2 γήπεδα');
    const lines = blockLines(walkIn());
    expect(lines.map((l) => l.text)).toEqual(['Andreas', '5x5 · 20:00–21:00', expect.stringMatching(/45,50/)]);
  });

  it('name, format and time, status: the status has an icon', () => {
    const lines = blockLines(appBooking());
    expect(lines.map((l) => l.text)).toEqual([
      'Nikos Georgiou',
      '5-a-side · 18:00–19:00',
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

  it('says when it started earlier and keeps the status', () => {
    const lines = blockLines(appBooking(), { earlier: true });
    expect(lines[1].text).toMatch(/18:00–19:00/);
    expect(lines[1].text).not.toBe('5-a-side · 18:00–19:00');
  });
});
