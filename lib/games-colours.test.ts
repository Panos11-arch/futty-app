// Guess the player's clue 4 in words: the fixed hex list (Anghelo, 11
// December), the nearest reference for any other hex, in English and Greek.
import { i18n } from '@/lib/i18n';

import { colourName, colourNamesText } from './games-colours';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('colourName', () => {
  it.each([
    ['#FFFFFF', 'white'],
    ['#000000', 'black'],
    ['#FF0000', 'red'],
    ['#E34234', 'red'],
    ['#DC143C', 'red'],
    ['#0000FF', 'blue'],
    ['#0047AB', 'blue'],
    ['#77B5FE', 'lightBlue'],
    ['#00FF00', 'green'],
    ['#FFFF00', 'yellow'],
    ['#FFD700', 'yellow'],
  ])('the import\'s %s is %s', (hex, name) => {
    expect(colourName(hex)).toBe(name);
  });

  it.each([
    ['#002366', 'darkBlue'],
    ['#012169', 'darkBlue'],
    ['#8D1B3D', 'maroon'],
    ['#FF8C00', 'orange'],
    ['#009739', 'green'],
    ['#75AADB', 'lightBlue'],
    ['#0A3CFF', 'blue'],
    ['#0038A8', 'darkBlue'],
    ['#101010', 'black'],
    ['#F8F8F8', 'white'],
  ])('any other hex takes the nearest reference: %s is %s', (hex, name) => {
    expect(colourName(hex)).toBe(name);
  });

  it('lower case reads the same; anything that isn\'t #RRGGBB has no name', () => {
    expect(colourName('#77b5fe')).toBe('lightBlue');
    expect(colourName('red')).toBeNull();
    expect(colourName('#FFF')).toBeNull();
  });
});

describe('colourNamesText', () => {
  const messi = ['#77B5FE', '#FFFFFF', '#FFFF00'];

  it('English: in stored order', () => {
    expect(colourNamesText(messi)).toBe('light blue, white and yellow');
    expect(colourNamesText(['#002366', '#FFFFFF'])).toBe('dark blue and white');
    expect(colourNamesText(['#FF0000'])).toBe('red');
    expect(colourNamesText([])).toBe('');
  });

  it('Greek: «λευκό», neuter words, «και»', async () => {
    await i18n.changeLanguage('el');
    expect(colourNamesText(messi)).toBe('γαλάζιο, λευκό και κίτρινο');
    expect(colourNamesText(['#002366'])).toBe('σκούρο μπλε');
    expect(colourNamesText(['#FF0000', '#FFD700'])).toBe('κόκκινο και κίτρινο');
  });

  it('a name shown once when two colours share it', () => {
    expect(colourNamesText(['#FF0000', '#DC143C', '#FFFFFF'])).toBe('red and white');
  });
});
