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
import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) =>
      setHeight(e.endCoordinates.height),
    );
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setHeight(0));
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
