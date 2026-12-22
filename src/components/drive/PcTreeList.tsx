'use no memo';
import { useQueries, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Folder, FolderOpen, Pin } from 'lucide-react-native';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DragRow, DropArea, nativeRowMenu } from '@/components/drive/dnd';
import { FileName, kindIcon, SelectMark } from '@/components/drive/parts';
import { previewKind } from '@/components/pc/fileContent';
import { GlassMenu, type MenuItem } from '@/components/GlassMenu';
import { Skeleton, SkeletonGate, SkeletonText } from '@/components/Skeleton';
import { Press } from '@/components/Press';
import { toast } from '@/components/Toast';
import { ApiError } from '@/lib/api';
import { useFileOpeners } from '@/lib/drive/open';
import { type Item, type Target, itemKey, parentPath } from '@/lib/drive/items';
import { folderMenuItems, manageItems } from '@/lib/drive/ops';
import { pressItem, selStore, setSelectOrder } from '@/lib/drive/select';
import { usePreviewSel } from '@/lib/drive/preview';
import { ago } from '@/lib/drive/util';
import {
  childrenQuery, initPcPins, pcKey, pcTree, rootsQuery, togglePcFolder, togglePcPin,
  type PcEntry, type PcFolder, type PcPin,
} from '@/lib/pcTree';
import { queryClient } from '@/lib/queryClient';
import { BAR_H, HEADER_H, useTheme } from '@/theme';
import { useWindowSize } from '@/lib/layout';

type Row = { key: string; depth: number } & (
  | { kind: 'folder' | 'pin'; folder: PcPin; open: boolean }
  | { kind: 'file'; entry: PcEntry; root: string }
  | { kind: 'section' | 'empty'; label: string }
  | { kind: 'loading' }
  | { kind: 'error'; label: string; retry: () => void }
);

type PcItem = Extract<Item, { kind: 'pc' }>;
const folderItem = ({ root, path, name }: PcPin): PcItem => ({ kind: 'pc', root, path, name, dir: true, protect: path === '' });
const fileItem = (root: string, { path, name }: PcEntry): PcItem => ({ kind: 'pc', root, path, name, dir: false });
const into = (root: string, path: string): Target => ({ loc: { kind: 'pc', root, path }, chain: [] });

// iOS は DragRow が純正の長押しメニューを出すので、行は長押しを受けるだけ（離したときに開かないように）
const noop = () => {};
function RowMenu({ items, onPrimaryAction, children }: {
  items: MenuItem[]; onPrimaryAction: () => void; children: (open: () => void) => ReactNode;
}) {
  if (nativeRowMenu) return <>{children(noop)}</>;
  return <GlassMenu width={240} onPrimaryAction={onPrimaryAction} items={items}>{children}</GlassMenu>;
}

function errorText(error: unknown) {
  if (error instanceof ApiError && error.status < 500) return 'この場所を開けませんでした';
  return '自宅PCに接続できません';
}

function buildRows(
  pins: PcPin[], rootData: { id: string; name: string }[] | undefined, rootError: Error | null,
  retryRoots: () => void, children: Map<string, UseQueryResult<PcEntry[]>>,
) {
  const rows: Row[] = [];
  if (pins.length) {
    rows.push({ kind: 'section', key: 'pins', label: 'ピン留め', depth: 0 });
    for (const folder of pins) {
      rows.push({ kind: 'pin', key: 'pin:' + pcKey(folder), folder, open: false, depth: 0 });
    }
  }
  rows.push({ kind: 'section', key: 'roots', label: '場所', depth: 0 });
  function append(folder: PcPin, depth: number) {
    const key = pcKey(folder);
    const q = children.get(key);
    rows.push({ kind: 'folder', key, folder, open: !!q, depth });
    if (!q) return;
    const next = depth + 1;
    if (q.isError) {
      rows.push({ kind: 'error', key: key + ':error', depth: next, label: errorText(q.error), retry: () => void q.refetch() });
    } else if (!q.data) {
      rows.push({ kind: 'loading', key: key + ':load', depth: next });
    } else if (!q.data.length) {
      rows.push({ kind: 'empty', key: key + ':empty', depth: next, label: '空のフォルダ' });
    }
    for (const entry of q.data ?? []) {
      const child = { root: folder.root, path: entry.path, name: entry.name };
      if (entry.dir) append(child, next);
      else rows.push({ kind: 'file', key: pcKey(child), depth: next, entry, root: folder.root });
    }
  }
  if (rootError) {
    rows.push({ kind: 'error', key: 'roots:error', depth: 0, label: errorText(rootError), retry: retryRoots });
  } else if (!rootData) {
    for (let i = 0; i < 4; i++) rows.push({ kind: 'loading', key: 'roots:load' + i, depth: 0 });
  } else if (!rootData.length) {
    rows.push({ kind: 'empty', key: 'roots:empty', depth: 0, label: '開ける場所はありません' });
  }
  for (const root of rootData ?? []) append({ root: root.id, path: '', name: root.name }, 0);

  return rows;
}

const combineFolders = (results: UseQueryResult<PcEntry[]>[]) => results;

export function PcTreeList() {
  const t = useTheme();
  const { openPcFile } = useFileOpeners();
  const { fontScale } = useWindowSize();
  const insets = useSafeAreaInsets();
  const rowHeight = Math.max(48, Math.ceil(fontScale * 26 + 16));
  const { open, pins, target: pending } = pcTree.useStore();
  const sel = usePreviewSel();
  const roots = useQuery(rootsQuery);
  const folders = useQueries({ queries: open.map(childrenQuery), combine: combineFolders });
  const children = useMemo(() => new Map(open.map((f, i) => [pcKey(f), folders[i]])), [open, folders]);
  const pinned = new Set(pins.map(pcKey));
  const { on: selecting, items: picked } = selStore.useStore();
  const [refreshing, setRefreshing] = useState(false);
  const list = useRef<FlatList<Row>>(null);
  const [laidOut, setLaidOut] = useState(false);

  useEffect(() => { void initPcPins(); }, []);

  const { data: rootData, error: rootError, refetch: retryRoots } = roots;
  const rows = useMemo(() => buildRows(pins, rootData, rootError, retryRoots, children),
    [pins, rootData, rootError, retryRoots, children]);
  useEffect(() => {
    setSelectOrder(rows.flatMap((r) =>
      r.kind === 'folder' ? [folderItem(r.folder)] : r.kind === 'file' ? [fileItem(r.root, r.entry)] : []));
  }, [rows]);
  // セッションとピンからの移動。親一覧の応答を順に辿るので、エラー行から再試行しても続きから開ける。
  useEffect(() => {
    if (!pending || !roots.data || !laidOut) return;
    let folder: PcFolder = { root: pending.root, path: '' };
    const segments = pending.path.split('/').filter(Boolean);
    const missing = () => {
      pcTree.set({ target: null });
      toast('指定したフォルダが見つかりません');
    };
    if (!roots.data.some((r) => r.id === pending.root)) return missing();
    for (let i = 0; i <= segments.length; i++) {
      const key = pcKey(folder);
      const q = children.get(key);
      if (!q) {
        // Strict Mode の再実行でも同じ場所を閉じない。
        if (!pcTree.get().open.some((f) => pcKey(f) === key)) togglePcFolder(folder);
        return;
      }
      if (i === segments.length) {
        const index = rows.findIndex((row) => row.key === key);
        if (index >= 0) list.current?.scrollToIndex({ index, animated: false });
        pcTree.set({ target: null });
        return;
      }
      if (!q.data || q.isError) return;
      const match = q.data.find((e) => e.dir && e.name === segments[i]) ??
        q.data.find((e) => e.dir && e.name.toLowerCase() === segments[i].toLowerCase());
      if (!match) return missing();
      folder = { root: pending.root, path: match.path };
    }
  }, [pending, roots.data, laidOut, children, rows]);

  function renderRow(row: Row) {
    const left = 16 + Math.min(row.depth, 6) * 16;
    const rowStyle = [styles.row, { height: rowHeight, paddingLeft: left }];
    if (row.kind === 'section' || row.kind === 'empty') return (
      <View style={rowStyle}>
        <Text style={[row.kind === 'section' ? styles.section : styles.secondary, { color: t.ink2 }]}>{row.label}</Text>
      </View>
    );
    if (row.kind === 'loading') return (
      <SkeletonGate>
        <View style={rowStyle}>
          <Skeleton width={16} height={16} radius={4} />
          <Skeleton width={20} height={20} radius={4} />
          <View style={styles.name}><SkeletonText style={{ fontSize: 16 }} chars={10} /></View>
        </View>
      </SkeletonGate>
    );
    if (row.kind === 'error') return (
      <Press style={rowStyle} accessibilityRole="button" accessibilityLabel={row.label + '、再試行'} onPress={row.retry}>
        <Text style={[styles.secondary, { color: t.ink2, flexShrink: 1 }]}>{row.label}</Text>
        <Text style={[styles.secondary, { color: t.fresh }]}>再試行</Text>
      </Press>
    );
    if (row.kind === 'file') {
      const { name, path, size, t: modified } = row.entry;
      const Icon = kindIcon(previewKind(name));
      const it = fileItem(row.root, row.entry);
      const checked = selecting && !!picked[itemKey(it)];
      const selected = selecting ? checked : sel?.kind === 'pc' && sel.root === row.root && sel.path === path;
      const open = () => openPcFile({ root: row.root, path, name, size, t: modified });
      return (
        <DragRow item={it} target={into(row.root, parentPath(path))} menu={manageItems(it, false)}>
        <RowMenu onPrimaryAction={() => pressItem(undefined, it, open)} items={manageItems(it, false)}>
          {(showMenu) => (
            <Press style={[rowStyle, selected && { backgroundColor: t.freshBg }]} accessibilityRole="button" accessibilityLabel={name}
              onPress={(e) => pressItem(e, it, open)} onLongPress={showMenu} delayLongPress={380}>
              {selecting ? <SelectMark on={checked} /> : <Icon size={20} color={selected ? t.fresh : t.ink2} strokeWidth={1.9} />}
              <View style={styles.name}><FileName name={name} style={{ color: selected ? t.fresh : t.ink, fontSize: 16 }} /></View>
              <Text style={[styles.secondary, { color: t.ink2 }]}>{ago(modified)}</Text>
            </Press>
          )}
        </RowMenu>
        </DragRow>
      );
    }
    if (row.kind !== 'pin' && row.kind !== 'folder') return null;
    const { folder } = row;
    const isPin = row.kind === 'pin';
    const Icon = isPin ? Pin : row.open ? FolderOpen : Folder;
    const Chevron = row.open ? ChevronDown : ChevronRight;
    const it = folderItem(folder);
    const checked = !isPin && selecting && !!picked[itemKey(it)];
    const marked = !isPin && selecting && !it.protect;
    const select = () => {
      if (isPin) pcTree.set({ target: { root: folder.root, path: folder.path } });
      else {
        pcTree.set({ target: null });
        togglePcFolder(folder);
      }
    };
    const press = (e?: Parameters<typeof pressItem>[0]) => (marked || !isPin ? pressItem(e, it, select) : select());
    const items: MenuItem[] = [{
      key: 'pin', label: pinned.has(pcKey(folder)) ? 'ピンを外す' : 'ピン留め',
      onSelect: () => void togglePcPin(folder),
    }, ...folderMenuItems({ kind: 'pc', root: folder.root, path: folder.path }, it)];
    return (
      <DragRow item={isPin ? null : it} target={into(folder.root, folder.path)} folder spring={isPin || row.open ? undefined : select} menu={items}>
      <RowMenu onPrimaryAction={() => press()} items={items}>
        {(showMenu) => (
          <Press style={[rowStyle, checked && { backgroundColor: t.freshBg }]} accessibilityRole="button" accessibilityLabel={folder.name}
            accessibilityState={isPin ? undefined : { expanded: row.open }}
            onPress={press} onLongPress={showMenu} delayLongPress={380}>
            {isPin ? null : marked ? (
              // 選択中は行のタップが選択になるので、開閉は矢印で行う
              <Press mode="dim" onPress={select} hitSlop={10} accessibilityLabel={row.open ? '閉じる' : '開く'}><Chevron size={16} color={t.ink2} /></Press>
            ) : <Chevron size={16} color={t.ink2} />}
            {marked ? <SelectMark on={checked} /> : <Icon size={20} color={isPin ? t.fresh : t.ink2} />}
            <View style={styles.name}><FileName name={folder.name} folder style={{ color: t.ink, fontSize: 16 }} /></View>
          </Press>
        )}
      </RowMenu>
      </DragRow>
    );
  }

  return (
    <DropArea root={null} top={insets.top + HEADER_H}>
    <FlatList
      ref={list} style={{ marginTop: insets.top + HEADER_H }}
      onLayout={() => setLaidOut(true)} data={rows} keyExtractor={(row) => row.key}
      renderItem={({ item }) => renderRow(item)}
      getItemLayout={(_, index) => ({ index, length: rowHeight, offset: rowHeight * index })}
      contentContainerStyle={{ paddingBottom: BAR_H + insets.bottom + 90 }}
      refreshing={refreshing}
      onRefresh={async () => {
        setRefreshing(true);
        try { await queryClient.refetchQueries({ queryKey: ['pcFiles'], type: 'active' }); }
        finally { setRefreshing(false); }
      }}
    />
    </DropArea>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 16 },
  section: { fontSize: 13, fontWeight: '700' },
  secondary: { fontSize: 13 },
  name: { flex: 1, minWidth: 0 },
});
