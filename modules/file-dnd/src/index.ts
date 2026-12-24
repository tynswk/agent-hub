import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';
import type { ComponentType } from 'react';
import { Platform, type ColorValue, type ViewProps } from 'react-native';

export type DragRef = { key: string; parent: string };
export type NativeMenuItem = { key: string; label: string; danger?: boolean; sep?: boolean };
export type NativeTarget = { key: string; chain: string[] };
export type NativeFile = { uri: string; name: string; size: number; dirs: string[] };

// イベントに target という名前は使えない（React Native が部品の番号で上書きする）
type Ev<T> = (e: { nativeEvent: T }) => void;
export type RowProps = ViewProps & {
  drag: DragRef[]; // つかむもの（選択中の行なら選択全体）。空ならつかめない
  target: NativeTarget | null;
  folder: boolean;
  closed: boolean; // 重ね続けたら開く
  menu: NativeMenuItem[];
  tint: ColorValue;
  lift: ColorValue; // 長押しで浮いたときの下地
  onMenu: Ev<{ key: string }>;
  onSpring: Ev<object>;
};
export type AreaProps = ViewProps & {
  root: NativeTarget | null;
  topInset: number; // top という名前は使えない（レイアウトの位置として読まれ、一覧ごと下へずれる）
  tint: ColorValue;
  onMove: Ev<{ keys: string[]; into: string }>;
  onReceiving: Ev<object>;
  onFiles: Ev<{ files: NativeFile[]; folders: string[][]; failed: number; reason?: string; dir: string; into: string }>;
};

const ok = Platform.OS === 'ios' && !!requireOptionalNativeModule('FileDnd');
const get = <P,>(name: string) => (ok ? (requireNativeViewManager('FileDnd', name) as ComponentType<P>) : null);
export const NativeRow = get<RowProps>('FileDndRow');
export const NativeArea = get<AreaProps>('FileDndArea');
