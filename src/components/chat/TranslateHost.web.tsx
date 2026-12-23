'use no memo';
// Web：翻訳エンジンの見えない iframe（同一オリジン）
import { useEffect, useRef } from 'react';
import { TRANSLATE_PATH, attachEngine, engineResume, onEngineMessage } from '@/lib/translate';

export function TranslateHost() {
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.origin === window.location.origin && frame.current && e.source === frame.current.contentWindow) onEngineMessage(e.data);
    };
    const shown = () => {
      if (!document.hidden) engineResume();
    };
    window.addEventListener('message', on);
    document.addEventListener('visibilitychange', shown);
    attachEngine((m) => frame.current?.contentWindow?.postMessage(m, window.location.origin));
    return () => {
      window.removeEventListener('message', on);
      document.removeEventListener('visibilitychange', shown);
      attachEngine(null);
    };
  }, []);
  return (
    <iframe
      ref={frame}
      title="translate"
      src={TRANSLATE_PATH}
      aria-hidden
      tabIndex={-1}
      style={{ position: 'absolute', left: 0, top: 0, width: 1, height: 1, border: 0, opacity: 0, pointerEvents: 'none' }}
    />
  );
}
