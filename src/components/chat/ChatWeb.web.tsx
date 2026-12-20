'use no memo';
// Web：Strata の hub モード画面を同一オリジンの iframe で表示する
import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { View } from 'react-native';
import type { ChatWebProps } from '@/components/chat/types';
import { API_BASE } from '@/lib/api';
import { type HubOut, STRATA_PATH, hubEnvelope, parseHubIn } from '@/lib/chat';
import { useTheme } from '@/theme';

const MAX_QUEUE = 50;

// 通常は location.origin と同じ。開発時に EXPO_PUBLIC_API_BASE が別オリジンならそちらを使う
function strataOrigin(): string {
  try {
    return new URL(API_BASE || window.location.origin, window.location.href).origin;
  } catch {
    return window.location.origin;
  }
}

export function ChatWeb({ ref, onMessage, placeholder }: ChatWebProps) {
  const t = useTheme();
  const [isReady, setIsReady] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const ready = useRef(false);
  const queue = useRef<HubOut[]>([]);
  const [origin] = useState(strataOrigin);
  const handle = useRef(onMessage);
  useEffect(() => {
    handle.current = onMessage;
  });

  useImperativeHandle(
    ref,
    () => {
      const send = (m: HubOut) => {
        frame.current?.contentWindow?.postMessage(hubEnvelope(m), origin);
      };
      return {
        post: (m: HubOut) => {
          if (ready.current) send(m);
          else {
            queue.current.push(m);
            if (queue.current.length > MAX_QUEUE) queue.current.shift();
          }
        },
      };
    },
    [origin],
  );

  useEffect(() => {
    const handler = (e: MessageEvent) => {
      // 送信元のオリジンと、この iframe の window であることを両方確かめる
      if (e.origin !== origin) return;
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const msg = parseHubIn(e.data);
      if (!msg) return;
      if (msg.type === 'ready') {
        ready.current = true;
        setIsReady(true);
        const q = queue.current;
        queue.current = [];
        for (const m of q) frame.current.contentWindow?.postMessage(hubEnvelope(m), origin);
      }
      handle.current(msg);
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [origin]);

  return (
    <View style={{ flex: 1, backgroundColor: t.paper }}>
      <iframe
        ref={frame}
        title="chat"
        src={origin + STRATA_PATH}
        style={{ border: 0, width: '100%', height: '100%', backgroundColor: t.paper, colorScheme: 'dark light' }}
      />
      {isReady ? null : placeholder}
    </View>
  );
}
