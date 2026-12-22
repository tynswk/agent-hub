'use no memo';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import * as Haptics from 'expo-haptics';
import { useFocusEffect } from 'expo-router';
import { ArrowDownToLine, ArrowUp, ChevronDown } from 'lucide-react-native';
import { type ComponentRef, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform, RefreshControl, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { type OpenMenu, driveFileItems, useFileMenu } from '@/components/drive/FileMenu';
import { DragRow, DropArea, nativeRowMenu } from '@/components/drive/dnd';
import { FileName, KindIcon, SelectMark } from '@/components/drive/parts';
import { GlassMenu } from '@/components/GlassMenu';
import { Press } from '@/components/Press';
import { Skeleton, SkeletonGate, SkeletonText } from '@/components/Skeleton';
import { type DFile, getRootId, reg } from '@/lib/drive/api';
import { startPoll } from '@/lib/drive/poll';
import { ALL, checkRecent, driveUi, loadRecent, pinStore, recentStore, setScope } from '@/lib/drive/data';
import { nowPlaying } from '@/lib/drive/media';
import { usePreviewSel } from '@/lib/drive/preview';
import { useOfflineRow } from '@/lib/drive/offline';
import type { Target } from '@/lib/drive/items';
import { pressItem, setSelectOrder, useSelected } from '@/lib/drive/select';
import { ago, freshness, groupOf } from '@/lib/drive/util';
import { BAR_H, HEADER_H, useTheme } from '@/theme';

type Item = { t: 'h'; key: string; label: string } | { t: 'row'; key: string; f: DFile };

export function useTick(ms: number) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setN((x) => x + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
  return n;
}

export function FileRow({
  f,
  chain,
  tree,
  indent = 0,
  onOpen,
  onMenu,
  target,
}: {
  f: DFile;
  target?: Target; // ツリーのみ。あるときだけドラッグできる
  chain?: string[]; // 上位フォルダのID（ツリーのみ）
  tree?: boolean;
  indent?: number;
  onOpen: (f: DFile) => void;
  onMenu?: OpenMenu;
}) {
  const t = useTheme();
  const off = useOfflineRow(f.id);
  const box = useRef<ComponentRef<typeof View>>(null);
  const playId = nowPlaying.useStore().id;
  const sel = usePreviewSel();
  const it = { kind: 'drive' as const, f, chain };
  const { on: selecting, checked } = useSelected(it);
  const selected = selecting ? checked : sel?.kind === 'drive' && sel.id === f.id;
  const fr = freshness(f.t);
  const playing = playId === f.id;
  const accent = playing || fr === 'fresh';
  const menu = !!onMenu;
  const body = (
    <View ref={box} collapsable={false} style={off.dim ? styles.dim : undefined}>
    <Press
      onPress={(e) => pressItem(e, it, () => onOpen(f))}
      onLongPress={
        menu
          ? () => {
              if (nativeRowMenu) return; // メニューは DragRow が出す。離したときに開かないよう長押しだけ受ける
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              box.current?.measureInWindow((x, y, w, h) => onMenu(it, { x, y, w, h }));
            }
          : undefined
      }
      delayLongPress={380}
      style={[styles.row, { paddingLeft: 18 + indent }, selected && { backgroundColor: t.freshBg }]}
    >
      <View style={styles.ico}>
        {selecting ? <SelectMark on={checked} /> : <KindIcon file={f} color={accent ? t.fresh : t.ink2} />}
      </View>
      <View style={styles.label}>
        <View style={styles.nameRow}>
          <FileName name={f.name} style={[styles.name, { color: playing ? t.fresh : t.ink }]} />
          {off.saved ? <ArrowDownToLine size={13} color={t.ink2} strokeWidth={2.2} /> : null}
        </View>
        {tree || !f.path ? null : (
          <Text style={[styles.path, { color: t.ink2 }]} numberOfLines={1}>
            {f.path}
          </Text>
        )}
      </View>
      <Text style={[styles.time, { color: accent ? t.fresh : fr === 'warm' ? t.ink : t.ink2 }]}>{ago(f.t)}</Text>
    </Press>
    {off.progress != null ? (
      <View
        style={[styles.prog, { left: 18 + indent, width: `${Math.max(2, off.progress * 100)}%`, backgroundColor: t.fresh }]}
      />
    ) : null}
    </View>
  );
  const items = menu && Platform.OS === 'ios' ? driveFileItems(it, off.saved || off.progress != null) : undefined;
  const row = (inner: ReactNode) => (
    <DragRow item={target ? it : null} target={target} menu={items}>
      {inner}
    </DragRow>
  );
  // 専用モジュールがない iOS（Expo Go など）は、行に重ねた UIMenu で代える
  if (items && !nativeRowMenu) {
    return row(
      <GlassMenu onPrimaryAction={() => pressItem(undefined, it, () => onOpen(f))} items={items}>
        {() => body}
      </GlassMenu>,
    );
  }
  return row(body);
}

// 行と同じ寸法の読み込み表示（treeRows：ツリーの行＝パスなし）
export function FileRowSkeleton({ indent = 0, tree }: { indent?: number; tree?: boolean }) {
  return (
    <View style={[styles.row, { paddingLeft: 18 + indent }]}>
      <View style={styles.ico}>
        <Skeleton width={20} height={20} radius={4} />
      </View>
      <View style={styles.label}>
        <SkeletonText style={styles.name} chars={13} />
        {tree ? null : (
          <View style={{ marginTop: 1 }}>
            <SkeletonText style={styles.path} chars={16} />
          </View>
        )}
      </View>
      <SkeletonText style={styles.time} chars={3} />
    </View>
  );
}

export function FileListSkeleton() {
  return (
    <SkeletonGate>
      <View style={{ paddingHorizontal: 18, paddingTop: 14, paddingBottom: 4 }}>
        <SkeletonText style={styles.groupText} chars={3} />
      </View>
      {Array.from({ length: 9 }, (_, i) => (
        <FileRowSkeleton key={i} />
      ))}
    </SkeletonGate>
  );
}

export function RecentList({ onOpen }: { onOpen: (f: DFile) => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const ui = driveUi.useStore();
  const rs = recentStore.useStore();
  const pins = pinStore.useStore().pins;
  const tick = useTick(30_000);
  const [refreshing, setRefreshing] = useState(false);
  const listRef = useRef<FlashListRef<Item>>(null);
  const { onMenu, menu: fileMenu } = useFileMenu();

  useEffect(() => {
    void loadRecent();
  }, []);
  // 見えている間だけ新着を見る（Wi-Fi 15秒・モバイル60秒）
  useFocusEffect(
    useCallback(() => {
      const stop = startPoll(checkRecent);
      const s = AppState.addEventListener('change', (st) => {
        if (st === 'active') void checkRecent();
      });
      return () => {
        stop();
        s.remove();
      };
    }, []),
  );

  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    let g = '';
    for (const f of rs.items ?? []) {
      reg.set(f.id, f);
      const gg = groupOf(f.t);
      if (gg !== g) {
        g = gg;
        out.push({ t: 'h', key: 'h-' + gg, label: gg });
      }
      out.push({ t: 'row', key: f.id, f });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rs.items, tick]);

  useEffect(() => {
    setSelectOrder(items.flatMap((i) => (i.t === 'row' ? [{ kind: 'drive' as const, f: i.f }] : [])));
  }, [items]);
  // 外から落としたファイルは＋ボタンと同じくマイドライブ直下へ
  const [rootId, setRootId] = useState('');
  useEffect(() => {
    getRootId().then(setRootId, () => undefined);
  }, []);

  const scopeItems = [...pins, ALL].map((o) => ({
    key: o,
    label: o,
    onSelect: () => setScope(o),
  }));

  const showNewer = async () => {
    Haptics.selectionAsync();
    await loadRecent(true);
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  };

  const header = (
    <View style={styles.controls}>
      <GlassMenu items={scopeItems} selectedKey={ui.scope} width={250}>
        {(open) => (
          <Press
            mode="dim"
            onPress={open}
            style={[styles.scope, { backgroundColor: t.field, borderColor: t.glassBrd }]}
          >
            <Text style={[styles.scopeText, { color: t.ink }]} numberOfLines={1}>
              {ui.scope}
            </Text>
            <ChevronDown size={16} color={t.ink2} />
          </Press>
        )}
      </GlassMenu>
    </View>
  );

  return (
    <DropArea root={rootId ? { loc: { kind: 'drive', id: rootId }, chain: [rootId] } : null} top={insets.top + HEADER_H}>
      <FlashList
        ref={listRef}
        data={items}
        extraData={tick}
        keyExtractor={(i) => i.key}
        getItemType={(i) => i.t}
        ListHeaderComponent={header}
        ListEmptyComponent={
          rs.items && !rs.loading ? (
            <Text style={[styles.empty, { color: t.ink2 }]}>ファイルはありません</Text>
          ) : (
            <FileListSkeleton />
          )
        }
        renderItem={({ item }) =>
          item.t === 'h' ? (
            <Text style={[styles.group, { color: t.ink2 }]}>{item.label}</Text>
          ) : (
            <FileRow f={item.f} onOpen={onOpen} onMenu={onMenu} />
          )
        }
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingTop: insets.top + HEADER_H + 8,
          paddingBottom: BAR_H + insets.bottom + 110,
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await loadRecent(true);
              setRefreshing(false);
            }}
            progressViewOffset={insets.top + HEADER_H}
            tintColor={t.ink2}
          />
        }
      />
      {fileMenu}
      {rs.pending > 0 ? (
        <Animated.View
          entering={FadeIn.duration(140)}
          exiting={FadeOut.duration(120)}
          style={[styles.pillWrap, { top: insets.top + HEADER_H + 8 + 38 + 8 }]}
        >
          <Press
            onPress={showNewer}
            style={[styles.pill, { backgroundColor: t.paper2, borderColor: t.glassBrd }]}
          >
            <ArrowUp size={15} color={t.fresh} strokeWidth={2.4} />
            <Text style={[styles.pillText, { color: t.fresh }]}>新着 {rs.pending} 件</Text>
          </Press>
        </Animated.View>
      ) : null}
    </DropArea>
  );
}

const styles = StyleSheet.create({
  controls: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingBottom: 6 },
  scope: {
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    paddingLeft: 13,
    paddingRight: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    maxWidth: 220,
  },
  scopeText: { fontSize: 14, fontWeight: '600', flexShrink: 1 },
  group: { fontSize: 12.5, fontWeight: '700', paddingHorizontal: 18, paddingTop: 14, paddingBottom: 4 },
  groupText: { fontSize: 12.5, fontWeight: '700' },
  dim: { opacity: 0.4 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  prog: { position: 'absolute', bottom: 0, height: 2, borderRadius: 1 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 9, gap: 12 },
  ico: { width: 24, alignItems: 'center' },
  label: { flex: 1, minWidth: 0 },
  name: { fontSize: 16 },
  path: { fontSize: 12.5, marginTop: 1 },
  time: { fontSize: 12.5, fontVariant: ['tabular-nums'] },
  empty: { padding: 24, fontSize: 15 },
  pillWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pill: {
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  pillText: { fontSize: 14, fontWeight: '700' },
});
