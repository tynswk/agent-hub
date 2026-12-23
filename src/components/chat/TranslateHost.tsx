'use no memo';
// iOS：翻訳エンジンの見えない WebView。チャットとは別の画面なので、メモリ不足で落ちてもチャットは残る
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { API_BASE } from '@/lib/api';
import { safeJson } from '@/lib/chat';
import { TRANSLATE_PATH, attachEngine, engineFailed, onEngineMessage } from '@/lib/translate';

const URL_ = API_BASE + TRANSLATE_PATH;
const MAX_CRASHES = 2;

export function TranslateHost() {
  const web = useRef<WebView<unknown>>(null);
  const crashes = useRef(0);
  const [nonce, setNonce] = useState(0);
  const post = (m: object) => web.current?.injectJavaScript(`window.HubTranslate&&window.HubTranslate.receive(${safeJson(m)});true;`);
  useEffect(() => {
    attachEngine(post);
    return () => attachEngine(null);
  }, []);
  const crashed = () => {
    engineFailed();
    crashes.current += 1;
    if (crashes.current <= MAX_CRASHES) setNonce((n) => n + 1);
  };
  return (
    <View pointerEvents="none" style={styles.box} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <WebView<unknown>
        key={nonce}
        ref={web}
        source={{ uri: URL_ }}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        onMessage={(e) => onEngineMessage(e.nativeEvent.data)}
        onHttpError={(e) => {
          if (e.nativeEvent.url.startsWith(URL_)) engineFailed();
        }}
        onError={engineFailed}
        onContentProcessDidTerminate={crashed}
        onRenderProcessGone={crashed}
        onShouldStartLoadWithRequest={(r) => r.url.startsWith(URL_)}
      />
    </View>
  );
}

const styles = StyleSheet.create({ box: { position: 'absolute', left: 0, top: 0, width: 1, height: 1, opacity: 0.01 } });
