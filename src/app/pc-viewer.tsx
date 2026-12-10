'use no memo';
import { router, useLocalSearchParams } from 'expo-router';
import { Share as ShareIcon, X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Alert, Platform, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FileName } from '@/components/drive/parts';
import { Loader } from '@/components/Loader';
import { PcPreview, PreviewStatus } from '@/components/pc/PcPreview';
import { temporaryFile } from '@/components/pc/fileContent';
import { Press } from '@/components/Press';
import { API_BASE } from '@/lib/api';
import { ago, fmtSize } from '@/lib/drive/util';
import { useTheme } from '@/theme';
import { useWindowControlsInset } from '../../modules/window-controls/src';

type Params = { root?: string; path?: string; name?: string; size?: string; t?: string };

function FileViewer({ root, path, name, size, t }: Params) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const wc = useWindowControlsInset();
  const withControls = wc.left > 0;
  const [attempt, setAttempt] = useState(0);
  const [sharing, setSharing] = useState(false);
  const shareRequest = useRef<AbortController | null>(null);
  useEffect(() => () => { shareRequest.current?.abort(); }, []);

  const fileName = path?.split(/[\\/]/).pop() || name || 'ファイル';
  const length = size && Number.isFinite(Number(size)) ? Number(size) : undefined;
  const modified = Number(t);
  const url = root && path && (Platform.OS === 'web' || API_BASE)
    ? `${API_BASE}/api/files/content?root=${encodeURIComponent(root)}&path=${encodeURIComponent(path)}`
    : '';
  const top = withControls ? 0 : insets.top;
  const headerH = withControls ? Math.max(52, wc.top) : 52 + top;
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

  return <View style={[styles.flex, { backgroundColor: theme.paper, paddingBottom: insets.bottom }]}>
    <View style={[styles.header, { paddingTop: top, minHeight: headerH, borderBottomColor: theme.line },
      withControls && { paddingLeft: wc.left + 8 }]}>
      <Press mode="dim" onPress={() => router.canGoBack() ? router.back() : router.replace('/drive')}
        style={styles.button} accessibilityRole="button" accessibilityLabel="閉じる">
        <X size={21} color={theme.ink} />
      </Press>
      <View style={styles.title}>
        <FileName name={fileName} style={{ color: theme.ink, fontSize: 16, fontWeight: '700' }} />
      </View>
      {Platform.OS === 'ios' && url ? <Press mode="dim" disabled={sharing} onPress={() => void share()}
        style={styles.button} accessibilityRole="button" accessibilityLabel="ファイルを保存・共有">
        {sharing ? <Loader size={20} /> : <ShareIcon size={20} color={theme.ink} />}
      </Press> : null}
    </View>
    {metadata ? <Text style={[styles.meta, { color: theme.ink2 }]}>{metadata}</Text> : null}
    {url ? <PcPreview key={attempt} url={url} name={fileName} size={length} retry={() => setAttempt(n => n + 1)} />
      : <PreviewStatus message="ファイルの場所を確認できませんでした" />}
  </View>;
}

export default function PcViewerRoute() {
  const params = useLocalSearchParams();
  const param = (value?: string | string[]) => typeof value === 'string' ? value : undefined;
  const root = param(params.root);
  const path = param(params.path);
  const t = param(params.t);
  return <FileViewer key={JSON.stringify([root, path, t])} root={root} path={path}
    t={t} name={param(params.name)} size={param(params.size)} />;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { flex: 1, minWidth: 0, paddingHorizontal: 6 },
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  meta: { fontSize: 13, paddingHorizontal: 16, paddingVertical: 8 },
});
