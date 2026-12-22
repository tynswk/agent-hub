// ファイル行の長押しメニュー（オフライン保存／保存を解除と、名前を変更・移動・ゴミ箱）。TreeList のフォルダ長押しと同じ GlassMenu の openAt
import { type ReactElement, useEffect, useRef, useState } from 'react';
import { GlassMenu, type Anchor, type GlassMenuHandle, type MenuItem } from '@/components/GlassMenu';
import type { DFile } from '@/lib/drive/api';
import type { Item } from '@/lib/drive/items';
import { manageItems } from '@/lib/drive/ops';
import { selStore } from '@/lib/drive/select';
import { canSave, toggleOffline, useOfflineRow } from '@/lib/drive/offline';

export function offlineItem(f: DFile, on: boolean): MenuItem {
  return {
    key: 'offline',
    label: on ? '保存を解除' : 'オフライン保存',
    onSelect: () => void toggleOffline(f, on),
  };
}

// ファイル行のメニュー項目（Web・iOS・Android 共通）。オフライン保存は native のみ（canSave）
export function driveFileItems(it: Extract<Item, { kind: 'drive' }>, offlineOn: boolean): MenuItem[] {
  const { f } = it;
  const base = canSave(f) && !selStore.get().on ? [offlineItem(f, offlineOn)] : [];
  return [...base, ...manageItems(it, base.length > 0)];
}

export function useOfflineOn(id: string) {
  const o = useOfflineRow(id);
  return o.saved || o.progress != null;
}

type DriveItem = Extract<Item, { kind: 'drive' }>;
export type OpenMenu = (it: DriveItem, a: Anchor) => void;

export function useFileMenu(): { onMenu: OpenMenu | undefined; menu: ReactElement | null } {
  const ref = useRef<GlassMenuHandle>(null);
  selStore.useStore(); // 選択の有無で項目が変わる
  const [target, setTarget] = useState<{ it: DriveItem; a: Anchor } | null>(null);
  const on = useOfflineOn(target?.it.f.id ?? '');
  useEffect(() => {
    if (target) ref.current?.openAt(target.a);
  }, [target]);
  const items = target ? driveFileItems(target.it, on) : [];
  return {
    onMenu: (it, a) => setTarget({ it, a }),
    menu: <GlassMenu ref={ref} width={200} items={items} />,
  };
}
