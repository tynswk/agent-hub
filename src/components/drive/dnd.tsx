// ファイル一覧のドラッグ＆ドロップ。実装は dnd.web.tsx と dnd.ios.tsx。それ以外は素通し
import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { MenuItem } from '@/components/GlassMenu';
import type { Item, Target } from '@/lib/drive/items';

export type DragRowProps = {
  item?: Item | null; // つかめるもの
  target?: Target | null; // この行に落としたときの行き先（ファイル行は親フォルダ）
  folder?: boolean; // 行き先そのものの行（落とせるときに色を付ける）
  spring?: () => void; // 閉じたフォルダ：重ね続けたら開く
  menu?: MenuItem[]; // 長押しメニュー（nativeRowMenu のときだけ使う。ほかは GlassMenu）
  children: ReactNode;
};
export type DropAreaProps = {
  root: Target | null; // 余白に落としたときの行き先
  top: number; // ヘッダに隠れる高さ（自動スクロールの上端）
  children: ReactNode;
};

// 行の長押しメニューを DragRow が受け持つか。純正のドラッグと長押しを両立させるため、iOS だけ true
export const nativeRowMenu: boolean = false;

export const DragRow = ({ children }: DragRowProps) => <>{children}</>;
export const DropArea = ({ children }: DropAreaProps) => <View style={{ flex: 1 }}>{children}</View>;
