import { formatScore, scoreLine, scoreSpeech } from './score-format';

describe('formatScore: one score format, "4 : 0" (Panos, 4 December)', () => {
  it('puts a space either side of the colon', () => {
    expect(formatScore(4, 0)).toBe('4 : 0');
  });

  it('shows 0 : 0', () => {
    expect(formatScore(0, 0)).toBe('0 : 0');
  });

  it('shows two-figure scores', () => {
    expect(formatScore(10, 9)).toBe('10 : 9');
  });

  it('shows "–" on a side with no score yet, as fixture cards do', () => {
    expect(formatScore(null, 2)).toBe('– : 2');
    expect(formatScore(3, undefined)).toBe('3 : –');
    expect(formatScore(null, null)).toBe('– : –');
  });
});

describe('scoreLine', () => {
  it('reads "Bibs 5 : 3 Non-bibs"', () => {
    expect(scoreLine('Bibs', 5, 3, 'Non-bibs')).toBe('Bibs 5 : 3 Non-bibs');
  });

  it('keeps the dash for a missing side', () => {
    expect(scoreLine('Bibs', null, 3, 'Non-bibs')).toBe('Bibs – : 3 Non-bibs');
  });
});

describe('scoreSpeech: what VoiceOver reads, as Community does', () => {
  it('reads "Bibs 5, Non-bibs 3"', () => {
    expect(scoreSpeech('Bibs', 5, 3, 'Non-bibs')).toBe('Bibs 5, Non-bibs 3');
  });

  it('reads 0 : 0 as "Bibs 0, Non-bibs 0"', () => {
    expect(scoreSpeech('Bibs', 0, 0, 'Non-bibs')).toBe('Bibs 0, Non-bibs 0');
  });
});
