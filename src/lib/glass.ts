// expo-glass-effect が使えるか。配布済みビルドにネイティブモジュールが入っていない場合は false（OTA で先に届くため）。
// GlassView は require の時点でネイティブビューを引くので、モジュールがあると確かめてから読み込む。
import { requireOptionalNativeModule } from 'expo';
import type { ComponentType } from 'react';
import { Platform } from 'react-native';
import type { GlassViewProps } from 'expo-glass-effect';

type Glass = { View: ComponentType<GlassViewProps> } | null;
let cached: Glass | undefined;

export function getGlass(): Glass {
  if (cached !== undefined) return cached;
  cached = null;
  if (Platform.OS !== 'ios') return cached;
  try {
    if (!requireOptionalNativeModule('ExpoGlassEffect')) return cached;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const g = require('expo-glass-effect') as typeof import('expo-glass-effect');
    if (g.isLiquidGlassAvailable()) cached = { View: g.GlassView };
  } catch {
    cached = null;
  }
  return cached;
}
