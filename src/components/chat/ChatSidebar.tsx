'use no memo';
// チャットのサイドバー：モデルの状態と起動・停止、設定、新規チャット、履歴
import { router } from 'expo-router';
import { Power, RotateCw, SlidersHorizontal, SquarePen } from 'lucide-react-native';
import { type ReactNode, type Ref, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { ChatList } from '@/components/chat/ChatList';
import { GlassButton } from '@/components/Glass';
import { Loader } from '@/components/Loader';
import { Press } from '@/components/Press';
import { ScreenShell } from '@/components/ScreenShell';
import {
  type DotKind,
  type HubDrag,
  type HubStatus,
  dotKind,
  isStarting,
  isUp,
  newChat,
  reloadHub,
  startHub,
  stopHub,
} from '@/lib/chat';
import { PaneCtx, useWindowSize } from '@/lib/layout';
import { BAR_H, HEADER_H, type Theme, useTheme } from '@/theme';

export const SIDEBAR_W = 300;
const TIMING = { duration: 160, easing: Easing.out(Easing.cubic) };
// 引き出しが開いたとき、奥の画面をどこまで縮めるか
const BACK_SCALE = 0.95;

// ready=緑、starting/loading=琥珀で明滅、busy=琥珀、stopped/unloaded=灰、error=赤
function StatusDot({ kind }: { kind: DotKind }) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const o = useSharedValue(1);
  const blink = kind === 'starting' && !reduce;
  useEffect(() => {
    cancelAnimation(o);
    if (blink) {
      o.set(withRepeat(withSequence(withTiming(0.3, { duration: 500 }), withTiming(1, { duration: 500 })), -1, false));
    } else {
      o.set(1);
    }
    return () => cancelAnimation(o);
  }, [blink, o]);
  const anim = useAnimatedStyle(() => ({ opacity: o.get() }));
  const color =
    kind === 'ready' ? t.green : kind === 'error' ? t.red : kind === 'stopped' ? t.ink2 : t.fresh;
  return (
    <Animated.View
      style={[styles.dot, { backgroundColor: color }, kind === 'stopped' && { opacity: 0.5 }, kind !== 'stopped' && anim]}
    />
  );
}

// 起動・停止。動いている間は琥珀の塗り、起動中は進行表示
function PowerButton({ status }: { status?: HubStatus }) {
  const t = useTheme();
  const [sending, setSending] = useState(false);
  const up = !!status && isUp(status.state);
  const wait = sending || (!!status && isStarting(status.state));
  return (
    <GlassButton
      radius={20}
      fill={up ? t.freshBg : t.field}
      disabled={wait}
      onPress={() => {
        setSending(true);
        void (up ? stopHub() : startHub()).finally(() => setSending(false));
      }}
      style={styles.btn}
      accessibilityLabel={wait ? '処理中' : up ? 'モデルを停止' : 'モデルを起動'}
    >
      {wait ? <Loader size={18} color={t.fresh} /> : <Power size={19} color={up ? t.fresh : t.ink} strokeWidth={2.2} />}
    </GlassButton>
  );
}

const gbOf = (a: number, b: number | null) => (b != null ? `${a.toFixed(1)} / ${b.toFixed(1)} GB` : `${a.toFixed(1)} GB`);

// 載せられる量の段階（GiB）。全部で緑、よく使う分が載れば琥珀、それ未満は赤。起動時は HEADROOM を空けて載せる
const HEADROOM = 2;
const ENOUGH = 8;
const fitColor = (t: Theme, fit: number, all: number | null) =>
  all != null && fit >= all * 0.99 ? t.green : fit >= ENOUGH ? t.fresh : t.red;

// 読み込む前はRAMとVRAMの空き、一部しか載っていない間はその量と載せ直しのボタン。全部載っている間は出さない
function MemoryRow({ status }: { status?: HubStatus }) {
  const t = useTheme();
  const [sending, setSending] = useState(false);
  const m = status?.memory;
  if (!status || !m) return null;
  const up = isUp(status.state);
  if (up ? !m.partial && !sending : isStarting(status.state)) return null;
  const fit = up ? (m.loaded ?? 0) : m.free - HEADROOM;
  return (
    <View style={styles.mem}>
      <View style={styles.memText}>
        <Text style={[styles.memLine, { color: t.ink2 }]} numberOfLines={1}>
          {up ? 'RAM ' : 'RAM 空き '}
          <Text style={{ color: fitColor(t, fit, m.experts) }}>{up ? gbOf(m.loaded ?? 0, m.experts) : gbOf(m.free, null)}</Text>
        </Text>
        {!up && m.gpu_free != null ? (
          <Text style={[styles.memLine, { color: t.ink2 }]} numberOfLines={1}>
            VRAM 空き {gbOf(m.gpu_free, m.gpu_total)}
          </Text>
        ) : null}
      </View>
      {up ? (
        <GlassButton
          radius={18}
          fill={t.field}
          disabled={sending || status.state === 'busy'}
          onPress={() => {
            setSending(true);
            void reloadHub().finally(() => setSending(false));
          }}
          style={styles.reload}
          accessibilityLabel="モデルを読み込み直す"
        >
          {sending ? <Loader size={16} color={t.fresh} /> : <RotateCw size={17} color={t.ink} strokeWidth={2} />}
        </GlassButton>
      ) : null}
    </View>
  );
}

export function SidebarBody({
  status,
  failed,
  onPicked,
}: {
  status?: HubStatus;
  failed: boolean;
  onPicked?: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <ScreenShell
      title={
        <View style={styles.model}>
          <StatusDot kind={dotKind(status, failed)} />
          <Text style={[styles.name, { color: t.ink }]} numberOfLines={1}>
            {status?.label || 'Strata'}
          </Text>
        </View>
      }
      right={
        <View style={styles.right}>
          <PowerButton status={status} />
          <GlassButton
            radius={20}
            fill={t.field}
            onPress={() => router.push('/chat-settings')}
            style={styles.btn}
            accessibilityLabel="設定"
          >
            <SlidersHorizontal size={19} color={t.ink} strokeWidth={2} />
          </GlassButton>
        </View>
      }
    >
      <View style={[styles.flex, { paddingTop: insets.top + HEADER_H }]}>
        <MemoryRow status={status} />
        <Press
          onPress={() => {
            newChat();
            onPicked?.();
          }}
          style={styles.new}
          accessibilityRole="button"
        >
          <SquarePen size={19} color={t.fresh} strokeWidth={2} />
          <Text style={[styles.newText, { color: t.ink }]}>新しいチャット</Text>
        </Press>
        <ChatList top={0} bottom={BAR_H + insets.bottom + 48} onPicked={onPicked} />
      </View>
    </ScreenShell>
  );
}

export type DrawerHandle = {
  open: () => void;
  close: () => void;
  toggle: () => void;
  // WebView・iframe の中のドラッグ。アプリ側のジェスチャが取れなかったときに、こちらで指に付ける
  drag: (d: HubDrag) => void;
  // 指の位置を送ってこない画面からの合図
  swipe: () => void;
};

// main の上に左から重ねる引き出し。main のどこからでも右へのスワイプで、指に付いて開く。
// drawer が null のとき（広い幅）は重ねず、スワイプは onSwipe だけを呼ぶ（常設の列を出すのに使う）
export function SwipeDrawer({
  ref,
  children,
  drawer,
  locked,
  onSwipe,
}: {
  ref?: Ref<DrawerHandle>;
  children: ReactNode;
  drawer: ReactNode | null;
  // 横に戻せる表やコードに指がある間は、開くスワイプを止める
  locked: boolean;
  onSwipe?: () => void;
}) {
  const t = useTheme();
  const { width } = useWindowSize();
  const w = Math.min(SIDEBAR_W, Math.round(width * 0.85));
  const overlay = drawer !== null;
  const [open, setOpen] = useState(false);
  // 幅が変わって引き出しと常設の列が入れ替わったら、閉じた状態から始める
  const [was, setWas] = useState(overlay);
  if (was !== overlay) {
    setWas(overlay);
    setOpen(false);
  }
  const openRef = useRef(false);
  const p = useSharedValue(0);
  const start = useSharedValue(0);
  const from = useSharedValue(0);
  const pulling = useSharedValue(false); // アプリ側のジェスチャで引き出している間
  const paged = useRef(false); // 画面から届くドラッグで引き出している間
  const reduce = useReducedMotion();

  const settle = (v: boolean) => {
    openRef.current = v;
    setOpen(v);
  };
  const go = (v: boolean) => {
    if (v) Keyboard.dismiss();
    settle(v);
    p.set(withTiming(v ? 1 : 0, TIMING));
  };
  useImperativeHandle(ref, () => ({
    open: () => go(true),
    close: () => go(false),
    toggle: () => go(!openRef.current),
    drag: (d) => {
      if (!overlay) return;
      if (d.phase === 'start') {
        if (openRef.current || pulling.get()) return;
        paged.current = true;
        Keyboard.dismiss();
        start.set(p.get());
        return;
      }
      if (!paged.current) return;
      if (pulling.get()) {
        paged.current = false;
        return;
      }
      if (d.phase === 'move') {
        p.set(Math.max(0, Math.min(1, start.get() + d.x / w)));
        return;
      }
      paged.current = false;
      go(d.phase === 'end' && d.vx > -0.2 && (d.x > w * 0.35 || d.vx > 0.45));
    },
    swipe: () => {
      if (!paged.current && !pulling.get()) go(true);
    },
  }));
  useEffect(() => {
    if (overlay) return;
    openRef.current = false;
    p.set(0);
  }, [overlay, p]);

  const hideKeyboard = () => Keyboard.dismiss();
  const fireSwipe = () => onSwipe?.();

  const pull = usePanGesture({
    enabled: !open && !locked,
    activeOffsetX: 14,
    failOffsetX: -10,
    failOffsetY: [-14, 14],
    onActivate: (e) => {
      'worklet';
      if (!overlay) return;
      pulling.set(true);
      from.set(p.get() - e.translationX / w);
      scheduleOnRN(hideKeyboard);
    },
    onUpdate: (e) => {
      'worklet';
      if (overlay) p.set(Math.max(0, Math.min(1, from.get() + e.translationX / w)));
    },
    onDeactivate: (e) => {
      'worklet';
      const yes = !e.canceled && e.velocityX > -200 && (e.translationX > w * 0.35 || e.velocityX > 450);
      if (!overlay) {
        if (yes) scheduleOnRN(fireSwipe);
        return;
      }
      pulling.set(false);
      p.set(withTiming(yes ? 1 : 0, TIMING));
      if (yes) scheduleOnRN(settle, true);
    },
  });
  const push = usePanGesture({
    enabled: open,
    activeOffsetX: [-10, 10],
    onActivate: () => {
      'worklet';
      start.set(p.get());
    },
    onUpdate: (e) => {
      'worklet';
      p.set(Math.max(0, Math.min(1, start.get() + e.translationX / w)));
    },
    onDeactivate: (e) => {
      'worklet';
      const shut = !e.canceled && (e.translationX < -w * 0.3 || e.velocityX < -450);
      p.set(withTiming(shut ? 0 : 1, TIMING));
      if (shut) scheduleOnRN(settle, false);
    },
  });

  const scrim = useAnimatedStyle(() => ({ opacity: p.get() * 0.55 }));
  const slide = useAnimatedStyle(() => ({
    transform: [{ translateX: (p.get() - 1) * (w + 1) }],
    shadowOpacity: p.get() * 0.45,
  }));
  const back = useAnimatedStyle(() => ({
    transform: [{ scale: reduce ? 1 : 1 - p.get() * (1 - BACK_SCALE) }],
  }));

  return (
    <View style={styles.clip}>
      <GestureDetector gesture={pull}>
        <View style={styles.flex} collapsable={false}>
          <Animated.View style={[styles.flex, back]}>{children}</Animated.View>
        </View>
      </GestureDetector>
      {overlay ? (
        <>
          <GestureDetector gesture={push}>
            <Animated.View
              style={[StyleSheet.absoluteFill, styles.scrim, scrim]}
              pointerEvents={open ? 'auto' : 'none'}
            >
              <Pressable
                style={styles.flex}
                onPress={() => go(false)}
                accessibilityLabel="サイドバーを閉じる"
                aria-hidden={!open}
              />
            </Animated.View>
          </GestureDetector>
          <Animated.View
            style={[styles.drawer, { width: w, borderRightColor: t.line, backgroundColor: t.paper }, slide]}
            pointerEvents={open ? 'auto' : 'none'}
            aria-hidden={!open}
          >
            <PaneCtx.Provider value={{ left: 0, embedded: false }}>{drawer}</PaneCtx.Provider>
          </Animated.View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  clip: { flex: 1, overflow: 'hidden', backgroundColor: '#000000' },
  scrim: { backgroundColor: '#000000' },
  drawer: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRightWidth: StyleSheet.hairlineWidth, shadowColor: '#000000', shadowOffset: { width: 6, height: 0 }, shadowRadius: 24 },
  model: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 9, paddingRight: 8 },
  name: { flexShrink: 1, fontSize: 15, fontWeight: '700' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  right: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  btn: { width: 40, height: 40, borderRadius: 20 },
  mem: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingVertical: 4 },
  memText: { flex: 1, minWidth: 0, gap: 2 },
  memLine: { fontSize: 13, fontVariant: ['tabular-nums'] },
  reload: { width: 36, height: 36, borderRadius: 18 },
  new: { height: 50, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 18 },
  newText: { fontSize: 15.5, fontWeight: '600' },
});
