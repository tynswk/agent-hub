import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { useWindowControlsInset } from '../../modules/window-controls/src';

export type LayoutClass = 'compact' | 'medium' | 'wide';

// 端末の種類ではなくウインドウ幅で決める（Web 版も同じ）
export const layoutClassOf = (width: number): LayoutClass =>
  width >= 1000 ? 'wide' : width >= 600 ? 'medium' : 'compact';

export function useLayoutClass(): LayoutClass {
  return layoutClassOf(useWindowDimensions().width);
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
  const { width } = useWindowDimensions();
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
