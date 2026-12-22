// ファイル一覧のドラッグ＆ドロップ。Web の実装は dnd.web.tsx。ネイティブは素通し
import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { Item, Target } from '@/lib/drive/items';

export type DragRowProps = {
  item?: Item | null; // つかめるもの
  target?: Target | null; // この行に落としたときの行き先（ファイル行は親フォルダ）
  folder?: boolean; // 行き先そのものの行（落とせるときに色を付ける）
  spring?: () => void; // 閉じたフォルダ：重ね続けたら開く
  children: ReactNode;
};
export type DropAreaProps = {
  root: Target | null; // 余白に落としたときの行き先
  top: number; // ヘッダに隠れる高さ（自動スクロールの上端）
  children: ReactNode;
};

export const DragRow = ({ children }: DragRowProps) => <>{children}</>;
export const DropArea = ({ children }: DropAreaProps) => <View style={{ flex: 1 }}>{children}</View>;
