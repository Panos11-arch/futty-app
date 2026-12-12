// Android bug hunt 12 Dec (bug 11, Panos): EFEK tournaments (efek: true) are
// played in the UK, so their dates and times show in UK time (Europe/London)
// with «ώρα Αγγλίας» / "UK time". Everything else stays in Cyprus time, with
// no label, as before. Only how a time is shown changes: rules and deadlines
// stay Cyprus time (CLAUDE.md rule 3). Tested across both 2026 clock changes
// (29 March and 25 October: the UK and Cyprus both move at 01:00 UTC).
import { i18n } from '@/lib/i18n';
import { eventParts, eventTimeZone, formatEventTime, withEventTimeLabel } from '@/lib/calendar/event-time';

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('eventTimeZone', () => {
  it('EFEK: Europe/London; anything else: Asia/Nicosia', () => {
    expect(eventTimeZone(true)).toBe('Europe/London');
    expect(eventTimeZone(false)).toBe('Asia/Nicosia');
  });
});

describe('formatEventTime', () => {
  it('a winter evening: 19:00 UK time is 21:00 in Cyprus, with no label', () => {
    expect(formatEventTime('2026-12-12T19:00:00Z', { efek: true })).toBe('19:00 UK time');
    expect(formatEventTime('2026-12-12T19:00:00Z', { efek: false })).toBe('21:00');
  });

  it('Greek: «ώρα Αγγλίας»', async () => {
    await i18n.changeLanguage('el');
    expect(formatEventTime('2026-12-12T19:00:00Z', { efek: true })).toBe('19:00 ώρα Αγγλίας');
    expect(formatEventTime('2026-12-12T19:00:00Z', { efek: false })).toBe('21:00');
  });

  // 29 March 2026: GMT → BST and EET → EEST, both at 01:00 UTC.
  it.each([
    ['2026-03-29T00:30:00Z', '00:30 UK time', '02:30'],
    ['2026-03-29T01:30:00Z', '02:30 UK time', '04:30'],
    ['2026-03-28T18:00:00Z', '18:00 UK time', '20:00'],
    ['2026-03-30T18:00:00Z', '19:00 UK time', '21:00'],
  ])('spring clock change week, %s', (instant, uk, cyprus) => {
    expect(formatEventTime(instant, { efek: true })).toBe(uk);
    expect(formatEventTime(instant, { efek: false })).toBe(cyprus);
  });

  // 25 October 2026: BST → GMT and EEST → EET, both at 01:00 UTC.
  it.each([
    ['2026-10-25T00:30:00Z', '01:30 UK time', '03:30'],
    ['2026-10-25T01:30:00Z', '01:30 UK time', '03:30'],
    ['2026-10-24T18:00:00Z', '19:00 UK time', '21:00'],
    ['2026-10-26T18:00:00Z', '18:00 UK time', '20:00'],
  ])('autumn clock change week, %s', (instant, uk, cyprus) => {
    expect(formatEventTime(instant, { efek: true })).toBe(uk);
    expect(formatEventTime(instant, { efek: false })).toBe(cyprus);
  });
});

describe('eventParts', () => {
  it('a late UK kick-off is the same UK day but the next Cyprus day', () => {
    const uk = eventParts('2026-12-12T23:30:00Z', { efek: true });
    const cy = eventParts('2026-12-12T23:30:00Z', { efek: false });
    expect([uk.dayKey, uk.hour, uk.minute]).toEqual(['2026-12-12', '23', '30']);
    expect([cy.dayKey, cy.hour, cy.minute]).toEqual(['2026-12-13', '01', '30']);
  });

  it('accepts a Date as well as an ISO string', () => {
    expect(eventParts(new Date('2026-07-01T12:00:00Z'), { efek: true }).hour).toBe('13');
  });
});

describe('withEventTimeLabel', () => {
  it('labels any time text for EFEK only, as one pattern (never joined in code)', async () => {
    expect(withEventTimeLabel('Sat 5 Dec, 18:00', true)).toBe('Sat 5 Dec, 18:00 UK time');
    expect(withEventTimeLabel('Sat 5 Dec, 18:00', false)).toBe('Sat 5 Dec, 18:00');
    await i18n.changeLanguage('el');
    expect(withEventTimeLabel('Σάβ 5 Δεκ, 18:00', true)).toBe('Σάβ 5 Δεκ, 18:00 ώρα Αγγλίας');
  });
});
