import { fontFamilies, type Weight } from '@/constants/futty-theme';
import { greekFamily, hasGreek } from '@/lib/theme/greek-font';

const weights: Weight[] = ['regular', 'medium', 'semiBold', 'bold', 'extraBold'];

describe('hasGreek', () => {
  it.each(['Κράτηση', 'Πληρωμή €12.00', 'ά', 'ἀγών'])('finds Greek letters in %s', (text) => {
    expect(hasGreek(text)).toBe(true);
  });

  it.each(['Booking', '€12.00', '3 - 2', '12:30', ''])('finds none in %s', (text) => {
    expect(hasGreek(text)).toBe(false);
  });
});

describe('greekFamily', () => {
  it.each(weights)('maps Cairo and Lexend %s to Inter at the same weight', (w) => {
    expect(greekFamily(fontFamilies.cairo[w])).toBe(fontFamilies.inter[w]);
    expect(greekFamily(fontFamilies.lexend[w])).toBe(fontFamilies.inter[w]);
  });

  it('leaves Inter and anything else as it is', () => {
    expect(greekFamily(fontFamilies.inter.bold)).toBe(fontFamilies.inter.bold);
    expect(greekFamily('System')).toBe('System');
  });
});
