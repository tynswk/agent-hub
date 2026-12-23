'use no memo';
// チャットタブ：Strata の hub モード画面（WebView / iframe）をネイティブの部品で包む。仕様は ADR-0010
import { useFocusEffect } from 'expo-router';
import { type ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChatTitle, ContextButton } from '@/components/chat/ChatHeader';
import { type DrawerHandle, SIDEBAR_W, SidebarBody, SwipeDrawer } from '@/components/chat/ChatSidebar';
import { ChatWeb } from '@/components/chat/ChatWeb';
import { ImageZoom, type ZoomImage } from '@/components/chat/ImageZoom';
import { TranslateHost } from '@/components/chat/TranslateHost';
import { Composer } from '@/components/chat/Composer';
import type { ChatWebHandle } from '@/components/chat/types';
import { ScreenShell } from '@/components/ScreenShell';
import { BodySkeleton } from '@/components/Skeleton';
import { media } from '@/lib/drive/media';
import { useFileOpeners } from '@/lib/drive/open';
import { canTranslate, dropTranslations, runTranslation, setTranslationResult, translation } from '@/lib/translate';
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

const GAP = 8;

export default function ChatScreen() {
  const t = useTheme();
  const compact = useLayoutClass() === 'compact';
  const insets = useSafeAreaInsets();
  const web = useRef<ChatWebHandle>(null);
  const kb = useKeyboardInset();
  const m = media.useStore();
  const [composerH, setComposerH] = useState(0);
  // サイドバー：compact は左から重ねる引き出し、それ以外は常設の列（ボタンで畳める）
  const drawer = useRef<DrawerHandle>(null);
  const [docked, setDocked] = useState(true);
  const [hscroll, setHscroll] = useState(false);
  const { openPcFile } = useFileOpeners();
  // 押された画像。画面の中の位置を、ウインドウの中の位置に直して拡大画面へ渡す
  const webBox = useRef<ComponentRef<typeof View>>(null);
  const [zoom, setZoom] = useState<ZoomImage | null>(null);
  const showDocked = useCallback(() => setDocked(true), []);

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

  // ---- 思考の日本語表示。使えるかどうかを画面へ知らせる
  const tr = translation.useStore();
  const capsMsg = useRef<HubOut>({ type: 'caps', viewer: true, translate: false });
  const translate = canTranslate(tr);
  useEffect(() => {
    capsMsg.current = { type: 'caps', viewer: true, translate };
    if (chatUi.get().ready) post(capsMsg.current);
  }, [translate, post]);
  useEffect(() => setTranslationResult((id, text, partial) => post({ type: 'translated', id, text, partial })), [post]);

  const onMessage = useCallback(
    (msg: HubIn) => {
      if (msg.type === 'drag') return drawer.current?.drag(msg);
      if (msg.type === 'swipe') return compact ? drawer.current?.swipe() : setDocked(true);
      if (msg.type === 'hscroll') return setHscroll(msg.on);
      if (msg.type === 'translate') return runTranslation(msg.items);
      if (msg.type === 'file') return openPcFile(msg, true);
      if (msg.type === 'image') {
        const { rect: r, view } = msg;
        webBox.current?.measureInWindow((x, y, width) => {
          const k = view > 0 && width > 0 ? width / view : 1;
          setZoom({ ...msg, rect: { x: x + r.x * k, y: y + r.y * k, w: r.w * k, h: r.h * k } });
        });
        return;
      }
      handleHubMessage(msg);
      if (msg.type === 'ready') {
        post(themeMsg.current);
        post(insetsMsg.current);
        dropTranslations();
        post(capsMsg.current);
      }
    },
    [post, compact, openPcFile],
  );

  const onReset = useCallback(() => {
    chatUi.set({ ready: false });
    setHscroll(false);
  }, []);

  const main = (
    <ScreenShell
      title={
        <ChatTitle onSidebar={() => (compact ? drawer.current?.open() : setDocked((v) => !v))} />
      }
      right={<ContextButton status={status.data} />}
    >
      <View style={styles.flex}>
        <View ref={webBox} collapsable={false} style={[styles.flex, { marginBottom: webLift }]}>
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
      {compact || !docked ? null : (
        <PaneCtx.Provider value={{ left: 0, embedded: false }}>
          <View style={[styles.list, { borderRightColor: t.line }]}>
            <SidebarBody status={status.data} failed={status.isError} />
          </View>
        </PaneCtx.Provider>
      )}
      <PaneCtx.Provider value={{ left: compact || !docked ? 0 : SIDEBAR_W, embedded: false }}>
        <SwipeDrawer
          ref={drawer}
          locked={hscroll || (!compact && docked)}
          onSwipe={showDocked}
          drawer={
            compact ? (
              <SidebarBody status={status.data} failed={status.isError} onPicked={() => drawer.current?.close()} />
            ) : null
          }
        >
          {main}
        </SwipeDrawer>
      </PaneCtx.Provider>
      {tr.on ? <TranslateHost /> : null}
      <ImageZoom image={zoom} onClosed={() => setZoom(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  split: { flex: 1, flexDirection: 'row' },
  list: { width: SIDEBAR_W, borderRightWidth: StyleSheet.hairlineWidth },
  skel: { position: 'absolute', left: 0, right: 0 },
});
