import { requireOptionalNativeModule } from 'expo-modules-core';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

export type WindowControlsInset = { left: number; top: number };

const ZERO: WindowControlsInset = { left: 0, top: 0 };

type Native = {
  getInsets(): WindowControlsInset;
  addListener(name: 'onChange', cb: (v: WindowControlsInset) => void): { remove(): void };
};

const native: Native | null =
  Platform.OS === 'ios' ? (requireOptionalNativeModule('WindowControls') as Native | null) : null;

// 信号機が占める左側の幅（left）と、信号機領域の下端（top）。出ていないときは 0。
export function useWindowControlsInset(): WindowControlsInset {
  const [v, setV] = useState<WindowControlsInset>(() => native?.getInsets() ?? ZERO);
  useEffect(() => {
    if (!native) return;
    setV(native.getInsets());
    const sub = native.addListener('onChange', (n) => setV((p) => (p.left === n.left && p.top === n.top ? p : n)));
    return () => sub.remove();
  }, []);
  return v;
}
