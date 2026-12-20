'use no memo';
// iOS（と Android）：Strata の hub モード画面を WebView で表示する
import { RotateCw } from 'lucide-react-native';
import { useImperativeHandle, useRef, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { Press } from '@/components/Press';
import type { ChatWebProps } from '@/components/chat/types';
import { API_BASE } from '@/lib/api';
import { HUB_CHANNEL, HUB_V, type HubOut, STRATA_PATH, parseHubIn, safeJson } from '@/lib/chat';
import { getHubAuthHeaders, notifyHubUnauthorized } from '@/lib/hubAuth';
import { useTheme } from '@/theme';

const DOC_URL = API_BASE + STRATA_PATH;
const STRATA_ROOT = API_BASE + '/strata/';
const MAX_QUEUE = 50;

// 最初の文書だけ Authorization を付けられる。応答の Cookie（ah_session）で以降が通る
const makeSource = () => ({ uri: DOC_URL, headers: getHubAuthHeaders() });

const isStrataUrl = (url: string) => url === API_BASE + '/strata' || url.startsWith(STRATA_ROOT);
// 最初の文書（/strata/?hub=1）。静的ファイルや API の応答とは区別する
const isMainDoc = (url: string) => url.split('#')[0].split('?')[0] === STRATA_ROOT;

function openExternal(url: string) {
  if (/^https?:\/\//i.test(url)) Linking.openURL(url).catch(() => undefined);
}

export function ChatWeb({ ref, onMessage, onReset, placeholder }: ChatWebProps) {
  const t = useTheme();
  const web = useRef<WebView<unknown>>(null);
  const ready = useRef(false);
  const queue = useRef<HubOut[]>([]);
  const [isReady, setIsReady] = useState(false);
  // source は作り直すたびに再読み込みになるので、再読み込みのときだけ作る
  const [load, setLoad] = useState(() => ({ nonce: 0, source: makeSource() }));
  const [error, setError] = useState<string | null>(null);

  const inject = (m: HubOut) => {
    const env = { channel: HUB_CHANNEL, v: HUB_V, ...m };
    web.current?.injectJavaScript(`window.StrataHub&&window.StrataHub.receive(${safeJson(env)});true;`);
  };

  useImperativeHandle(
    ref,
    () => ({
      post: (m: HubOut) => {
        if (ready.current) inject(m);
        else {
          queue.current.push(m);
          if (queue.current.length > MAX_QUEUE) queue.current.shift();
        }
      },
    }),
    [],
  );

  const reload = () => {
    ready.current = false;
    setIsReady(false);
    setError(null);
    setLoad((s) => ({ nonce: s.nonce + 1, source: makeSource() }));
  };

  const onMsg = (e: WebViewMessageEvent) => {
    const msg = parseHubIn(e.nativeEvent.data);
    if (!msg) return;
    if (msg.type === 'ready') {
      ready.current = true;
      setIsReady(true);
      const q = queue.current;
      queue.current = [];
      q.forEach(inject);
    }
    onMessage(msg);
  };

  return (
    <View style={[styles.fill, { backgroundColor: t.paper }]}>
      <WebView<unknown>
        key={load.nonce}
        ref={web}
        source={load.source}
        style={[styles.fill, { backgroundColor: t.paper }]}
        containerStyle={{ backgroundColor: t.paper }}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustContentInsets={false}
        automaticallyAdjustsScrollIndicatorInsets={false}
        hideKeyboardAccessoryView
        allowsLinkPreview={false}
        allowsBackForwardNavigationGestures={false}
        setSupportMultipleWindows
        onLoadStart={(e) => {
          if (!isMainDoc(e.nativeEvent.url)) return;
          ready.current = false;
          setIsReady(false);
          setError(null);
          onReset?.();
        }}
        onMessage={onMsg}
        onHttpError={(e) => {
          const { statusCode, url } = e.nativeEvent;
          if (!isMainDoc(url)) return;
          if (statusCode === 401) notifyHubUnauthorized();
          else if (statusCode === 404) setError('Strata が設定されていません');
          else if (statusCode >= 400) setError(`サーバーエラー（${statusCode}）`);
        }}
        onError={(e) => {
          // 遷移を止めたときの中断（NSURLErrorCancelled）は失敗ではない
          if (e.nativeEvent.code === -999) return;
          setError('接続できませんでした');
        }}
        onContentProcessDidTerminate={reload}
        onRenderProcessGone={reload}
        onShouldStartLoadWithRequest={(req) => {
          if (!req.isTopFrame) return true;
          if (req.url.startsWith('about:')) return true;
          if (isStrataUrl(req.url)) return true;
          if (req.navigationType === 'click') openExternal(req.url);
          return false;
        }}
        onOpenWindow={(e) => openExternal(e.nativeEvent.targetUrl)}
      />
      {!isReady && !error ? placeholder : null}
      {error ? (
        <View style={[styles.err, { backgroundColor: t.paper }]}>
          <Text style={[styles.errText, { color: t.ink2 }]}>{error}</Text>
          <Press mode="dim" onPress={reload} style={styles.retry} accessibilityRole="button" accessibilityLabel="再読み込み">
            <RotateCw size={20} color={t.ink} strokeWidth={2} />
          </Press>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  err: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 6 },
  errText: { fontSize: 14 },
  retry: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
