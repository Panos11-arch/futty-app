// R5a (Panos, 3 December): the username and search boxes on Booked and the
// booking page sit low on the screen, so the suggestions opened under them
// behind the keyboard, and dragging the names dragged the screen, which
// closed the keyboard and the list with it.
//
// useSuggestionScroll: one helper for every such box. Focusing or typing in
// a box scrolls the screen so the box sits near the top (just under the
// header), leaving the box and about five suggestions above the keyboard,
// on an iPhone SE as on Android. A box's place is the sum of its own y and
// the y of each View it sits in, down from the screen's list (onLayout gives
// a y in its parent), given as keys from the outside in. It scrolls again
// once the keyboard is up, because the list only gets its room for the
// keyboard then (iPhone's insets, Android's margin).
//
// suggestionScrollProps: the screen's ScrollView props. While a suggestion
// list is open, a drag scrolls the names and the keyboard stays
// (keyboardDismissMode 'none'); with none open, a drag closes the keyboard
// as before (keyboardListProps). A name is picked on the first tap either way.
import { useEffect, useRef } from 'react';
import { Keyboard, type LayoutChangeEvent, type ScrollView } from 'react-native';

import { space } from '@/constants/futty-theme';
import { keyboardListProps } from '@/lib/keyboard';

/** The room left above a box scrolled to the top. */
export const BOX_TOP_GAP = space.sm;

/** The y of a box in the screen's list: the sum of its keys' places. */
export function boxY(places: ReadonlyMap<string, number>, keys: readonly string[]): number {
  return keys.reduce((sum, key) => sum + (places.get(key) ?? 0), 0);
}

function scrollToBox(scrollView: ScrollView | null, places: ReadonlyMap<string, number>, keys: readonly string[]) {
  scrollView?.scrollTo({ y: Math.max(0, boxY(places, keys) - BOX_TOP_GAP), animated: true });
}

export function useSuggestionScroll() {
  const scrollRef = useRef<ScrollView>(null);
  const places = useRef(new Map<string, number>());
  // The box being typed in (its keys), until it loses focus.
  const active = useRef<string[] | null>(null);
  const scroll = (keys: string[]) => scrollToBox(scrollRef.current, places.current, keys);

  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      if (active.current) scrollToBox(scrollRef.current, places.current, active.current);
    });
    return () => sub.remove();
  }, []);

  return {
    scrollRef,
    /** onLayout for a View on the way down to a box. */
    place: (key: string) => (e: LayoutChangeEvent) => {
      places.current.set(key, e.nativeEvent.layout.y);
    },
    /** On focus and on each change of text: the box to the top. */
    showBox: (...keys: string[]) => {
      active.current = keys;
      scroll(keys);
    },
    /** On blur. */
    leaveBox: () => {
      active.current = null;
    },
  };
}

export function suggestionScrollProps(listOpen: boolean) {
  return { ...keyboardListProps, keyboardDismissMode: listOpen ? 'none' : keyboardListProps.keyboardDismissMode } as const;
}
