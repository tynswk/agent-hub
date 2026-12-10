'use no memo';
// 画像・PDF・動画/音声・その他のビューア本体
import { Image } from 'expo-image';
import { ExternalLink, Music, Pause, Play } from 'lucide-react-native';
import { router } from 'expo-router';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { AbEditBar, LoopButton, SeekBar, SpeedSlider } from '@/components/drive/AudioControls';
import { SkipButton } from '@/components/drive/SkipButton';
import { VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { WebView } from 'react-native-webview';
import { Loader } from '@/components/Loader';
import { Press } from '@/components/Press';
import { toast } from '@/components/Toast';
import { type DFile, DriveError, authHeaders, contentUrl, downloadToCache, getVersion } from '@/lib/drive/api';
import { localBody, refreshSavedNow } from '@/lib/drive/offline';
import { exitAbEdit, media, openMedia, togglePlay } from '@/lib/drive/media';
import { useTheme } from '@/theme';

export const driveUrl = (f: DFile) => `https://drive.google.com/file/d/${encodeURIComponent(f.id)}/view`;

export function OpenInDrive({ file }: { file: DFile }) {
  const t = useTheme();
  return (
    <View style={styles.center}>
      <Press
        onPress={() => void Linking.openURL(driveUrl(file))}
        style={[styles.btn, { backgroundColor: t.field, borderColor: t.glassBrd }]}
      >
        <ExternalLink size={18} color={t.ink} />
        <Text style={[styles.btnText, { color: t.ink }]}>Driveで開く</Text>
      </Press>
    </View>
  );
}

export function ImageBody({ file }: { file: DFile }) {
  const t = useTheme();
  const win = useWindowDimensions();
  const [box, setBox] = useState({ w: win.width, h: win.height });
  const [headers, setHeaders] = useState<Record<string, string> | null>(null);
  const [localUri, setLocalUri] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      // 手元（オフライン保存）があれば認証を呼ばずにそれを出す
      const local = process.env.EXPO_PUBLIC_DRIVE_MOCK === '1' ? undefined : await localBody(file.id);
      if (!live) return;
      if (local?.offline) return setLocalUri(local.path);
      setHeaders(await authHeaders());
    })().catch(() => toast('読み込めませんでした'));
    return () => {
      live = false;
    };
  }, [file.id]);
  if (!headers && !localUri) {
    return (
      <View style={{ padding: 26, alignItems: 'flex-start' }}>
        <Loader />
      </View>
    );
  }
  const source =
    process.env.EXPO_PUBLIC_DRIVE_MOCK === '1'
      ? (require('../../../assets/icon.png') as number)
      : localUri
        ? { uri: localUri }
        : { uri: contentUrl(file.id), headers: headers ?? undefined };
  return (
    <ScrollView
      maximumZoomScale={6}
      minimumZoomScale={1}
      centerContent
      showsVerticalScrollIndicator={false}
      showsHorizontalScrollIndicator={false}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (width > 0 && height > 0) setBox({ w: width, h: height });
      }}
      contentContainerStyle={{ alignItems: 'center', justifyContent: 'center', minHeight: box.h }}
      style={{ flex: 1, backgroundColor: t.paper }}
    >
      <Image
        source={source}
        contentFit="contain"
        style={{ width: box.w, height: box.h }}
        onError={() => toast('読み込めませんでした')}
        accessibilityLabel={file.name}
      />
    </ScrollView>
  );
}

export function PdfBody({ file }: { file: DFile }) {
  const t = useTheme();
  const [shown, setShown] = useState<{ uri: string; v: string } | null>(null);
  const uri = shown?.uri ?? null;
  useEffect(() => {
    if (Platform.OS === 'android') return; // Android の WebView は PDF を描けない
    let live = true;
    (async () => {
      // 手元があれば先に出し、版の確認は裏で。違えば取り直して差し替える
      const local = await localBody(file.id);
      if (local && live) setShown({ uri: local.path, v: local.version });
      try {
        const m = await getVersion(file.id);
        if (local && local.version === m.version) return;
        const path = local?.offline ? await refreshSavedNow(file) : await downloadToCache(file, 'pdf', m.version);
        if (path && live) setShown({ uri: path, v: m.version });
      } catch (e) {
        console.warn('pdf', e);
        if (!local || e instanceof DriveError) toast('読み込めませんでした');
      }
    })();
    return () => {
      live = false;
    };
  }, [file]);
  if (Platform.OS === 'android') return <OpenInDrive file={file} />;
  if (!uri) {
    return (
      <View style={{ padding: 26, alignItems: 'flex-start' }}>
        <Loader />
      </View>
    );
  }
  return (
    <WebView
      key={shown?.v}
      source={{ uri }}
      originWhitelist={['file://*']}
      allowFileAccess
      allowingReadAccessToURL={uri.slice(0, uri.lastIndexOf('/') + 1)}
      style={{ flex: 1, backgroundColor: t.paper }}
    />
  );
}

export function MediaBody({ file }: { file: DFile }) {
  const t = useTheme();
  const m = media.useStore();
  const isVideo = file.mimeType.startsWith('video/');
  useEffect(() => {
    media.set({ viewerOpen: true });
    void openMedia(file);
    return () => {
      media.set({ viewerOpen: false });
      exitAbEdit();
    };
  }, [file]);
  const mine = m.file?.id === file.id;
  const closeViewer = () => {
    if (router.canGoBack()) router.back();
  };
  // ジャケット領域を下へ引いて畳む（fullScreenModal は OS の下スワイプで閉じないため自前）
  const down = usePanGesture({
    activeOffsetY: [-12, 12],
    failOffsetX: [-16, 16],
    onDeactivate: (e) => {
      'worklet';
      if (e.translationY > 80) scheduleOnRN(closeViewer);
    },
  });
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
      {isVideo ? (
        m.player && mine ? (
          <VideoView
            player={m.player}
            style={styles.video}
            contentFit="contain"
            nativeControls
            allowsPictureInPicture
            startsPictureInPictureAutomatically
          />
        ) : (
          <View style={[styles.video, { backgroundColor: '#000' }]} />
        )
      ) : (
        <GestureDetector gesture={down}>
          <View style={styles.artArea}>
            <View style={[styles.art, { backgroundColor: t.field, borderColor: t.glassBrd }]}>
              <Music size={54} color={t.ink2} strokeWidth={1.5} />
            </View>
          </View>
        </GestureDetector>
      )}
      <View style={{ paddingHorizontal: 20, paddingTop: 14, gap: 14 }}>
        {!isVideo ? (
          <>
            <SeekBar />
            <AbEditBar />
            <View style={styles.transport}>
              <LoopButton />
              <SkipButton dir="back" />
              <Press
                mode="dim"
                onPress={togglePlay}
                style={[styles.play, { backgroundColor: t.field, borderColor: t.glassBrd }]}
                accessibilityLabel={m.playing ? '一時停止' : '再生'}
              >
                {m.playing ? (
                  <Pause size={26} color={t.ink} fill={t.ink} />
                ) : (
                  <Play size={26} color={t.ink} fill={t.ink} style={{ marginLeft: 3 }} />
                )}
              </Press>
              <SkipButton dir="fwd" />
              <View style={{ width: 44 }} />
            </View>
          </>
        ) : null}
        <SpeedSlider />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  btn: {
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  btnText: { fontSize: 16, fontWeight: '600' },
  video: { width: '100%', aspectRatio: 16 / 9 },
  art: {
    width: 180,
    height: 180,
    borderRadius: 24,
    borderWidth: 1,
    alignSelf: 'center',
    marginTop: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  artArea: { paddingBottom: 16 },
  transport: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 },
  play: { width: 64, height: 64, borderRadius: 32, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
