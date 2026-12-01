// The keyboard never hides what you type or search (the keyboard sweep).
//
// useKeyboardHeight: how much of the screen the keyboard covers now, so a
// sheet can rise above it and a list can end above it. Android apps are
// edge-to-edge, so the window no longer resizes for the keyboard
// (https://docs.expo.dev/guides/keyboard-handling/): the height has to be
// applied by hand there as well. iPhone reports the keyboard as it starts to
// move (will show / will hide), Android only once it has (did show / did hide).
//
// searchInputProps: every search box (and every box for typing a username):
// the return key reads Search and closes the keyboard.
// keyboardListProps: every list of results under one: dragging it closes the
// keyboard, and a result tapped with the keyboard up is chosen on the first
// tap.
import { useEffect, useRef, useState } from 'react';
import { Keyboard, type KeyboardEvent, LayoutAnimation, type LayoutAnimationConfig, Platform } from 'react-native';

/** The layout animation that moves with this keyboard event on iPhone, or
 *  null where nothing animates (Android, a keyboard that moves at once). */
export function keyboardLayoutAnimation(e: Pick<KeyboardEvent, 'duration' | 'easing'>): LayoutAnimationConfig | null {
  if (Platform.OS !== 'ios' || !e.duration) return null;
  const type = LayoutAnimation.Types[e.easing] ?? LayoutAnimation.Types.keyboard;
  // iOS takes nothing shorter than 10 ms (RCTLayoutAnimation.m), as in KeyboardAvoidingView.
  const duration = Math.max(e.duration, 10);
  return { duration, update: { duration, type } };
}

export function useKeyboardHeight({ follow = false }: { follow?: boolean } = {}): number {
  const [height, setHeight] = useState(0);
  const following = useRef(follow);
  following.current = follow;
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const move = (e: KeyboardEvent, to: number) => {
      const animation = following.current ? keyboardLayoutAnimation(e) : null;
      if (animation) LayoutAnimation.configureNext(animation);
      setHeight(to);
    };
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) =>
      move(e, e.endCoordinates.height),
    );
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', (e) => move(e, 0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}

/** For a screen's own ScrollView or FlatList with a text box or results:
 *  iPhone keeps the focused box and the list above the keyboard itself
 *  (automaticallyAdjustKeyboardInsets); Android needs the list to end above
 *  it, which also keeps the focused box in view. Returns the margin to give
 *  the list on Android (0 on iPhone). */
export function useKeyboardInset(): number {
  const height = useKeyboardHeight();
  return Platform.OS === 'android' ? height : 0;
}

/** With useKeyboardInset: the iPhone half. */
export const keyboardScrollProps = { automaticallyAdjustKeyboardInsets: true } as const;

export const searchInputProps = {
  returnKeyType: 'search',
  submitBehavior: 'blurAndSubmit',
  onSubmitEditing: () => Keyboard.dismiss(),
} as const;

export const keyboardListProps = {
  keyboardDismissMode: 'on-drag',
  keyboardShouldPersistTaps: 'handled',
} as const;
