import { createContext, useContext } from 'react';
import { Platform, useColorScheme } from 'react-native';

// dots-pwa-shared/tokens.css の値。アクセントは fresh（琥珀）1色だけ。
export const lightTheme = {
  paper: '#ffffff',
  paper2: '#f3f4f6',
  ink: '#1f2328',
  ink2: '#646b75',
  line: '#e4e6ea',
  fresh: '#b8760f',
  glass: 'rgba(255,255,255,0.86)',
  glass2: 'rgba(243,244,246,0.68)',
  glassBrd: 'rgba(31,35,40,0.1)',
  field: 'rgba(31,35,40,0.05)',
  red: '#e5484d',
  green: '#34b759',
  blurTint: 'systemUltraThinMaterialLight' as const,
  pillOn: 'rgba(31,35,40,0.09)',
  tabGlassRgb: '255,255,255',
  skel: '#eceef1',
  freshBg: 'rgba(184,118,15,0.14)',
};

export const darkTheme = {
  paper: '#000000',
  paper2: '#16171a',
  ink: '#ececee',
  ink2: '#93979f',
  line: '#232428',
  fresh: '#e3a23f',
  glass: 'rgba(18,19,22,0.84)',
  glass2: 'rgba(22,23,26,0.64)',
  glassBrd: 'rgba(255,255,255,0.1)',
  field: 'rgba(255,255,255,0.06)',
  red: '#e5484d',
  green: '#34b759',
  blurTint: 'systemUltraThinMaterialDark' as const,
  pillOn: 'rgba(255,255,255,0.16)',
  tabGlassRgb: '16,17,20',
  skel: '#141414',
  freshBg: 'rgba(227,162,63,0.16)',
};

export type Theme = typeof lightTheme | typeof darkTheme;

// 常に暗い面（再生カード）の中では true にして、中の部品を暗色テーマで描く
export const ForceDarkCtx = createContext(false);

export function useTheme(): Theme & { dark: boolean } {
  const forced = useContext(ForceDarkCtx);
  const scheme = useColorScheme();
  const dark = forced || scheme !== 'light';
  return { ...(dark ? darkTheme : lightTheme), dark };
}

// 下部ピルバーの濃さ。0（完全に透明）〜1。ここ1つで変える。
export const TAB_GLASS_ALPHA = 0.56;
export const TAB_BLUR_INTENSITY = 70;

export const BAR_H = 58;
export const HEADER_H = 54;

// 金額・日付用の等幅（ui-monospace 相当）
export const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' }) as string;

// 面の押下ハイライト（押している間だけ少し暗く）
export const PRESS_DARK = 'rgba(255,255,255,0.08)';
export const PRESS_LIGHT = 'rgba(0,0,0,0.07)';
