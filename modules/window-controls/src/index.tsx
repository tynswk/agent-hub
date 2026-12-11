import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, type ViewProps } from 'react-native';

export type WindowControlsInset = { left: number; top: number };

const ZERO: WindowControlsInset = { left: 0, top: 0 };

type ProbeProps = ViewProps & {
  onChange?: (e: { nativeEvent: WindowControlsInset }) => void;
};

// ネイティブビュー（WindowControlsProbeView）がある build だけ使う。
// iOS 以外・旧ネイティブ（ビューが無い）では null。
const expoGlobal = (globalThis as { expo?: { getViewConfig?: (name: string) => unknown } }).expo;
const Probe: React.ComponentType<ProbeProps> | null =
  Platform.OS === 'ios' && requireOptionalNativeModule('WindowControls') && expoGlobal?.getViewConfig?.('WindowControls')
    ? (requireNativeViewManager('WindowControls') as React.ComponentType<ProbeProps>)
    : null;

const Ctx = createContext<WindowControlsInset>(ZERO);

// 子孫に、この View が属するウインドウの信号機領域を配る。全面に敷いたプローブが測る。
export function WindowControlsProvider({ children }: { children: ReactNode }) {
  const [v, setV] = useState<WindowControlsInset>(ZERO);
  const probe = useMemo(
    () =>
      Probe ? (
        <Probe
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
          onChange={(e) => {
            const n = e.nativeEvent;
            setV((p) => (p.left === n.left && p.top === n.top ? p : { left: n.left, top: n.top }));
          }}
        />
      ) : null,
    [],
  );
  return (
    <Ctx.Provider value={v}>
      {probe}
      {children}
    </Ctx.Provider>
  );
}

// 信号機が占める左側の幅（left）と、信号機領域の下端（top）。出ていないときは 0。
export function useWindowControlsInset(): WindowControlsInset {
  return useContext(Ctx);
}
