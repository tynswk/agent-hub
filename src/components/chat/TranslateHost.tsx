'use no memo';
// iOS：翻訳エンジンの見えない WebView。チャットとは別の画面なので、メモリ不足で落ちてもチャットは残る
import { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { API_BASE } from '@/lib/api';
import { safeJson } from '@/lib/chat';
import { TRANSLATE_PATH, attachEngine, engineFailed, engineResume, onEngineMessage, setEngineRestart } from '@/lib/translate';

const URL_ = API_BASE + TRANSLATE_PATH;

export function TranslateHost() {
  const web = useRef<WebView<unknown>>(null);
  const [nonce, setNonce] = useState(0);
  const post = (m: object) => web.current?.injectJavaScript(`window.HubTranslate&&window.HubTranslate.receive(${safeJson(m)});true;`);
  useEffect(() => {
    attachEngine(post);
    setEngineRestart(() => setNonce((n) => n + 1)); // 画面ごと作り直す
    const s = AppState.addEventListener('change', (st) => {
      if (st === 'active') engineResume();
    });
    return () => {
      s.remove();
      attachEngine(null);
    };
  }, []);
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
        onContentProcessDidTerminate={engineFailed}
        onRenderProcessGone={engineFailed}
        onShouldStartLoadWithRequest={(r) => r.url.startsWith(URL_)}
      />
    </View>
  );
}

const styles = StyleSheet.create({ box: { position: 'absolute', left: 0, top: 0, width: 1, height: 1, opacity: 0.01 } });
