// A stand-in for components/ui/sheet whose Modal "goes" only when a test says
// so. iOS can't present the photo picker or another sheet while a sheet's
// Modal is still up, so tests use this to check the next thing waits for
// onDismissed. Use it with:
//   jest.mock('@/components/ui/sheet', () => jest.requireActual('../sheet-stub').sheetStub());
// While open a sheet shows its title, content and actions, and
// `sheet-close:<title>` (onClose). `sheet-dismissed:<title>` (always there,
// under the title it last had while open) is iOS saying its Modal has gone.
import { useRef } from 'react';
import { Pressable, Text, View } from 'react-native';

import type { SheetProps } from '@/components/ui/sheet';

export function sheetStub() {
  function Sheet(p: SheetProps) {
    const lastTitle = useRef(p.title);
    if (p.visible) lastTitle.current = p.title;
    return (
      <View>
        {p.visible ? (
          <View testID={`sheet-open:${p.title}`}>
            <Text>{p.title}</Text>
            {p.children}
            {p.primaryAction ? (
              <Pressable testID={p.primaryAction.testID} accessibilityRole="button" onPress={p.primaryAction.onPress}>
                <Text>{p.primaryAction.label}</Text>
              </Pressable>
            ) : null}
            {p.secondaryAction ? (
              <Pressable
                testID={p.secondaryAction.testID}
                accessibilityRole="button"
                onPress={() => {
                  p.secondaryAction?.onPress?.();
                  p.onClose();
                }}>
                <Text>{p.secondaryAction.label}</Text>
              </Pressable>
            ) : null}
            <Pressable testID={`sheet-close:${p.title}`} onPress={p.onClose} />
          </View>
        ) : null}
        <Pressable testID={`sheet-dismissed:${lastTitle.current}`} onPress={() => p.onDismissed?.()} />
      </View>
    );
  }
  return { Sheet };
}
