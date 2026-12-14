'use no memo';
// 自宅PCのファイルのビューア。全画面ルート（/pc-viewer）と、ファイルタブの右ペインの両方で使う
import { router } from 'expo-router';
import { Maximize2, Search, Share as ShareIcon, X } from 'lucide-react-native';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Alert, Platform, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { InFileSearchBar } from '@/components/drive/InFileSearchBar';
import { FileName } from '@/components/drive/parts';
import { Loader } from '@/components/Loader';
import { PcPreview, PreviewStatus } from '@/components/pc/PcPreview';
import { previewKind, temporaryFile } from '@/components/pc/fileContent';
import { GlassButton } from '@/components/Glass';
import { API_BASE } from '@/lib/api';
import { ago, fmtSize } from '@/lib/drive/util';
import { useFileOpeners } from '@/lib/drive/open';
import { useSelectPreview } from '@/lib/drive/preview';
import { PaneCtx, useControlsInset } from '@/lib/layout';
import { HEADER_H, useTheme } from '@/theme';

export type PcParams = { root?: string; path?: string; name?: string; size?: string; t?: string };

export function PcFileViewer({ root, path, name, size, t }: PcParams) {
  const theme = useTheme();
  const selectPreview = useSelectPreview();
  const { openPcFile } = useFileOpeners();
  const insets = useSafeAreaInsets();
  const embedded = useContext(PaneCtx).embedded;
  const wc = useControlsInset();
  const withControls = wc.active;
  const [attempt, setAttempt] = useState(0);
  const [sharing, setSharing] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchIndex, setSearchIndex] = useState(0);
  const [matchCount, setMatchCount] = useState(0);
  const shareRequest = useRef<AbortController | null>(null);
  useEffect(() => () => { shareRequest.current?.abort(); }, []);

  const fileName = path?.split(/[\\/]/).pop() || name || 'ファイル';
  const length = size && Number.isFinite(Number(size)) ? Number(size) : undefined;
  const modified = Number(t);
  const url = root && path && (Platform.OS === 'web' || API_BASE)
    ? `${API_BASE}/api/files/content?root=${encodeURIComponent(root)}&path=${encodeURIComponent(path)}`
    : '';
  const kind = previewKind(fileName);
  const canSearch = !!url && (kind === 'md' || kind === 'code' || kind === 'html');
  const handleMatchCount = useCallback((n: number) => {
    setMatchCount(n);
    setSearchIndex((cur) => (n === 0 ? 0 : Math.min(cur, n - 1)));
  }, []);
  const stepMatch = (delta: number) => {
    if (matchCount <= 0) return;
    setSearchIndex((cur) => (cur + delta + matchCount) % matchCount);
  };
  const top = insets.top;
  // 右ペインの中は、左のヘッダ（ScreenShell）と高さを揃える
  const base = embedded ? HEADER_H : 52;
  const headerH = base + top;
  const metadata = [modified > 0 ? ago(modified) + 'に更新' : '', fmtSize(length)].filter(Boolean).join(' ・ ');

  async function share() {
    if (!url || shareRequest.current) return;
    const request = new AbortController();
    shareRequest.current = request;
    setSharing(true);
    try {
      const downloaded = await temporaryFile(url, fileName, request.signal);
      try {
        if (!request.signal.aborted) await Share.share({ url: downloaded.file.uri });
      } finally {
        downloaded.dispose();
      }
    } catch (e) {
      if (!request.signal.aborted) {
        Alert.alert('保存・共有できませんでした', e instanceof Error ? e.message : undefined, [
          { text: '閉じる', style: 'cancel' },
          { text: '再試行', onPress: () => void share() },
        ]);
      }
    } finally {
      shareRequest.current = null;
      if (!request.signal.aborted) setSharing(false);
    }
  }

  return <View style={[styles.flex, { backgroundColor: theme.paper, paddingBottom: embedded ? 0 : insets.bottom }]}>
    <View style={[styles.header, { paddingTop: top, minHeight: headerH, borderBottomColor: theme.line },
      withControls && { paddingLeft: wc.left + 8 }]}>
      <GlassButton radius={22} border={false}
        onPress={() => embedded ? selectPreview(null) : router.canGoBack() ? router.back() : router.replace('/drive')}
        style={styles.button} accessibilityRole="button" accessibilityLabel="閉じる">
        <X size={21} color={theme.ink} />
      </GlassButton>
      <View style={styles.title}>
        <FileName name={fileName} style={{ color: theme.ink, fontSize: 16, fontWeight: '700' }} />
      </View>
      {canSearch ? <GlassButton radius={22} border={false} onPress={() => {
        setSearching((v) => {
          if (v) {
            setSearchQuery('');
            setSearchIndex(0);
          }
          return !v;
        });
      }} style={styles.button} accessibilityRole="button" accessibilityLabel={searching ? '検索を閉じる' : 'ファイル内を検索'}>
        <Search size={19} color={searching ? theme.fresh : theme.ink} />
      </GlassButton> : null}
      {embedded && root && path ? <GlassButton radius={22} border={false} onPress={() => openPcFile({ root, path, name: fileName, size: length, t: modified > 0 ? modified : undefined }, true)}
        style={styles.button} accessibilityRole="button" accessibilityLabel="全画面で開く">
        <Maximize2 size={19} color={theme.ink} />
      </GlassButton> : null}
      {Platform.OS === 'ios' && url ? <GlassButton radius={22} border={false} disabled={sharing} onPress={() => void share()}
        style={styles.button} accessibilityRole="button" accessibilityLabel="ファイルを保存・共有">
        {sharing ? <Loader size={20} /> : <ShareIcon size={20} color={theme.ink} />}
      </GlassButton> : null}
    </View>
    {searching && canSearch ? (
      <InFileSearchBar
        query={searchQuery}
        onChangeQuery={(q) => {
          setSearchQuery(q);
          setSearchIndex(0);
        }}
        total={matchCount}
        current={searchIndex}
        onPrev={() => stepMatch(-1)}
        onNext={() => stepMatch(1)}
        onClose={() => {
          setSearching(false);
          setSearchQuery('');
          setSearchIndex(0);
        }}
      />
    ) : null}
    {metadata ? <Text style={[styles.meta, { color: theme.ink2 }]}>{metadata}</Text> : null}
    {url ? (
      <PcPreview
        key={attempt}
        url={url}
        name={fileName}
        size={length}
        retry={() => setAttempt(n => n + 1)}
        searchQuery={searching ? searchQuery : ''}
        searchIndex={searchIndex}
        onMatchCount={handleMatchCount}
      />
    ) : <PreviewStatus message="ファイルの場所を確認できませんでした" />}
  </View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { flex: 1, minWidth: 0, paddingHorizontal: 6 },
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  meta: { fontSize: 13, paddingHorizontal: 16, paddingVertical: 8 },
});
