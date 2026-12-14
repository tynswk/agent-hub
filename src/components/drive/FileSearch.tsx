'use no memo';
// Google Drive・自宅PC・オフライン共通のファイル検索
import { FlashList } from '@shopify/flash-list';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Folder, Search, X } from 'lucide-react-native';
import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FileName, KindIcon, kindIcon } from '@/components/drive/parts';
import { FileRowSkeleton } from '@/components/drive/RecentList';
import { previewKind } from '@/components/pc/fileContent';
import { GlassMenu } from '@/components/GlassMenu';
import { Loader } from '@/components/Loader';
import { Press } from '@/components/Press';
import { SkeletonGate } from '@/components/Skeleton';
import { toast } from '@/components/Toast';
import { type DFile, FOLDER, reg, searchDrive } from '@/lib/drive/api';
import { ALL, driveUi, pinStore, revealDriveFolder, scopeId, searchLocalDrive, setScope } from '@/lib/drive/data';
import { type OfflineRec, offlineStore } from '@/lib/drive/offline';
import { useFileOpeners } from '@/lib/drive/open';
import { usePreviewSel } from '@/lib/drive/preview';
import { ago, fmtSize, freshness } from '@/lib/drive/util';
import {
  type PcSearchEntry,
  fileLocation,
  initPcPins,
  pcKey,
  pcTree,
  rootsQuery,
  searchPcFiles,
} from '@/lib/pcTree';
import { BAR_H, HEADER_H, useTheme } from '@/theme';

type SearchRow =
  | { kind: 'drive'; key: string; file: DFile }
  | { kind: 'pc'; key: string; entry: PcSearchEntry }
  | { kind: 'offline'; key: string; rec: OfflineRec };

type PcScope = { key: string; label: string; root?: string; path?: string };

const toOfflineFile = (r: OfflineRec): DFile =>
  reg.get(r.id) ?? {
    id: r.id,
    name: r.name,
    mimeType: r.mimeType,
    modifiedTime: r.t ? new Date(r.t).toISOString() : '',
    t: r.t ?? r.at,
    size: r.bytes,
    version: r.version,
    parents: [],
  };

export function FileSearch({
  onOpen,
  onClose,
}: {
  onOpen: (f: DFile) => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { place } = fileLocation.useStore();
  const ui = driveUi.useStore();
  const pins = pinStore.useStore().pins;
  const { list: offlineList } = offlineStore.useStore();
  const { pins: pcPins, open: pcOpen } = pcTree.useStore();
  const roots = useQuery({ ...rootsQuery, enabled: place === 'pc' });
  const { openPcFile } = useFileOpeners();
  const sel = usePreviewSel();

  const [query, setQuery] = useState(ui.query);
  const [fullText, setFullText] = useState(false);
  const [driveItems, setDriveItems] = useState<DFile[]>([]);
  const [pcItems, setPcItems] = useState<PcSearchEntry[]>([]);
  const [pcTruncated, setPcTruncated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (place === 'pc') void initPcPins();
  }, [place]);

  // 自宅PCの検索範囲候補（すべて・ピン留め・各ドライブ）
  const pcScopes = useMemo<PcScope[]>(() => {
    const out: PcScope[] = [{ key: 'all', label: 'すべて' }];
    for (const p of pcPins) {
      out.push({ key: 'pin:' + pcKey(p), label: p.name, root: p.root, path: p.path });
    }
    for (const r of roots.data ?? []) {
      out.push({ key: 'root:' + r.id, label: r.name, root: r.id, path: '' });
    }
    return out;
  }, [pcPins, roots.data]);

  const [pcScopeKey, setPcScopeKey] = useState<string>(() => {
    const firstOpen = pcOpen[0];
    return firstOpen ? 'root:' + firstOpen.root : 'all';
  });
  const pcScope = pcScopes.find((s) => s.key === pcScopeKey) ?? pcScopes[0];

  // Google Drive 検索（ローカル即時＋300ms デバウンス API）
  useEffect(() => {
    if (place !== 'google') return;
    driveUi.set({ query });
    const trimmed = query.trim();
    if (!trimmed) {
      setDriveItems([]);
      setLoading(false);
      setSearched(false);
      setError('');
      return;
    }
    // 本文検索でないときは手元キャッシュから 0ms で先行表示
    if (!fullText) {
      const local = searchLocalDrive(trimmed);
      if (local.length) setDriveItems(local);
    }
    setLoading(true);
    setError('');
    const ac = new AbortController();
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const sid = await scopeId(ui.scope);
          if (ac.signal.aborted) return;
          const res = await searchDrive(trimmed, sid, { fullText, signal: ac.signal });
          if (ac.signal.aborted) return;
          setDriveItems(res);
          setSearched(true);
        } catch (e) {
          if (ac.signal.aborted) return;
          console.warn('drive search', e);
          setError('検索できませんでした');
        } finally {
          if (!ac.signal.aborted) setLoading(false);
        }
      })();
    }, 300);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [place, query, ui.scope, fullText]);

  // 自宅PC 検索（300ms デバウンス API）
  useEffect(() => {
    if (place !== 'pc') return;
    const trimmed = query.trim();
    if (!trimmed) {
      setPcItems([]);
      setPcTruncated(false);
      setLoading(false);
      setSearched(false);
      setError('');
      return;
    }
    setLoading(true);
    setError('');
    const ac = new AbortController();
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const res = await searchPcFiles(
            trimmed,
            pcScope.root ? { root: pcScope.root, path: pcScope.path } : null,
            ac.signal,
          );
          if (ac.signal.aborted) return;
          setPcItems(res.entries);
          setPcTruncated(res.truncated);
          setSearched(true);
        } catch (e) {
          if (ac.signal.aborted) return;
          console.warn('pc search', e);
          setError('自宅PCを検索できませんでした');
        } finally {
          if (!ac.signal.aborted) setLoading(false);
        }
      })();
    }, 300);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [place, query, pcScope.root, pcScope.path]);

  // オフライン検索（即時ローカル絞り込み）
  const offlineMatches = useMemo(() => {
    if (place !== 'offline') return [];
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    return offlineList
      .filter((r) => {
        const lower = r.name.toLowerCase();
        return terms.every((term) => lower.includes(term));
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'ja'));
  }, [place, query, offlineList]);

  const rows = useMemo<SearchRow[]>(() => {
    if (place === 'google') {
      return driveItems.map((file) => {
        reg.set(file.id, file);
        return { kind: 'drive', key: 'd:' + file.id, file };
      });
    }
    if (place === 'pc') {
      return pcItems.map((entry) => ({
        kind: 'pc',
        key: `p:${entry.root}:${entry.path}`,
        entry,
      }));
    }
    return offlineMatches.map((rec) => ({ kind: 'offline', key: 'o:' + rec.id, rec }));
  }, [place, driveItems, pcItems, offlineMatches]);

  const trimmed = query.trim();
  const driveScopeItems = [...pins, ALL].map((o) => ({
    key: o,
    label: o,
    onSelect: () => setScope(o),
  }));

  const openDriveRow = (f: DFile) => {
    if (f.mimeType === FOLDER) {
      void revealDriveFolder(f)
        .then(onClose)
        .catch(() => toast('フォルダを開けませんでした'));
    } else {
      onOpen(f);
    }
  };

  const openPcRow = (entry: PcSearchEntry) => {
    if (entry.dir) {
      pcTree.set({ target: { root: entry.root, path: entry.path } });
      onClose();
    } else {
      openPcFile({ root: entry.root, path: entry.path, name: entry.name, size: entry.size, t: entry.t });
    }
  };

  return (
    <Animated.View entering={FadeIn.duration(140)} style={styles.flex}>
      <View style={[styles.barWrap, { paddingTop: insets.top + HEADER_H + 8, borderBottomColor: t.line }]}>
        <View style={[styles.inputRow, { backgroundColor: t.field, borderColor: t.glassBrd }]}>
          <Search size={17} color={t.ink2} />
          <TextInput
            ref={inputRef}
            autoFocus
            value={query}
            onChangeText={setQuery}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="ファイルを検索"
            style={[styles.input, { color: t.ink }]}
            selectionColor={t.fresh}
          />
          {loading && rows.length > 0 ? <Loader size={15} color={t.ink2} /> : null}
          {query ? (
            <Press
              mode="dim"
              onPress={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              style={styles.clear}
              accessibilityLabel="消去"
            >
              <X size={16} color={t.ink2} />
            </Press>
          ) : null}
        </View>

        {place === 'google' ? (
          <View style={styles.opts}>
            <GlassMenu items={driveScopeItems} selectedKey={ui.scope} width={240}>
              {(open) => (
                <Press
                  mode="dim"
                  onPress={open}
                  style={[styles.chip, { backgroundColor: t.field, borderColor: t.glassBrd }]}
                >
                  <Text style={[styles.chipText, { color: t.ink }]} numberOfLines={1}>
                    {ui.scope}
                  </Text>
                  <ChevronDown size={15} color={t.ink2} />
                </Press>
              )}
            </GlassMenu>
            <Press
              mode="dim"
              onPress={() => setFullText((v) => !v)}
              style={[
                styles.chip,
                {
                  backgroundColor: fullText ? t.freshBg : t.field,
                  borderColor: fullText ? t.fresh : t.glassBrd,
                },
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: fullText }}
            >
              <Text style={[styles.chipText, { color: fullText ? t.fresh : t.ink2 }]}>本文も</Text>
            </Press>
          </View>
        ) : place === 'pc' ? (
          <View style={styles.opts}>
            <GlassMenu
              items={pcScopes.map((s) => ({
                key: s.key,
                label: s.label,
                onSelect: () => setPcScopeKey(s.key),
              }))}
              selectedKey={pcScope.key}
              width={240}
            >
              {(open) => (
                <Press
                  mode="dim"
                  onPress={open}
                  style={[styles.chip, { backgroundColor: t.field, borderColor: t.glassBrd }]}
                >
                  <Text style={[styles.chipText, { color: t.ink }]} numberOfLines={1}>
                    {pcScope.label}
                  </Text>
                  <ChevronDown size={15} color={t.ink2} />
                </Press>
              )}
            </GlassMenu>
          </View>
        ) : null}
      </View>

      <FlashList
        data={rows}
        keyExtractor={(item) => item.key}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: 4, paddingBottom: BAR_H + insets.bottom + 110 }}
        ListEmptyComponent={
          !trimmed ? null : loading ? (
            <SkeletonGate>
              {Array.from({ length: 6 }, (_, i) => (
                <FileRowSkeleton key={i} />
              ))}
            </SkeletonGate>
          ) : error ? (
            <Text style={[styles.empty, { color: t.ink2 }]}>{error}</Text>
          ) : searched || place === 'offline' ? (
            <Text style={[styles.empty, { color: t.ink2 }]}>見つかりませんでした</Text>
          ) : null
        }
        ListFooterComponent={
          place === 'pc' && pcTruncated && rows.length > 0 ? (
            <Text style={[styles.footer, { color: t.ink2 }]}>上位 {rows.length} 件を表示</Text>
          ) : null
        }
        renderItem={({ item }) => {
          if (item.kind === 'drive') {
            const f = item.file;
            const isDir = f.mimeType === FOLDER;
            const fr = freshness(f.t);
            const selected = !isDir && sel?.kind === 'drive' && sel.id === f.id;
            return (
              <Press
                onPress={() => openDriveRow(f)}
                style={[styles.row, selected && { backgroundColor: t.freshBg }]}
              >
                <View style={styles.ico}>
                  {isDir ? (
                    <Folder size={20} color={t.ink2} strokeWidth={1.9} />
                  ) : (
                    <KindIcon file={f} color={fr === 'fresh' ? t.fresh : t.ink2} />
                  )}
                </View>
                <View style={styles.label}>
                  <FileName
                    name={f.name}
                    folder={isDir}
                    highlight={trimmed}
                    highlightColor={t.fresh}
                    style={[styles.name, { color: selected ? t.fresh : t.ink }]}
                  />
                  {f.path ? (
                    <Text style={[styles.path, { color: t.ink2 }]} numberOfLines={1}>
                      {f.path}
                    </Text>
                  ) : null}
                </View>
                <Text style={[styles.time, { color: fr === 'fresh' ? t.fresh : fr === 'warm' ? t.ink : t.ink2 }]}>
                  {ago(f.t)}
                </Text>
              </Press>
            );
          }

          if (item.kind === 'pc') {
            const e = item.entry;
            const Icon = e.dir ? Folder : kindIcon(previewKind(e.name));
            const selected = !e.dir && sel?.kind === 'pc' && sel.root === e.root && sel.path === e.path;
            const parent = e.path.includes('/') ? e.path.slice(0, e.path.lastIndexOf('/')) : '';
            const loc = parent ? `${e.rootName}/${parent}` : e.rootName;
            return (
              <Press
                onPress={() => openPcRow(e)}
                style={[styles.row, selected && { backgroundColor: t.freshBg }]}
              >
                <View style={styles.ico}>
                  <Icon size={20} color={selected ? t.fresh : t.ink2} strokeWidth={1.9} />
                </View>
                <View style={styles.label}>
                  <FileName
                    name={e.name}
                    folder={e.dir}
                    highlight={trimmed}
                    highlightColor={t.fresh}
                    style={[styles.name, { color: selected ? t.fresh : t.ink }]}
                  />
                  <Text style={[styles.path, { color: t.ink2 }]} numberOfLines={1}>
                    {loc}
                  </Text>
                </View>
                <Text style={[styles.time, { color: t.ink2 }]}>{ago(e.t)}</Text>
              </Press>
            );
          }

          const r = item.rec;
          const selected = sel?.kind === 'drive' && sel.id === r.id;
          return (
            <Press
              onPress={() => onOpen(toOfflineFile(r))}
              style={[styles.row, selected && { backgroundColor: t.freshBg }]}
            >
              <View style={styles.ico}>
                <KindIcon file={{ name: r.name, mimeType: r.mimeType, size: r.bytes }} color={t.ink2} />
              </View>
              <View style={styles.label}>
                <FileName
                  name={r.name}
                  highlight={trimmed}
                  highlightColor={t.fresh}
                  style={[styles.name, { color: selected ? t.fresh : t.ink }]}
                />
              </View>
              <Text style={[styles.time, { color: t.ink2 }]}>{fmtSize(r.bytes)}</Text>
            </Press>
          );
        }}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  barWrap: {
    paddingHorizontal: 14,
    paddingBottom: 10,
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  inputRow: {
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 12,
    paddingRight: 4,
    gap: 7,
  },
  input: { flex: 1, minWidth: 0, fontSize: 15.5, paddingVertical: 0, height: 38 },
  clear: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  opts: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chip: {
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    maxWidth: 200,
  },
  chipText: { fontSize: 13.5, fontWeight: '600', flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 9, gap: 12 },
  ico: { width: 24, alignItems: 'center' },
  label: { flex: 1, minWidth: 0 },
  name: { fontSize: 16 },
  path: { fontSize: 12.5, marginTop: 1 },
  time: { fontSize: 12.5, fontVariant: ['tabular-nums'] },
  empty: { padding: 24, fontSize: 15 },
  footer: { paddingHorizontal: 18, paddingVertical: 14, fontSize: 12.5 },
});
