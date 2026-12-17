import { useLayoutEffect, useRef } from 'react';
import { WebView } from 'react-native-webview';
import type { DFile } from '@/lib/drive/api';
import { relativeSession } from '@/lib/drive/relative';
import { relativeScript } from '@/lib/drive/relativeScript';

export function HtmlDocument({file,text}:{file:DFile; text:string}) {
  const web = useRef<WebView<unknown>>(null);
  const session = useRef<ReturnType<typeof relativeSession> | null>(null);
  useLayoutEffect(() => {
    const current = relativeSession(file,text,(id, data) => {
      web.current?.injectJavaScript('window.__driveReply?.(' + id + ',' + JSON.stringify(data) + ');true;');
    });
    session.current = current;
    return () => { current.dispose(); session.current = null; };
  }, [file, text]);
  return (
    <WebView<unknown>
      ref={web}
      source={{ html: text, baseUrl: 'about:blank' }}
      originWhitelist={['*']}
      javaScriptEnabled
      domStorageEnabled={false}
      allowFileAccess={false}
      setSupportMultipleWindows={false}
      injectedJavaScriptBeforeContentLoaded={relativeScript}
      injectedJavaScriptBeforeContentLoadedForMainFrameOnly
      onMessage={e => { void session.current?.receive(e.nativeEvent.data); }}
      onShouldStartLoadWithRequest={r => r.url === 'about:blank' || r.url.startsWith('about:') || r.url.startsWith('data:')}
      style={{ flex: 1, backgroundColor: 'transparent' }}
    />
  );
}
