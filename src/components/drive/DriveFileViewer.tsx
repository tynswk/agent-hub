'use no memo';
// Drive ファイルのビューア。全画面ルート（/viewer）と、ファイルタブの右ペインの両方で使う
import { StatusBar } from 'expo-status-bar';
import { useContext, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ImageBody, MediaBody, OpenInDrive, PdfBody } from '@/components/drive/Bodies';
import { DocViewer } from '@/components/drive/DocViewer';
import { FullscreenExitButton, ViewerHeader } from '@/components/drive/ViewerHeader';
import { BodySkeleton } from '@/components/Skeleton';
import { toast } from '@/components/Toast';
import { useDiscardGuard } from '@/lib/discard';
import { type DFile, getMeta, reg } from '@/lib/drive/api';
import { useFileOpeners } from '@/lib/drive/open';
import { useSelectPreview } from '@/lib/drive/preview';
import { ago, fmtSize, freshness, kindOf } from '@/lib/drive/util';
import { PaneCtx } from '@/lib/layout';
import { useTheme } from '@/theme';

// 閉じる以外の操作がない種別（画像・PDF・動画・音声・その他）
function SimpleViewer({ file }: { file: DFile }) {
  const t = useTheme();
  const embedded = useContext(PaneCtx).embedded;
  const guard = useDiscardGuard(false);
  const selectPreview = useSelectPreview();
  const { openViewer } = useFileOpeners();
  const close = embedded ? () => selectPreview(null) : guard.close;
  const [fullscreen, setFullscreen] = useState(false);
  const k = kindOf(file);
  const fr = freshness(file.t);
  const canFullscreen = (k === 'pdf' || k === 'image') && !embedded;
  return (
    <View style={{ flex: 1, backgroundColor: t.paper }}>
      <StatusBar style={t.dark ? 'light' : 'dark'} hidden={fullscreen} />
      {!fullscreen ? (
        <>
          <ViewerHeader
            file={file}
            onClose={close}
            onFullscreen={canFullscreen ? () => setFullscreen(true) : undefined}
            onExpand={embedded ? () => openViewer(file, true) : undefined}
          />
          <View style={styles.sub}>
            <Text style={[styles.meta, { color: fr === 'fresh' ? t.fresh : t.ink2 }]} numberOfLines={1}>
              {ago(file.t)}に更新{file.size != null ? ` ・ ${fmtSize(file.size)}` : ''}
            </Text>
          </View>
        </>
      ) : null}
      <View style={{ flex: 1 }}>
        {k === 'image' ? (
          <ImageBody file={file} />
        ) : k === 'pdf' ? (
          <PdfBody file={file} />
        ) : k === 'video' || k === 'audio' ? (
          <MediaBody file={file} />
        ) : (
          <OpenInDrive file={file} />
        )}
      </View>
      {fullscreen ? <FullscreenExitButton onPress={() => setFullscreen(false)} /> : null}
    </View>
  );
}

export function DriveFileViewer({ id }: { id: string }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const embedded = useContext(PaneCtx).embedded;
  const [file, setFile] = useState<DFile | null>(() => reg.get(id) ?? null);
  useEffect(() => {
    if (file) return;
    getMeta(id)
      .then((f) => {
        reg.set(f.id, f);
        setFile(f);
      })
      .catch(() => toast('読み込めませんでした'));
  }, [id, file]);

  if (!file) {
    return (
      <View style={{ flex: 1, backgroundColor: t.paper, paddingTop: embedded ? 0 : insets.top + 52 }}>
        <BodySkeleton />
      </View>
    );
  }
  const k = kindOf(file);
  if (k === 'md' || k === 'code' || k === 'html') return <DocViewer file={file} kind={k} />;
  return <SimpleViewer file={file} />;
}

const styles = StyleSheet.create({
  sub: { paddingHorizontal: 16, paddingVertical: 8 },
  meta: { fontSize: 13 },
});
