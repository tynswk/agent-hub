'use no memo';
import * as Haptics from 'expo-haptics';
import { BlurView } from 'expo-blur';
import { ChevronDown, Film, Music, Pause, Play } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  type SharedValue,
  interpolateColor,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { BouncePress } from '@/components/BouncePress';
import { Glass, liquidGlass } from '@/components/Glass';
import { AbButton, AbEditBar, LoopButton, SeekBar, SpeedSlider, fmtRate } from '@/components/drive/AudioControls';
import { SkipButton } from '@/components/drive/SkipButton';
import { fullPath } from '@/lib/drive/api';
import { media, setRate, stopMedia, togglePlay } from '@/lib/drive/media';
import { useFileOpeners } from '@/lib/drive/open';
import { createStore } from '@/lib/kakeibo';
import { useWindowId, useWindowSize } from '@/lib/layout';
import { BAR_H, ForceDarkCtx, darkTheme, useTheme } from '@/theme';

const SWIPE_CLOSE = 80;
const DUR = 320;
const EASE = Easing.bezier(0.2, 0.8, 0.2, 1);
const TIMING = { duration: DUR, easing: EASE };

// カードの寸法・配置（カード座標。上端 = 0）
const CARD_MAX_W = 560;
const MINI_MAX_W = 420;
const PAD = 22;
const R_MINI = BAR_H / 2;
const R_CARD = 34;
const TRANSPORT_CY = 196;
const TAIL_Y = 250;
const BOTTOM_PAD = 22;
const EST_H = TAIL_Y + 52 + BOTTOM_PAD;
const DRAG_RANGE = 260;
const SPEEDS = [0.75, 0.9, 1, 1.1, 1.25];
const CARD_BG = 'rgba(18,18,20,0.78)';
const CARD_BRD = 'rgba(255,255,255,0.12)';

// ウィンドウごとのカードの開閉
const cardOpen = createStore({ ids: {} as Record<string, boolean> });
const setCardOpen = (id: string, v: boolean) => cardOpen.set({ ids: { ...cardOpen.get().ids, [id]: v } });

function lerp(a: number, b: number, p: number) {
  'worklet';
  return a + (b - a) * p;
}
const clamp01 = (x: number) => {
  'worklet';
  return Math.max(0, Math.min(1, x));
};

// 共通部品：同じ要素が ミニの位置・大きさ → カードの位置・大きさ へ動く（基準はカードでの大きさ）
// ワークレット内から非ワークレット関数を呼ばないよう、位置オフセットは数値で渡す
function useFlyStyle(
  p: SharedValue<number>,
  wm: number,
  wc: number,
  size: number,
  mini: number,
  miniFromRight: number,
  cardFromCenter: number,
) {
  return useAnimatedStyle(() => {
    const q = p.get();
    const cw = lerp(wm, wc, q);
    const cx = lerp(cw - miniFromRight, cw / 2 + cardFromCenter, q);
    const cy = lerp(BAR_H / 2, TRANSPORT_CY, q);
    return {
      transform: [{ translateX: cx - size / 2 }, { translateY: cy - size / 2 }, { scale: lerp(mini / size, 1, q) }],
    };
  });
}

export function MiniPlayer() {
  const t = useTheme();
  const m = media.useStore();
  const insets = useSafeAreaInsets();
  const { width } = useWindowSize();
  const winId = useWindowId();
  const f = m.file;
  const open = !!cardOpen.useStore().ids[winId] && !!f;
  const [mounted, setMounted] = useState(false);
  const [cardMode, setCardMode] = useState(false);
  const [speedOpen, setSpeedOpen] = useState(false);
  const [dirOf, setDirOf] = useState({ id: '', dir: '' });

  const p = useSharedValue(0);
  const hc = useSharedValue(EST_H);
  const measured = useRef(false);
  const dx = useSharedValue(0);
  const dy = useSharedValue(0);

  const isVideo = !!f && f.mimeType.startsWith('video/');
  const { openViewer } = useFileOpeners();
  const expand = () => {
    const cur = media.get().file;
    if (!cur) return;
    if (cur.mimeType.startsWith('video/')) openViewer(cur);
    else setCardOpen(winId, true);
  };
  const closeCard = () => setCardOpen(winId, false);
  const close = () => {
    Haptics.selectionAsync();
    stopMedia();
  };

  if (open && !mounted) setMounted(true);
  const unmount = () => {
    setMounted(false);
    setSpeedOpen(false);
    measured.current = false;
  };
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open) {
      wasOpen.current = true;
      p.set(withTiming(1, TIMING));
    } else if (wasOpen.current) {
      wasOpen.current = false;
      p.set(
        withTiming(0, TIMING, (fin) => {
          'worklet';
          if (fin) scheduleOnRN(unmount);
        }),
      );
    }
  }, [open, p]);
  useAnimatedReaction(
    () => p.get() > 0.5,
    (v, prev) => {
      if (prev !== null && v !== prev) scheduleOnRN(setCardMode, v);
    },
  );
  const fid = f?.id;
  useEffect(() => {
    const cur = media.get().file;
    if (!cur || cur.id !== fid) return;
    let live = true;
    fullPath(cur)
      .then((s) => live && setDirOf({ id: cur.id, dir: s.split('/').slice(0, -1).join(' / ') }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [fid]);
  useEffect(() => {
    if (!f) setCardOpen(winId, false);
  }, [f, winId]);

  const miniPan = usePanGesture({
    enabled: !open,
    activeOffsetX: [-10, 10],
    activeOffsetY: [-10, 10],
    onUpdate: (e) => {
      'worklet';
      dx.value = e.translationX;
      dy.value = e.translationY;
    },
    onDeactivate: () => {
      'worklet';
      const x = dx.value;
      const y = dy.value;
      if (Math.abs(x) > SWIPE_CLOSE && Math.abs(x) > Math.abs(y)) scheduleOnRN(close);
      else if (y < -24 && Math.abs(y) > Math.abs(x)) scheduleOnRN(expand);
    },
    onFinalize: () => {
      'worklet';
      dx.value = 0;
      dy.value = 0;
    },
  });
  // カードの上部を下へ引くと、指に合わせて進行度が戻る
  const dragPan = usePanGesture({
    enabled: open,
    activeOffsetY: [-10, 10],
    failOffsetX: [-24, 24],
    onUpdate: (e) => {
      'worklet';
      p.set(clamp01(1 - Math.max(0, e.translationY) / DRAG_RANGE));
    },
    onDeactivate: (e) => {
      'worklet';
      if (e.translationY > SWIPE_CLOSE || e.velocityY > 800) scheduleOnRN(closeCard);
      else p.set(withTiming(1, TIMING));
    },
  });

  const wm = Math.min(width - 24, MINI_MAX_W);
  const wc = Math.min(CARD_MAX_W, width - 24);
  const bottom = Math.max(insets.bottom - 6, 12) + BAR_H + 10;
  const miniBrd = liquidGlass ? 'rgba(255,255,255,0)' : t.glassBrd;

  const box = useAnimatedStyle(() => {
    const q = p.get();
    return {
      width: lerp(wm, wc, q),
      height: lerp(BAR_H, hc.get(), q),
      borderRadius: lerp(R_MINI, R_CARD, q),
      borderColor: interpolateColor(q, [0, 1], [miniBrd, CARD_BRD]),
      opacity: 1 - Math.min(0.6, Math.abs(dx.get()) / 240),
      transform: [{ translateX: dx.get() }],
    };
  });
  const miniBg = useAnimatedStyle(() => ({ opacity: 1 - clamp01(p.get() * 2.5) }));
  const cardBg = useAnimatedStyle(() => ({ opacity: clamp01(p.get() * 2.5) }));
  const dim = useAnimatedStyle(() => ({ opacity: p.get() * 0.42 }));
  const cardIn = useAnimatedStyle(() => {
    const k = clamp01((p.get() - 0.4) / 0.6);
    return { opacity: k, transform: [{ translateY: (1 - k) * 18 }] };
  });
  const playFly = useFlyStyle(p, wm, wc, 84, 40, 66, 0);
  const backFly = useFlyStyle(p, wm, wc, 56, 40, 106, -84);
  const fwdFly = useFlyStyle(p, wm, wc, 56, 40, 26, 84);
  const thumbFly = useAnimatedStyle(() => {
    const q = p.get();
    return {
      opacity: 1 - clamp01((q - 0.15) / 0.3),
      transform: [{ translateX: lerp(10, PAD, q) }, { translateY: lerp(10, 22, q) }],
    };
  });
  const titleBox = useAnimatedStyle(() => {
    const q = p.get();
    const left = lerp(58, PAD, q);
    return {
      left,
      top: lerp(0, 26, q),
      height: lerp(BAR_H, 28, q),
      width: lerp(wm, wc, q) - left - lerp(132, PAD + 44 + 10, q),
    };
  });
  const titleText = useAnimatedStyle(() => ({ fontSize: lerp(15, 21, p.get()) }));
  const playFill = useAnimatedStyle(() => ({ opacity: p.get() }));
  const progFade = useAnimatedStyle(() => ({ opacity: 1 - clamp01(p.get() * 3) }));

  if (!f || m.viewerOpen) return null;
  const Icon = isVideo ? Film : Music;
  const frac = m.duration > 0 ? Math.min(1, m.time / m.duration) : 0;
  const ct = cardMode ? { ...darkTheme, dark: true } : t;
  const rateNow = m.rate;

  return (
    <Animated.View
      entering={FadeIn.duration(140)}
      exiting={FadeOut.duration(120)}
      style={StyleSheet.absoluteFill}
      pointerEvents="box-none"
    >
      <Animated.View pointerEvents={open ? 'auto' : 'none'} style={[StyleSheet.absoluteFill, styles.dim, dim]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={closeCard} accessibilityLabel="閉じる" />
      </Animated.View>
      <Animated.View style={[styles.wrap, { bottom }]} pointerEvents="box-none">
        <GestureDetector gesture={miniPan}>
          <Animated.View style={[styles.box, box]}>
            <ForceDarkCtx.Provider value={cardMode}>
              <Animated.View style={[StyleSheet.absoluteFill, miniBg]} pointerEvents="none">
                <Glass radius={R_MINI} border={false} blur={40} fill={t.field} style={StyleSheet.absoluteFill} />
              </Animated.View>
              {mounted ? (
                <Animated.View style={[StyleSheet.absoluteFill, cardBg]} pointerEvents="none">
                  <BlurView intensity={90} tint="dark" style={StyleSheet.absoluteFill} />
                  <View style={[StyleSheet.absoluteFill, { backgroundColor: CARD_BG }]} />
                </Animated.View>
              ) : null}

              <Pressable
                style={StyleSheet.absoluteFill}
                pointerEvents={open ? 'none' : 'auto'}
                onPress={() => {
                  Haptics.selectionAsync();
                  expand();
                }}
                accessibilityLabel={isVideo ? '全画面に戻る' : 'プレーヤーを開く'}
              />

              {mounted ? (
                <View pointerEvents={open ? 'box-none' : 'none'} style={[styles.cardLayer, { width: wc, marginLeft: -wc / 2 }]}>
                  <GestureDetector gesture={dragPan}>
                    <View style={styles.dragZone} />
                  </GestureDetector>
                  <Animated.View pointerEvents="box-none" style={[styles.abs, { top: 0, left: 0, right: 0, height: 84 }, cardIn]}>
                    <View style={styles.grab} pointerEvents="none" />
                    <Text
                      pointerEvents="none"
                      numberOfLines={1}
                      style={[styles.folder, { color: ct.ink2, right: PAD + 44 + 10 }]}
                    >
                      {dirOf.id === f.id ? dirOf.dir : ''}
                    </Text>
                    <BouncePress
                      onPress={closeCard}
                      style={[styles.closeBtn, { backgroundColor: ct.field, borderColor: ct.glassBrd }]}
                      accessibilityLabel="閉じる"
                    >
                      <ChevronDown size={22} color={ct.ink} strokeWidth={2} />
                    </BouncePress>
                  </Animated.View>
                  <Animated.View style={[styles.abs, { top: 86, left: PAD, right: PAD }, cardIn]}>
                    <SeekBar />
                  </Animated.View>
                  <Animated.View
                    pointerEvents="box-none"
                    style={[styles.abs, { top: TRANSPORT_CY - 22, left: wc / 2 - 148 - 22 }, cardIn]}
                  >
                    <LoopButton size={44} />
                  </Animated.View>
                  <Animated.View
                    pointerEvents="box-none"
                    style={[styles.abs, { top: TRANSPORT_CY - 22, left: wc / 2 + 148 - 22 }, cardIn]}
                  >
                    <AbButton size={44} />
                  </Animated.View>
                  <Animated.View
                    style={[styles.abs, { top: TAIL_Y, left: PAD, right: PAD, gap: 10 }, cardIn]}
                    onLayout={(e) => {
                      const target = TAIL_Y + e.nativeEvent.layout.height + BOTTOM_PAD;
                      if (!measured.current) {
                        measured.current = true;
                        hc.set(target);
                      } else hc.set(withTiming(target, { duration: 180 }));
                    }}
                  >
                    <AbEditBar />
                    <View style={styles.speedRow}>
                      <BouncePress
                        onPress={() => setSpeedOpen((v) => !v)}
                        style={[styles.rateBtn, { backgroundColor: speedOpen ? ct.freshBg : ct.field }]}
                        accessibilityLabel="速度の細かい調整"
                      >
                        <Text style={[styles.rateTxt, { color: ct.ink }]}>{fmtRate(rateNow)}</Text>
                      </BouncePress>
                      {SPEEDS.map((v) => {
                        const on = Math.abs(rateNow - v) < 0.001;
                        return (
                          <BouncePress
                            key={v}
                            onPress={() => setRate(v)}
                            style={[styles.chip, { backgroundColor: on ? ct.freshBg : ct.field }]}
                            accessibilityLabel={`速度 ${v}倍`}
                          >
                            <Text style={[styles.chipTxt, { color: on ? ct.fresh : ct.ink2 }]}>{v}</Text>
                          </BouncePress>
                        );
                      })}
                    </View>
                    {speedOpen ? <SpeedSlider showValue={false} /> : null}
                  </Animated.View>
                </View>
              ) : null}

              {/* 共通部品：ミニとカードで同じ要素が動く */}
              <Animated.View pointerEvents="none" style={[styles.abs, styles.thumbBox, { backgroundColor: ct.field }, thumbFly]}>
                <Icon size={20} color={ct.fresh} strokeWidth={1.9} />
              </Animated.View>
              <Animated.View pointerEvents="none" style={[styles.abs, titleBox, styles.titleBox]}>
                <Animated.Text numberOfLines={1} style={[styles.name, { color: ct.ink }, titleText]}>
                  {f.name}
                </Animated.Text>
              </Animated.View>
              <Animated.View style={[styles.abs, styles.sz56, backFly]}>
                <SkipButton dir="back" size={56} icon={31} />
              </Animated.View>
              <Animated.View style={[styles.abs, styles.sz84, playFly]}>
                <BouncePress
                  onPress={togglePlay}
                  style={styles.playBtn}
                  accessibilityLabel={m.playing ? '一時停止' : '再生'}
                >
                  <Animated.View
                    pointerEvents="none"
                    style={[StyleSheet.absoluteFill, styles.playFill, { backgroundColor: ct.freshBg }, playFill]}
                  />
                  {m.playing ? (
                    <Pause size={44} color={ct.ink} fill={ct.ink} />
                  ) : (
                    <Play size={44} color={ct.ink} fill={ct.ink} style={{ marginLeft: 4 }} />
                  )}
                </BouncePress>
              </Animated.View>
              <Animated.View style={[styles.abs, styles.sz56, fwdFly]}>
                <SkipButton dir="fwd" size={56} icon={31} />
              </Animated.View>

              <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, progFade]}>
                {m.ab && m.duration > 0 ? (
                  <View
                    style={[
                      styles.prog,
                      {
                        left: `${(m.ab.a / m.duration) * 100}%`,
                        width: `${((m.ab.b - m.ab.a) / m.duration) * 100}%`,
                        backgroundColor: ct.fresh,
                        opacity: m.loop ? 0.45 : 0.25,
                      },
                    ]}
                  />
                ) : null}
                <View style={[styles.prog, { width: `${frac * 100}%`, backgroundColor: ct.fresh }]} />
              </Animated.View>
            </ForceDarkCtx.Provider>
          </Animated.View>
        </GestureDetector>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  dim: { backgroundColor: '#000', zIndex: 19 },
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 20 },
  box: { borderCurve: 'circular', borderWidth: 1, overflow: 'hidden' },
  abs: { position: 'absolute' },
  cardLayer: { position: 'absolute', top: 0, left: '50%', height: 600 },
  dragZone: { position: 'absolute', top: 0, left: 0, right: 0, height: 84 },
  grab: {
    position: 'absolute',
    top: 8,
    alignSelf: 'center',
    left: '50%',
    marginLeft: -19,
    width: 38,
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.28)',
  },
  folder: { position: 'absolute', left: PAD, top: 56, fontSize: 13 },
  closeBtn: {
    position: 'absolute',
    top: 20,
    right: PAD,
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
  },
  thumbBox: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', left: 0, top: 0 },
  titleBox: { justifyContent: 'center' },
  name: { fontWeight: '600' },
  sz56: { left: 0, top: 0, width: 56, height: 56 },
  sz84: { left: 0, top: 0, width: 84, height: 84 },
  playBtn: { width: 84, height: 84, borderRadius: 42 },
  playFill: { borderRadius: 42 },
  speedRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rateBtn: { width: 62, height: 40, borderRadius: 20 },
  rateTxt: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  chip: { flex: 1, height: 40, borderRadius: 20 },
  chipTxt: { fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  prog: { position: 'absolute', left: 0, bottom: 0, height: 2 },
});
