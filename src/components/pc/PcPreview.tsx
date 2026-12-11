'use no memo';
import { useEvent } from 'expo';
import { Image } from 'expo-image';
import { VideoView, useVideoPlayer } from 'expo-video';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View, type TextStyle } from 'react-native';
import Markdown, { Renderer } from 'react-native-marked';
import { WebView } from 'react-native-webview';
import { RawText } from '@/components/drive/RawText';
import { Press } from '@/components/Press';
import { BodySkeleton } from '@/components/Skeleton';
import { getHubAuthHeaders } from '@/lib/hubAuth';
import { MONO, useTheme } from '@/theme';
import { previewKind, readPcText, temporaryFile, TEXT_LIMIT, TEXT_LIMIT_MESSAGE } from './fileContent';

export function PreviewStatus({ message, retry }: { message?: string; retry?: () => void }) {
  const t = useTheme();
  if (!message) return <View style={styles.flex}><BodySkeleton /></View>;
  return (
    <View style={styles.status}>
      <Text style={{ color: t.ink2, textAlign: 'center' }}>{message}</Text>
      {retry ? <Press onPress={retry} style={styles.retry} accessibilityRole="button">
        <Text style={{ color: t.fresh }}>再試行</Text>
      </Press> : null}
    </View>
  );
}

// Markdownの外部画像・リンクを端末で取得せず、ラベルだけを描画する。
class LocalMarkdownRenderer extends Renderer {
  link(children: string | ReactNode[], _href: string, styles?: TextStyle) {
    return this.html(children, styles);
  }
  image(_uri: string, alt?: string) { return this.text(alt || '画像'); }
  linkImage(_href: string, uri: string, alt?: string) { return this.image(uri, alt); }
}

function TextPreview({ url, markdown, retry }: { url: string; markdown: boolean; retry: () => void }) {
  const t = useTheme();
  const renderer = useMemo(() => new LocalMarkdownRenderer(), []);
  const [body, setBody] = useState<string>();
  const [error, setError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    readPcText(url, request.signal).then((text) => {
      if (!request.signal.aborted) setBody(text);
    }).catch((e: unknown) => {
      if (!request.signal.aborted) setError(e instanceof Error ? e.message : '読み込めませんでした');
    });
    return () => request.abort();
  }, [url]);
  if (error) return <PreviewStatus message={error} retry={retry} />;
  if (body == null) return <PreviewStatus />;
  if (!body) return <PreviewStatus message="空のファイルです" />;
  // 長いMarkdownは段落をまとめて仮想化する既存のテキスト表示へ渡す。
  if (!markdown || body.length > 100_000) return <RawText text={body} bottom={24} />;
  return <Markdown value={body} renderer={renderer}
    theme={{ colors: { code: t.paper2, link: t.ink, text: t.ink, border: t.line } }}
    styles={{ text: { color: t.ink, fontSize: 16, lineHeight: 25 }, codeText: { fontFamily: MONO, color: t.ink } }}
    flatListProps={{ contentContainerStyle: { padding: 16 } }} />;
}

function PdfPreview({ url, retry }: { url: string; retry: () => void }) {
  const [uri, setUri] = useState('');
  const [error, setError] = useState(false);
  useEffect(() => {
    const request = new AbortController();
    let dispose: (() => void) | undefined;
    void (async () => {
      const downloaded = await temporaryFile(url, 'preview.pdf', request.signal);
      try {
        const handle = downloaded.file.open();
        try {
          if (String.fromCharCode(...handle.readBytesSync(5)) !== '%PDF-') throw new Error('PDF');
        } finally {
          handle.close();
        }
        if (request.signal.aborted) downloaded.dispose();
        else {
          dispose = downloaded.dispose;
          setUri(downloaded.file.uri);
        }
      } catch (e) {
        downloaded.dispose();
        throw e;
      }
    })().catch(() => { if (!request.signal.aborted) setError(true); });
    return () => { request.abort(); dispose?.(); };
  }, [url]);
  if (error) return <PreviewStatus message="PDFを開けませんでした" retry={retry} />;
  if (!uri) return <PreviewStatus />;
  return <WebView source={{ uri }} allowingReadAccessToURL={uri}
    javaScriptEnabled={false} originWhitelist={['*']} dataDetectorTypes="none"
    allowUniversalAccessFromFileURLs={false} allowFileAccessFromFileURLs={false}
    onShouldStartLoadWithRequest={(request) => request.url === uri}
    onOpenWindow={() => {}} onError={() => setError(true)} style={styles.flex} />;
}

function ImagePreview({ url, name, retry }: { url: string; name: string; retry: () => void }) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [error, setError] = useState(false);
  if (error) return <PreviewStatus message="画像を開けませんでした" retry={retry} />;
  return <ScrollView style={styles.flex} maximumZoomScale={6} minimumZoomScale={1} centerContent
    onLayout={({ nativeEvent: { layout } }) => setBox({ width: layout.width, height: layout.height })}>
    <Image
      source={Platform.OS === 'web' ? { uri: url } : { uri: url, headers: getHubAuthHeaders() }}
      cachePolicy="none"
      accessibilityLabel={name}
      contentFit="contain"
      style={box}
      onError={() => setError(true)}
    />
  </ScrollView>;
}

function MediaPreview({ url, retry }: { url: string; retry: () => void }) {
  // ネイティブプレーヤーが再生位置に応じてHostへRangeを要求する。
  const headers = useMemo(() => (Platform.OS === 'web' ? undefined : getHubAuthHeaders()), [url]);
  const player = useVideoPlayer(
    headers && Object.keys(headers).length > 0
      ? { uri: url, contentType: 'progressive', headers }
      : { uri: url, contentType: 'progressive' },
    // 鳴り始めの速さを優先する（Drive 側のプレーヤーと同じ設定）
    (p) => {
      p.bufferOptions = { ...p.bufferOptions, waitsToMinimizeStalling: false, preferredForwardBufferDuration: 4 };
    },
  );
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  if (status === 'error') return <PreviewStatus message="このファイルを再生できませんでした" retry={retry} />;
  return <VideoView player={player} nativeControls contentFit="contain" style={styles.flex} />;
}

export function PcPreview({ url, name, size, retry }: { url: string; name: string; size?: number; retry: () => void }) {
  const kind = previewKind(name);
  switch (kind) {
    case 'pdf': return Platform.OS === 'ios' ? <PdfPreview url={url} retry={retry} /> : <PreviewStatus message="PDFの表示はiOSに対応しています" />;
    case 'image': return <ImagePreview url={url} name={name} retry={retry} />;
    case 'video':
    case 'audio': return <MediaPreview url={url} retry={retry} />;
    case 'html':
    case 'code':
    case 'md': return size != null && size > TEXT_LIMIT
      ? <PreviewStatus message={TEXT_LIMIT_MESSAGE} />
      : <TextPreview url={url} markdown={kind === 'md'} retry={retry} />;
    default: return <PreviewStatus message="この形式はプレビューできません" />;
  }
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  status: { flex: 1, padding: 20, alignItems: 'center', justifyContent: 'center', gap: 8 },
  retry: { minHeight: 44, paddingHorizontal: 16, justifyContent: 'center' },
});
