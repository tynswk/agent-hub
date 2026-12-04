// ファイル行の長押しメニュー（オフライン保存／保存を解除）。TreeList のフォルダ長押しと同じ GlassMenu の openAt
import { type ReactElement, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { GlassMenu, type Anchor, type GlassMenuHandle, type MenuItem } from '@/components/GlassMenu';
import type { DFile } from '@/lib/drive/api';
import { canSave, toggleOffline, useOfflineRow } from '@/lib/drive/offline';

export function offlineItem(f: DFile, on: boolean): MenuItem {
  return {
    key: 'offline',
    label: on ? '保存を解除' : 'オフライン保存',
    onSelect: () => void toggleOffline(f, on),
  };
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
  if (Platform.OS === 'web') return { onMenu: undefined, menu: null };
  const items = target && canSave(target.f) ? [offlineItem(target.f, on)] : [];
  return {
    onMenu: (f, a) => setTarget({ f, a }),
    menu: <GlassMenu ref={ref} width={200} items={items} />,
  };
}
