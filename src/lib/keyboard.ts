import { useEffect, useState } from 'react';
import { Dimensions, Keyboard, Platform } from 'react-native';

export type KeyboardInset = { open: boolean; height: number; duration: number };

// ソフトウェアキーボードの高さ（画面下端から）。iOS だけ高さを持つ。
// Android はウインドウが縮む（resize）ので open だけ見る。Web は常に閉じている扱い
export function useKeyboardInset(): KeyboardInset {
  const [kb, setKb] = useState<KeyboardInset>({ open: false, height: 0, duration: 250 });
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const ios = Platform.OS === 'ios';
    const change = Keyboard.addListener(ios ? 'keyboardWillChangeFrame' : 'keyboardDidShow', (e) => {
      const h = ios ? Math.max(0, Dimensions.get('screen').height - e.endCoordinates.screenY) : 0;
      setKb({ open: ios ? h > 0 : true, height: h, duration: e.duration || 250 });
    });
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', (e) => {
      setKb({ open: false, height: 0, duration: e.duration || 250 });
    });
    return () => {
      change.remove();
      hide.remove();
    };
  }, []);
  return kb;
}
