'use no memo';
// チャットタブ：Strata の hub モード画面（WebView / iframe）をネイティブの部品で包む。仕様は ADR-0010
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChatActions, ChatTitle } from '@/components/chat/ChatHeader';
import { ChatList } from '@/components/chat/ChatList';
import { ChatWeb } from '@/components/chat/ChatWeb';
import { Composer } from '@/components/chat/Composer';
import type { ChatWebHandle } from '@/components/chat/types';
import { ScreenShell } from '@/components/ScreenShell';
import { BodySkeleton } from '@/components/Skeleton';
import { media } from '@/lib/drive/media';
import {
  type HubIn,
  type HubOut,
  chatUi,
  handleHubMessage,
  resetChat,
  setChatPoster,
  useHubStatus,
} from '@/lib/chat';
import { useKeyboardInset } from '@/lib/keyboard';
import { PaneCtx, useLayoutClass } from '@/lib/layout';
import { BAR_H, HEADER_H, useTheme } from '@/theme';

const LIST_W = 300;
const GAP = 8;

export default function ChatScreen() {
  const t = useTheme();
  const compact = useLayoutClass() === 'compact';
  const insets = useSafeAreaInsets();
  const web = useRef<ChatWebHandle>(null);
  const kb = useKeyboardInset();
  const m = media.useStore();
  const [composerH, setComposerH] = useState(0);

  // ---- 前面かつ AppState active のときだけ状態を取る。前面復帰・タブ再表示で resume
  const [focused, setFocused] = useState(false);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const focusedRef = useRef(false);
  const firstFocus = useRef(true);
  const post = useCallback((msg: HubOut) => web.current?.post(msg), []);

  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true;
      setFocused(true);
      if (firstFocus.current) firstFocus.current = false;
      else post({ type: 'resume' });
      return () => {
        focusedRef.current = false;
        setFocused(false);
      };
    }, [post]),
  );
  useEffect(() => {
    const s = AppState.addEventListener('change', (st) => {
      setAppActive(st === 'active');
      if (st === 'active' && focusedRef.current) post({ type: 'resume' });
    });
    return () => s.remove();
  }, [post]);

  const status = useHubStatus(focused && appActive);

  // ---- 画面への送り口。ロック・ログアウトでタブごと外れたら状態も捨てる
  useEffect(() => {
    setChatPoster(post);
    return () => {
      setChatPoster(null);
      resetChat();
    };
  }, [post]);

  // ---- 位置：ピルバー（とミニプレーヤー）の上。キーボードが出ている間はその直上
  const barTop = Math.max(insets.bottom - 6, 12) + BAR_H;
  const miniUp = !!m.file && !m.viewerOpen;
  const rest = barTop + (miniUp ? BAR_H + 10 : 0) + GAP;
  const bottom = kb.open ? kb.height + GAP : rest;
  const top = insets.top + HEADER_H;
  // 画面の insets は 400px までしか効かない（hub.js）。キーボードが出ている間は WebView 自体をその分縮め、入力欄の分だけを渡す
  const webLift = kb.open ? kb.height : 0;
  const insetBottom = Math.round((kb.open ? GAP : bottom) + composerH + GAP);

  // 実際の高さを画面へ渡す（変化が落ち着いてから）
  const insetsMsg = useRef<HubOut>({ type: 'insets', top, bottom: insetBottom });
  useEffect(() => {
    const msg: HubOut = { type: 'insets', top, bottom: insetBottom };
    insetsMsg.current = msg;
    const id = setTimeout(() => post(msg), 80);
    return () => clearTimeout(id);
  }, [top, insetBottom, post]);
  const themeMsg = useRef<HubOut>({ type: 'theme', dark: t.dark });
  useEffect(() => {
    const msg: HubOut = { type: 'theme', dark: t.dark };
    themeMsg.current = msg;
    post(msg);
  }, [t.dark, post]);

  const onMessage = useCallback(
    (msg: HubIn) => {
      handleHubMessage(msg);
      if (msg.type === 'ready') {
        post(themeMsg.current);
        post(insetsMsg.current);
      }
    },
    [post],
  );

  const onReset = useCallback(() => chatUi.set({ ready: false }), []);

  const main = (
    <ScreenShell
      title={
        <ChatTitle
          status={status.data}
          failed={status.isError}
          compact={compact}
          onHistory={() => router.push('/chat-history')}
        />
      }
      right={<ChatActions />}
    >
      <View style={styles.flex}>
        <View style={[styles.flex, { marginBottom: webLift }]}>
          <ChatWeb
            ref={web}
            onMessage={onMessage}
            onReset={onReset}
            placeholder={
              <View pointerEvents="none" style={[styles.skel, { top }]}>
                <BodySkeleton />
              </View>
            }
          />
        </View>
        <Composer bottom={bottom} duration={kb.duration} onHeight={setComposerH} />
      </View>
    </ScreenShell>
  );

  // 幅が変わっても main の位置は変えない（WebView を作り直さないため）
  return (
    <View style={styles.split}>
      {compact ? null : (
        <PaneCtx.Provider value={{ left: 0, embedded: false }}>
          <View style={[styles.list, { borderRightColor: t.line }]}>
            <ScreenShell title="">
              <ChatList top={top} bottom={BAR_H + insets.bottom + 48} />
            </ScreenShell>
          </View>
        </PaneCtx.Provider>
      )}
      <PaneCtx.Provider value={{ left: compact ? 0 : LIST_W, embedded: false }}>
        <View style={styles.flex}>{main}</View>
      </PaneCtx.Provider>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  split: { flex: 1, flexDirection: 'row' },
  list: { width: LIST_W, borderRightWidth: StyleSheet.hairlineWidth },
  skel: { position: 'absolute', left: 0, right: 0 },
});
