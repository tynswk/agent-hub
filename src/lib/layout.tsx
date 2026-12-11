import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { useWindowControlsInset } from '../../modules/window-controls/src';

export type LayoutClass = 'compact' | 'medium' | 'wide';

export type WindowSize = { width: number; height: number; fontScale: number };

// このウインドウ（surface）自身の大きさ。useWindowDimensions は全ウインドウで共通の値
// （キーウインドウのもの）になるため、複数ウインドウでは各ウインドウのルートで測った値を使う。
const WindowSizeCtx = createContext<WindowSize | null>(null);

// ウインドウ（マウント）ごとの識別子。ウインドウごとの状態（右ペインの選択など）のキーにする。
const WindowIdCtx = createContext('default');
export const useWindowId = () => useContext(WindowIdCtx);
let windowSeq = 0;

export function WindowSizeProvider({ children }: { children: ReactNode }) {
  const dims = useWindowDimensions();
  const [winId] = useState(() => `w${++windowSeq}`);
  const [measured, setMeasured] = useState<{ width: number; height: number } | null>(null);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setMeasured((p) => (p && p.width === width && p.height === height ? p : { width, height }));
  }, []);
  // 初回の onLayout 前は useWindowDimensions の値で描き、ちらつきを避ける
  const value = useMemo<WindowSize>(
    () => ({
      width: measured?.width ?? dims.width,
      height: measured?.height ?? dims.height,
      fontScale: dims.fontScale,
    }),
    [measured, dims.width, dims.height, dims.fontScale],
  );
  return (
    <View style={{ flex: 1 }} onLayout={onLayout}>
      <WindowIdCtx.Provider value={winId}>
        <WindowSizeCtx.Provider value={value}>{children}</WindowSizeCtx.Provider>
      </WindowIdCtx.Provider>
    </View>
  );
}

// useWindowDimensions のウインドウごと版。Provider の外（モーダルのホスト等）では従来の値になる。
export function useWindowSize(): WindowSize {
  const ctx = useContext(WindowSizeCtx);
  const dims = useWindowDimensions();
  return ctx ?? dims;
}

// 端末の種類ではなくウインドウ幅で決める（Web 版も同じ）
export const layoutClassOf = (width: number): LayoutClass =>
  width >= 1000 ? 'wide' : width >= 600 ? 'medium' : 'compact';

export function useLayoutClass(): LayoutClass {
  return layoutClassOf(useWindowSize().width);
}

// 1 列表示の画面が中央に置く最大幅
export const COLUMN_MAX = 720;

// 画面の中の列・ペインの位置。left：ウインドウ左端からその左辺までの距離。
// embedded：右のプレビューペインの中（全画面ルートではない）
export const PaneCtx = createContext({ left: 0, embedded: false });

// ウインドウ操作ボタン（信号機）が、この列のヘッダに重なる分。
// 左辺がウインドウ左端に接する列だけ active になり、右の列・ペインには効かない。
export function useControlsInset(extraEdge = 0) {
  const wc = useWindowControlsInset();
  const { left } = useContext(PaneCtx);
  const overlap = wc.left - (left + extraEdge);
  return { active: overlap > 0, left: Math.max(0, overlap), top: wc.top };
}

// 幅が変わった直後 ms の間だけ true（並べ替えアニメーションを止めるのに使う）
export function useRecentlyResized(ms = 400) {
  const { width } = useWindowSize();
  const first = useRef(true);
  const [quiet, setQuiet] = useState(false);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setQuiet(true);
    const id = setTimeout(() => setQuiet(false), ms);
    return () => clearTimeout(id);
  }, [width, ms]);
  return quiet;
}
