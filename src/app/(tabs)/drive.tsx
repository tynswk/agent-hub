'use no memo';
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronDown, Clock, FolderInput, FolderTree, Plus, Search, Trash2, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FileOpsHost } from '@/components/drive/FileOpsHost';
import { FileSearch } from '@/components/drive/FileSearch';
import { OfflineList } from '@/components/drive/OfflineList';
import { PreviewPane } from '@/components/drive/PreviewPane';
import { FileListSkeleton, RecentList } from '@/components/drive/RecentList';
import { PcTreeList } from '@/components/drive/PcTreeList';
import { TreeList } from '@/components/drive/TreeList';
import { GlassButton } from '@/components/Glass';
import { GlassMenu } from '@/components/GlassMenu';
import { Loader } from '@/components/Loader';
import { Press } from '@/components/Press';
import { ScreenShell } from '@/components/ScreenShell';
import { toast } from '@/components/Toast';
import { findByPath, getMeta } from '@/lib/drive/api';
import { authStore, login } from '@/lib/drive/auth';
import { driveUi, initDriveUi } from '@/lib/drive/data';
import { driveRootItems, moveItems, trashItems } from '@/lib/drive/ops';
import { clearSel, selStore } from '@/lib/drive/select';
import { useFileOpeners } from '@/lib/drive/open';
import { useLayoutClass, useWindowSize } from '@/lib/layout';
import { fileLocation, pcTree } from '@/lib/pcTree';
import { HEADER_H, useTheme } from '@/theme';

function LoginView() {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  return (
    <View style={styles.center}>
      <Press
        onPress={async () => {
          if (busy) return;
          setBusy(true);
          try {
            await login();
          } catch (e) {
            console.warn('login', e);
            toast('ログインできませんでした');
          } finally {
            setBusy(false);
          }
        }}
        style={[styles.loginBtn, { backgroundColor: t.field, borderColor: t.glassBrd }]}
      >
        {busy ? <Loader size={18} /> : null}
        <Text style={[styles.loginText, { color: t.ink }]}>Google でログイン</Text>
      </Press>
    </View>
  );
}

export default function DriveScreen() {
  const t = useTheme();
  const { openFile } = useFileOpeners();
  const insets = useSafeAreaInsets();
  const split = useLayoutClass() !== 'compact';
  const { width } = useWindowSize();
  const tight = (split ? TREE_W : width) < 400;
  const auth = authStore.useStore();
  const ui = driveUi.useStore();
  const params = useLocalSearchParams<{ id?: string; path?: string; pcRoot?: string; pcPath?: string }>();
  const { place } = fileLocation.useStore();
  const [searching, setSearching] = useState(false);
  const sel = selStore.useStore();
  // 一覧が替わったら選択を持ち越さない
  useEffect(() => clearSel, [place, ui.mode, ui.scope, searching]);

  useEffect(() => {
    void initDriveUi({ keepPlace: !!(params.id || params.path || params.pcRoot) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (params.id || params.path) {
      fileLocation.set({ place: 'google' });
    } else if (typeof params.pcRoot === 'string' && params.pcRoot) {
      pcTree.set({ target: { root: params.pcRoot, path: typeof params.pcPath === 'string' ? params.pcPath : '' } });
      fileLocation.set({ place: 'pc' });
      router.setParams({ pcRoot: undefined, pcPath: undefined });
    }
  }, [params.id, params.path, params.pcRoot, params.pcPath]);

  // agenthub://drive?path=… / ?id=…（id 優先）。未ログインならログイン後に開く
  useEffect(() => {
    if (auth.status !== 'in') return;
    const id = typeof params.id === 'string' ? params.id : '';
    const path = typeof params.path === 'string' ? params.path : '';
    if (!id && !path) return;
    router.setParams({ id: undefined, path: undefined, pcRoot: undefined, pcPath: undefined });
    (async () => {
      try {
        const f = id ? await getMeta(id) : await findByPath(path);
        if (!f) toast('指定したファイルが見つかりません');
        else openFile(f);
      } catch (e) {
        console.warn('deeplink', e);
        toast('ファイルを開けませんでした');
      }
    })();
  }, [auth.status, params.id, params.path, openFile]);

  const places: { key: 'google' | 'pc' | 'offline'; label: string }[] = [
    { key: 'google', label: 'Google Drive' },
    { key: 'pc', label: '自宅PC' },
    ...(Platform.OS === 'web' ? [] : [{ key: 'offline' as const, label: 'オフライン' }]),
  ];
  const canSearch = place !== 'google' || auth.status === 'in';
  const showSearch = searching && canSearch;
  const locationName = places.find((p) => p.key === place)?.label ?? 'Google Drive';
  const shell = (
    <ScreenShell
      title={sel.on ? (
        <View style={styles.menu}>
          <GlassButton radius={20} border={false} onPress={clearSel} style={styles.searchBtn} accessibilityLabel="選択を解除">
            <X size={20} color={t.ink} strokeWidth={2} />
          </GlassButton>
          <Text style={[styles.place, { color: t.ink }]}>{Object.keys(sel.items).length} 件</Text>
        </View>
      ) : (
        <GlassMenu selectedKey={place} width={190} style={styles.shrink} items={places.map(({ key, label }) => ({
          key, label, onSelect: () => { pcTree.set({ target: null }); fileLocation.set({ place: key }); },
        }))}>
          {(open) => (
            <Press mode="dim" onPress={open} style={styles.menu} accessibilityRole="button" accessibilityLabel={'場所、' + locationName}>
              <Text style={[styles.place, styles.shrink, { color: t.ink }]} numberOfLines={1}>{locationName}</Text>
              <ChevronDown size={18} color={t.ink2} />
            </Press>
          )}
        </GlassMenu>
      )}
      right={
        sel.on ? (
          <View style={styles.rightRow}>
            <GlassButton radius={20} border={false} onPress={() => void moveItems(Object.values(sel.items))} style={styles.searchBtn} accessibilityLabel="移動">
              <FolderInput size={19} color={t.ink} strokeWidth={2} />
            </GlassButton>
            <GlassButton radius={20} border={false} onPress={() => void trashItems(Object.values(sel.items))} style={styles.searchBtn} accessibilityLabel="ゴミ箱に入れる">
              <Trash2 size={19} color={t.red} strokeWidth={2} />
            </GlassButton>
          </View>
        ) : canSearch ? (
          <View style={styles.rightRow}>
            {!showSearch && place === 'google' && auth.status === 'in' ? <DriveMenu mode={ui.mode} tight={tight} /> : null}
            {!showSearch && place === 'google' && auth.status === 'in' ? <AddMenu /> : null}
            <GlassButton
              radius={20}
              border={false}
              onPress={() => {
                if (showSearch) driveUi.set({ query: '' });
                setSearching((v) => !v);
              }}
              style={styles.searchBtn}
              accessibilityLabel={showSearch ? '検索を閉じる' : 'ファイルを検索'}
            >
              {showSearch ? <X size={20} color={t.ink} strokeWidth={2} /> : <Search size={19} color={t.ink} strokeWidth={2} />}
            </GlassButton>
          </View>
        ) : undefined
      }
    >
      {!ui.ready ? null
        : showSearch ? <FileSearch onOpen={openFile} onClose={() => setSearching(false)} />
        : place === 'pc' ? <PcTreeList />
        : place === 'offline' ? <OfflineList />
        : auth.status === 'out' ? <LoginView />
        : auth.status === 'loading' ? <View style={{ paddingTop: insets.top + HEADER_H + 8 }}><FileListSkeleton /></View>
        : ui.mode === 'recent' ? <RecentList onOpen={openFile} /> : <TreeList onOpen={openFile} />}
    </ScreenShell>
  );
  // medium・wide：左にツリー、右にプレビュー
  if (!split) return <>{shell}<FileOpsHost /></>;
  return (
    <View style={styles.split}>
      <View style={styles.tree}>{shell}</View>
      <PreviewPane left={TREE_W} />
      <FileOpsHost />
    </View>
  );
}

// ＋：マイドライブ直下に作成・アップロード
function AddMenu() {
  const t = useTheme();
  return (
    <GlassMenu width={240} items={driveRootItems()}>
      {(open) => (
        <GlassButton radius={20} border={false} onPress={open} style={styles.searchBtn} accessibilityLabel="追加">
          <Plus size={21} color={t.ink} strokeWidth={2} />
        </GlassButton>
      )}
    </GlassMenu>
  );
}

// tight：場所の名前と3つのボタンが並びきらない幅では、文字の代わりにアイコンだけにする
function DriveMenu({ mode, tight }: { mode: 'recent' | 'tree'; tight: boolean }) {
  const t = useTheme();
  const label = mode === 'recent' ? '最近の項目' : 'ツリー';
  const Icon = mode === 'recent' ? Clock : FolderTree;
  return (
    <GlassMenu
      selectedKey={mode}
      items={[
        { key: 'recent', label: '最近の項目', onSelect: () => driveUi.set({ mode: 'recent' }) },
        { key: 'tree', label: 'ツリー', onSelect: () => driveUi.set({ mode: 'tree' }) },
      ]}
      width={190}
    >
      {(open) => tight ? (
        <GlassButton radius={20} border={false} onPress={open} style={styles.searchBtn} accessibilityLabel={'Google Driveの表示、' + label}>
          <Icon size={19} color={t.ink} strokeWidth={2} />
        </GlassButton>
      ) : (
        <Press mode="dim" onPress={open} style={styles.menu} accessibilityRole="button" accessibilityLabel="Google Driveの表示">
          <Text style={[styles.loginText, { color: t.ink }]}>{label}</Text>
          <ChevronDown size={16} color={t.ink2} />
        </Press>
      )}
    </GlassMenu>
  );
}

const TREE_W = 340;

const styles = StyleSheet.create({
  split: { flex: 1, flexDirection: 'row' },
  tree: { width: TREE_W },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  loginBtn: {
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 26,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  loginText: { fontSize: 16, fontWeight: '600' },
  menu: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5 },
  place: { fontSize: 20, fontWeight: '700' },
  shrink: { flexShrink: 1, minWidth: 0 },
  rightRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  searchBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
