// ファイル一覧のドラッグ＆ドロップと長押しメニュー（iOS：modules/file-dnd）。判定と色付けはネイティブ側で行う
import * as FileSystem from 'expo-file-system/legacy';
import { useEffect } from 'react';
import { View } from 'react-native';
import { type NativeTarget, NativeArea, NativeRow } from '../../../modules/file-dnd/src';
import type { DragRowProps, DropAreaProps } from '@/components/drive/dnd';
import { toast } from '@/components/Toast';
import { mimeFromName } from '@/lib/drive/api';
import { type Item, type Loc, type Target, itemKey, locKey, parentLoc, topLevel } from '@/lib/drive/items';
import { moveTo, uploadFiles } from '@/lib/drive/ops';
import { selStore, withSelection } from '@/lib/drive/select';
import { useTheme } from '@/theme';

export const nativeRowMenu = !!NativeRow;

// ネイティブとはキーだけをやり取りするので、キーから元のものを引けるようにしておく
const items = new Map<string, Item>();
const locs = new Map<string, Loc>();

const native = (to: Target): NativeTarget => {
  const { loc } = to;
  if (loc.kind === 'drive') return { key: locKey(loc), chain: to.chain.map((id) => locKey({ kind: 'drive', id })) };
  const parts = loc.path.split('/').filter(Boolean);
  return {
    key: locKey(loc),
    chain: parts.map((_, i) => locKey({ kind: 'pc', root: loc.root, path: parts.slice(0, i + 1).join('/') })),
  };
};
const refOf = (it: Item) => {
  const p = parentLoc(it);
  return { key: itemKey(it), parent: p ? locKey(p) : '' };
};
const NO_DRAG: Item[] = [];
// 受け取りの終わりが届かないまま黙って終わらないように
let waiting: ReturnType<typeof setTimeout> | undefined;

export function DragRow({ item, target, folder, spring, menu, children }: DragRowProps) {
  const t = useTheme();
  selStore.useStore(); // 選択中の行をつかむと全部動くので、選択の変化で描き直す
  const group = item && !item.protect ? topLevel(withSelection(item)) : NO_DRAG;
  useEffect(() => {
    for (const it of group) items.set(itemKey(it), it);
    if (target) locs.set(locKey(target.loc), target.loc);
  });
  if (!NativeRow) return <>{children}</>;
  return (
    <NativeRow
      drag={group.map(refOf)}
      target={target ? native(target) : null}
      folder={!!folder}
      closed={!!spring}
      menu={(menu ?? []).map(({ key, label, danger, sep }) => ({ key, label, danger: !!danger, sep: !!sep }))}
      tint={t.freshBg}
      lift={t.paper2}
      onMenu={(e) => menu?.find((m) => m.key === e.nativeEvent.key)?.onSelect()}
      onSpring={() => spring?.()}
    >
      {children}
    </NativeRow>
  );
}

export function DropArea({ root, top, children }: DropAreaProps) {
  const t = useTheme();
  useEffect(() => {
    if (root) locs.set(locKey(root.loc), root.loc);
  }, [root]);
  if (!NativeArea) return <View style={{ flex: 1 }}>{children}</View>;
  return (
    <NativeArea
      style={{ flex: 1 }}
      root={root ? native(root) : null}
      topInset={top}
      tint={t.fresh}
      onMove={(e) => {
        const { keys, into } = e.nativeEvent;
        const dest = locs.get(into);
        const list = keys.map((k) => items.get(k)).filter((it) => it != null);
        if (dest && list.length) void moveTo(topLevel(list), dest);
        else toast('移動先が分かりませんでした');
      }}
      onReceiving={() => {
        toast('読み込み中');
        clearTimeout(waiting);
        waiting = setTimeout(() => toast('ファイルの中身がまだ届いていません'), 15_000);
      }}
      onFiles={async (e) => {
        clearTimeout(waiting);
        const { files, folders, failed, reason, dir, into } = e.nativeEvent;
        const dest = locs.get(into);
        try {
          if (dest && (files.length || folders.length)) {
            await uploadFiles(
              dest,
              files.map((f) => ({
                name: f.name, mime: mimeFromName(f.name), dirs: f.dirs, src: { uri: f.uri, size: f.size },
              })),
              folders,
            );
          }
          if (failed) toast(`${failed} 件を読み込めませんでした${reason ? `（${reason}）` : ''}`);
          else if (!dest) toast('落とした先のフォルダが分かりませんでした');
          else if (!files.length && !folders.length) toast('受け取ったファイルが空でした');
        } catch (err) {
          toast(`アップロードできませんでした（${err instanceof Error ? err.message.slice(0, 120) : String(err)}）`);
        } finally {
          await FileSystem.deleteAsync(dir, { idempotent: true }).catch(() => undefined);
        }
      }}
    >
      {children}
    </NativeArea>
  );
}
