// ファイル行の長押しメニュー（オフライン保存／保存を解除と、名前を変更・移動・ゴミ箱）。TreeList のフォルダ長押しと同じ GlassMenu の openAt
import { type ReactElement, useEffect, useRef, useState } from 'react';
import { GlassMenu, type Anchor, type GlassMenuHandle, type MenuItem } from '@/components/GlassMenu';
import type { DFile } from '@/lib/drive/api';
import { manageItems } from '@/lib/drive/ops';
import { canSave, toggleOffline, useOfflineRow } from '@/lib/drive/offline';

export function offlineItem(f: DFile, on: boolean): MenuItem {
  return {
    key: 'offline',
    label: on ? '保存を解除' : 'オフライン保存',
    onSelect: () => void toggleOffline(f, on),
  };
}

// ファイル行のメニュー項目（Web・iOS・Android 共通）。オフライン保存は native のみ（canSave）
export function driveFileItems(f: DFile, offlineOn: boolean): MenuItem[] {
  const base = canSave(f) ? [offlineItem(f, offlineOn)] : [];
  return [...base, ...manageItems({ kind: 'drive', f }, base.length > 0)];
}

export function useOfflineOn(id: string) {
  const o = useOfflineRow(id);
  return o.saved || o.progress != null;
}

export type OpenMenu = (f: DFile, a: Anchor) => void;

export function useFileMenu(): { onMenu: OpenMenu | undefined; menu: ReactElement | null } {
  const ref = useRef<GlassMenuHandle>(null);
  const [target, setTarget] = useState<{ f: DFile; a: Anchor } | null>(null);
  const on = useOfflineOn(target?.f.id ?? '');
  useEffect(() => {
    if (target) ref.current?.openAt(target.a);
  }, [target]);
  const items = target ? driveFileItems(target.f, on) : [];
  return {
    onMenu: (f, a) => setTarget({ f, a }),
    menu: <GlassMenu ref={ref} width={200} items={items} />,
  };
}
