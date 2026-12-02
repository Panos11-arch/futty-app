import glyphMap from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialIcons.json';

import { ICON_NAMES, materialIconFor } from './icon-mapping';

describe('IconSymbol mapping', () => {
  it('maps every SF Symbol name to a Material icon that exists', () => {
    const missing = ICON_NAMES.filter((name) => !(materialIconFor(name) in glyphMap));
    expect(missing).toEqual([]);
  });

  it('has the R3 icons: the opponent search, the photo badge and an outlined bubble', () => {
    expect(ICON_NAMES).toEqual(expect.arrayContaining(['scope', 'camera.fill', 'bubble.left']));
    expect(materialIconFor('scope' as never)).toBe('gps-fixed');
    expect(materialIconFor('camera.fill' as never)).toBe('photo-camera');
    expect(materialIconFor('bubble.left' as never)).toBe('chat-bubble-outline');
  });

  it('has the venue page amenity and directions icons', () => {
    expect(ICON_NAMES).toEqual(
      expect.arrayContaining([
        'car.fill',
        'door.left.hand.closed',
        'shower.fill',
        'lock.rectangle.stack.fill',
        'cup.and.saucer.fill',
        'lightbulb.fill',
        'tshirt.fill',
        'soccerball',
        'cross.case.fill',
        'wifi',
        'arrow.triangle.turn.up.right.diamond.fill',
        'map.fill',
      ]),
    );
  });
});
