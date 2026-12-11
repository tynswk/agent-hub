'use no memo';
import * as Haptics from 'expo-haptics';
import { VideoView } from 'expo-video';
import { ChevronDown, Film, Music, Pause, Play } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { BOUNCE, BouncePress } from '@/components/BouncePress';
import { Glass, liquidGlass } from '@/components/Glass';
import { AbButton, AbEditBar, LoopButton, SeekBar, SpeedSlider, fmtRate } from '@/components/drive/AudioControls';
import { SkipButton } from '@/components/drive/SkipButton';
import { fullPath } from '@/lib/drive/api';
import { media, playerCard, setPlayerCard, setRate, stopMedia, togglePlay } from '@/lib/drive/media';
import { useWindowId, useWindowSize } from '@/lib/layout';
import { BAR_H, useTheme } from '@/theme';

const SWIPE_CLOSE = 80;
const MINI_DISMISS = 56;
const MINI_EXPAND = 64;
const DUR = 320;
const EASE = Easing.bezier(0.2, 0.8, 0.2, 1);
const TIMING = { duration: DUR, easing: EASE };

// カードの寸法・配置（カード座標。上端 = 0）
const CARD_MAX_W = 560;
const MINI_MAX_W = 420;
const TREE_W = 340;
const PAD = 22;
const R_MINI = BAR_H / 2;
const R_CARD = 34;
const AUDIO_SEEK_Y = 86;
const AUDIO_TRANSPORT_CY = 196;
const AUDIO_TAIL_Y = 250;
const BOTTOM_PAD = 22;
const EST_H = AUDIO_TAIL_Y + 52 + BOTTOM_PAD;
const DRAG_RANGE = 260;
const SPEEDS = [0.75, 0.9, 1, 1.1, 1.25];

function lerp(a: number, b: number, p: number) {
  'worklet';
  return a + (b - a) * p;
}
const clamp01 = (x: number) => {
  'worklet';
  return Math.max(0, Math.min(1, x));
};
// iOS のシートと同じ双曲線ラバーバンド抵抗（0 以上の超過分を limit へ漸近させる）
function rubber(over: number, limit: number) {
  'worklet';
  if (over <= 0) return 0;
  return (over * 0.55 * limit) / (limit + 0.55 * over);
}
// Reanimated 4 は mass 省略時の既定が 4 なので mass: 1 を明示（臨界減衰 ζ=1.0 で突き抜けゼロ）
const OVER_SPRING = { damping: 39, stiffness: 380, mass: 1 };

// 共通部品：同じ要素が ミニの位置・大きさ → カードの位置・大きさ へ動く（基準はカードでの大きさ）
// ワークレット内から非ワークレット関数を呼ばないよう、位置オフセットはすべて数値で渡す
function useFlyStyle(
  p: SharedValue<number>,
  wm: number,
  w1: number,
  size: number,
  mini: number,
  miniFromRight: number,
  cardFromCenter: number,
  transportCy: number,
) {
  return useAnimatedStyle(() => {
    const q = clamp01(p.get());
    const cw = lerp(wm, w1, q);
    const cx = lerp(cw - miniFromRight, cw / 2 + cardFromCenter, q);
    const cy = lerp(BAR_H / 2, transportCy, q);
    return {
      transform: [{ translateX: cx - size / 2 }, { translateY: cy - size / 2 }, { scale: lerp(mini / size, 1, q) }],
    };
  });
}

export function MiniPlayer() {
  const t = useTheme();
  const m = media.useStore();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowSize();
  const winId = useWindowId();
  const f = m.file;
  const open = !!playerCard.useStore().ids[winId] && !!f;
  const [mounted, setMounted] = useState(false);
  const [speedOpen, setSpeedOpen] = useState(false);
  const [dirOf, setDirOf] = useState({ id: '', dir: '' });
  const [videoTailH, setVideoTailH] = useState(48);

  const p = useSharedValue(0);
  const hc = useSharedValue(EST_H);
  const measured = useRef(false);
  // ミニバーを下に引っ張って閉じるための沈み込み量（>= 0）と方向ロック（0:未定, 1:上展開, -1:下終了）
  const dy = useSharedValue(0);
  const dragDir = useSharedValue(0);
  // ミニバー自体のタップ押下スケール（押すと軽く凹み、離すと1回だけ弾んで戻る）
  const barScale = useSharedValue(1);
  // 展開カードの dragPan が onDeactivate 前に中断されたかを判別するフラグ
  const cardDragging = useSharedValue(false);

  const isVideo = !!f && f.mimeType.startsWith('video/');
  const split = width >= 600;
  const prepareExpand = () => setMounted((v) => (v ? v : true));
  const expand = () => setPlayerCard(winId, true);
  const closeCard = () => setPlayerCard(winId, false);
  const close = () => {
    Haptics.selectionAsync();
    stopMedia();
  };

  if (open && !mounted) setMounted(true);
  if (!f && mounted) {
    setMounted(false);
    setSpeedOpen(false);
  }
  const unmount = () => {
    setMounted(false);
    setSpeedOpen(false);
    measured.current = false;
  };
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open) {
      wasOpen.current = true;
      dy.set(0);
      // miniPan の超過戻り（p > 1）が走っているときはバネを上書きしない
      if (p.get() < 1) p.set(withTiming(1, TIMING));
    } else if (wasOpen.current) {
      wasOpen.current = false;
      p.set(
        withTiming(0, TIMING, (fin) => {
          'worklet';
          if (fin) scheduleOnRN(unmount);
        }),
      );
    }
  }, [open, p, dy]);

  const fid = f?.id;
  useEffect(() => {
    measured.current = false;
    const cur = media.get().file;
    if (!cur || cur.id !== fid) return;
    let live = true;
    fullPath(cur)
      .then((s) => live && setDirOf({ id: cur.id, dir: s.split('/').slice(0, -1).join(' / ') }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [fid, isVideo]);

  useEffect(() => {
    if (!f) {
      setPlayerCard(winId, false);
      wasOpen.current = false;
      p.set(0);
      dy.set(0);
      dragDir.set(0);
      barScale.set(1);
      measured.current = false;
    }
  }, [f, winId, p, dy, dragDir, barScale]);

  // ミニバー：上へ引っ張ると指に合わせてそのまま展開（最大より先もラバーバンド抵抗つきで引ける）、下へ引っ張ると再生を終了
  const miniPan = usePanGesture({
    enabled: !open,
    activeOffsetY: [-8, 8],
    failOffsetX: [-24, 24],
    onUpdate: (e) => {
      'worklet';
      let dir = dragDir.get();
      if (dir === 0) {
        if (e.translationY < -4) {
          dir = 1;
          dragDir.set(1);
          barScale.set(withSpring(1, BOUNCE.pressSpring));
          scheduleOnRN(prepareExpand);
        } else if (e.translationY > 4) {
          dir = -1;
          dragDir.set(-1);
          barScale.set(withSpring(1, BOUNCE.pressSpring));
        }
      }
      if (dir === 1) {
        dy.set(0);
        const raw = -e.translationY / DRAG_RANGE;
        p.set(raw <= 1 ? Math.max(0, raw) : 1 + rubber(raw - 1, 0.35));
      } else if (dir === -1) {
        p.set(0);
        dy.set(Math.max(0, e.translationY));
      }
    },
    onDeactivate: (e) => {
      'worklet';
      const dir = dragDir.get();
      if (dir === 1) {
        if (-e.translationY > MINI_EXPAND || e.velocityY < -500) {
          if (p.get() > 1) p.set(withSpring(1, OVER_SPRING));
          else p.set(withTiming(1, TIMING));
          scheduleOnRN(expand);
        } else {
          p.set(
            withTiming(0, TIMING, (fin) => {
              'worklet';
              if (fin) scheduleOnRN(unmount);
            }),
          );
        }
      } else if (dir === -1) {
        if (e.translationY > MINI_DISMISS || e.velocityY > 600) {
          scheduleOnRN(close);
        } else {
          dy.set(withSpring(0, OVER_SPRING));
        }
      }
      dragDir.set(0);
    },
    onFinalize: () => {
      'worklet';
      const dir = dragDir.get();
      if (dir === 1) {
        p.set(
          withTiming(0, TIMING, (fin) => {
            'worklet';
            if (fin) scheduleOnRN(unmount);
          }),
        );
      } else if (dir === -1) {
        dy.set(withSpring(0, OVER_SPRING));
      }
      dragDir.set(0);
    },
  });

  // 展開カードの上部を下へ引くとミニバーへ戻り、上へ引きすぎると抵抗されながら伸びる
  const dragPan = usePanGesture({
    enabled: open,
    activeOffsetY: [-10, 10],
    failOffsetX: [-24, 24],
    onUpdate: (e) => {
      'worklet';
      cardDragging.set(true);
      if (e.translationY < 0) {
        p.set(1 + rubber(-e.translationY / DRAG_RANGE, 0.35));
      } else {
        p.set(clamp01(1 - e.translationY / DRAG_RANGE));
      }
    },
    onDeactivate: (e) => {
      'worklet';
      cardDragging.set(false);
      if (e.translationY > SWIPE_CLOSE || e.velocityY > 800) scheduleOnRN(closeCard);
      else if (p.get() > 1) p.set(withSpring(1, OVER_SPRING));
      else p.set(withTiming(1, TIMING));
    },
    onFinalize: () => {
      'worklet';
      if (cardDragging.get()) {
        cardDragging.set(false);
        if (p.get() > 1) p.set(withSpring(1, OVER_SPRING));
        else p.set(withTiming(1, TIMING));
      }
    },
  });

  // ---- ミニバー（q = 0）と展開先（q = 1）の矩形
  const wm = Math.min(width - 24, MINI_MAX_W);
  const left0 = (width - wm) / 2;
  const bottom0 = Math.max(insets.bottom - 6, 12) + BAR_H + 10;

  const videoFull = isVideo && !split;
  const videoPane = isVideo && split;
  const w1 = videoFull
    ? width
    : videoPane
      ? Math.max(240, width - TREE_W - 24)
      : Math.min(CARD_MAX_W, width - 24);
  const left1 = videoFull ? 0 : videoPane ? TREE_W + 12 : (width - w1) / 2;
  const bottom1 = videoFull ? 0 : bottom0;
  const top1Pane = Math.max(insets.top, 12) + 8;
  const h1Video = videoFull ? height : Math.max(360, height - top1Pane - bottom1);
  const r1 = videoFull ? 0 : R_CARD;
  const topInset = videoFull ? insets.top : 0;
  const bottomInset = videoFull ? Math.max(insets.bottom, 16) : 0;
  // 2ペインで右画面へ動画を出している間は、左ペインをそのまま操作できるよう暗幕を敷かない
  const showDim = !videoPane;

  // ---- カード内部の縦位置（音声と動画で共通）
  const videoTop = topInset + 84;
  const videoH = isVideo ? Math.max(140, h1Video - videoTop - 14 - 164 - videoTailH - BOTTOM_PAD - bottomInset) : 0;
  const seekY = isVideo ? videoTop + videoH + 14 : AUDIO_SEEK_Y;
  const transportCy = isVideo ? seekY + 110 : AUDIO_TRANSPORT_CY;
  const tailY = isVideo ? transportCy + 54 : AUDIO_TAIL_Y;

  // 狭い右ペインでもトランスポート5ボタンがはみ出さないよう間隔を調整
  const innerW = w1 - PAD * 2;
  const skipOff = Math.min(84, Math.max(60, innerW * 0.24));
  const edgeOff = Math.min(148, Math.max(108, innerW * 0.43));
  const compactRate = innerW < 300;

  const box = useAnimatedStyle(() => {
    const raw = p.get();
    const q = clamp01(raw);
    const over = Math.max(0, raw - 1);
    const targetH = isVideo ? h1Video : hc.get();
    const stretch = over * (videoFull ? 28 : 72);
    const d = dy.get();
    return {
      left: lerp(left0, left1, q),
      bottom: lerp(bottom0, bottom1, q),
      width: lerp(wm, w1, q),
      height: lerp(BAR_H, targetH, q) + stretch,
      borderRadius: lerp(R_MINI, r1, q),
      opacity: 1 - Math.min(0.7, d / 140),
      transform: [{ translateY: d }, { scale: barScale.get() }],
    };
  });
  const dim = useAnimatedStyle(() => ({ opacity: showDim ? clamp01(p.get()) * 0.28 : 0 }));
  const cardIn = useAnimatedStyle(() => {
    const k = clamp01((clamp01(p.get()) - 0.4) / 0.6);
    return { opacity: k, transform: [{ translateY: (1 - k) * 18 }] };
  });

  const playFly = useFlyStyle(p, wm, w1, 84, 40, 66, 0, transportCy);
  const backFly = useFlyStyle(p, wm, w1, 56, 40, 106, -skipOff, transportCy);
  const fwdFly = useFlyStyle(p, wm, w1, 56, 40, 26, skipOff, transportCy);
  const thumbFly = useAnimatedStyle(() => {
    const q = clamp01(p.get());
    return {
      opacity: 1 - clamp01((q - 0.15) / 0.3),
      transform: [{ translateX: lerp(10, PAD, q) }, { translateY: lerp(10, topInset + 22, q) }],
    };
  });
  const titleBox = useAnimatedStyle(() => {
    const q = clamp01(p.get());
    const left = lerp(58, PAD, q);
    return {
      left,
      top: lerp(0, topInset + 26, q),
      height: lerp(BAR_H, 28, q),
      width: lerp(wm, w1, q) - left - lerp(132, PAD + 44 + 10, q),
    };
  });
  const titleText = useAnimatedStyle(() => ({ fontSize: lerp(15, 21, clamp01(p.get())) }));
  const playFill = useAnimatedStyle(() => ({ opacity: clamp01(p.get()) }));
  const progFade = useAnimatedStyle(() => ({ opacity: 1 - clamp01(p.get() * 3) }));

  if (!f || m.viewerOpen) return null;
  const Icon = isVideo ? Film : Music;
  const frac = m.duration > 0 ? Math.min(1, m.time / m.duration) : 0;
  const rateNow = m.rate;

  return (
    <Animated.View
      entering={FadeIn.duration(140)}
      exiting={FadeOut.duration(120)}
      style={StyleSheet.absoluteFill}
      pointerEvents="box-none"
    >
      <Animated.View pointerEvents={open && showDim ? 'auto' : 'none'} style={[StyleSheet.absoluteFill, styles.dim, dim]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={closeCard} accessibilityLabel="閉じる" />
      </Animated.View>
      <GestureDetector gesture={miniPan}>
        <Animated.View
          style={[
            styles.box,
            {
              borderWidth: videoFull && open ? 0 : 1,
              borderColor: liquidGlass ? 'transparent' : t.glassBrd,
            },
            box,
          ]}
        >
          {/* ミニバーとカードで同じ1枚の純正 Liquid Glass をそのまま広げる */}
          <Glass radius={mounted ? r1 : R_MINI} border={false} blur={40} fill={t.field} style={StyleSheet.absoluteFill} />

          <Pressable
            style={StyleSheet.absoluteFill}
            pointerEvents={open ? 'none' : 'auto'}
            onPressIn={() => {
              Haptics.selectionAsync();
              barScale.set(withSpring(0.97, BOUNCE.pressSpring));
            }}
            onPressOut={() => {
              barScale.set(withSpring(1, { ...BOUNCE.releaseSpring, velocity: 1.8 }));
            }}
            onPress={expand}
            accessibilityLabel="プレーヤーを開く"
          />

          {mounted ? (
            <View
              pointerEvents={open ? 'box-none' : 'none'}
              style={[styles.cardLayer, { width: w1, marginLeft: -w1 / 2, height: isVideo ? h1Video : 600 }]}
            >
              <GestureDetector gesture={dragPan}>
                <View style={[styles.dragZone, { top: topInset }]} />
              </GestureDetector>
              <Animated.View pointerEvents="box-none" style={[styles.abs, { top: topInset, left: 0, right: 0, height: 84 }, cardIn]}>
                <View style={[styles.grab, { backgroundColor: t.dark ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.22)' }]} pointerEvents="none" />
                <Text
                  pointerEvents="none"
                  numberOfLines={1}
                  style={[styles.folder, { color: t.ink2, right: PAD + 44 + 10 }]}
                >
                  {dirOf.id === f.id ? dirOf.dir : ''}
                </Text>
                <BouncePress
                  onPress={closeCard}
                  style={[styles.closeBtn, { backgroundColor: t.field, borderColor: t.glassBrd }]}
                  accessibilityLabel="閉じる"
                >
                  <ChevronDown size={22} color={t.ink} strokeWidth={2} />
                </BouncePress>
              </Animated.View>

              {isVideo ? (
                <Animated.View style={[styles.abs, styles.videoBox, { top: videoTop, left: PAD, right: PAD, height: videoH }, cardIn]}>
                  {m.player ? (
                    <VideoView
                      player={m.player}
                      style={StyleSheet.absoluteFill}
                      contentFit="contain"
                      nativeControls
                      allowsPictureInPicture
                      startsPictureInPictureAutomatically
                    />
                  ) : null}
                </Animated.View>
              ) : null}

              <Animated.View style={[styles.abs, { top: seekY, left: PAD, right: PAD }, cardIn]}>
                <SeekBar />
              </Animated.View>
              <Animated.View
                pointerEvents="box-none"
                style={[styles.abs, { top: transportCy - 22, left: w1 / 2 - edgeOff - 22 }, cardIn]}
              >
                <LoopButton size={44} />
              </Animated.View>
              <Animated.View
                pointerEvents="box-none"
                style={[styles.abs, { top: transportCy - 22, left: w1 / 2 + edgeOff - 22 }, cardIn]}
              >
                <AbButton size={44} />
              </Animated.View>
              <Animated.View
                style={[styles.abs, { top: tailY, left: PAD, right: PAD, gap: 10 }, cardIn]}
                onLayout={(e) => {
                  const h = Math.round(e.nativeEvent.layout.height);
                  if (isVideo) {
                    setVideoTailH((prev) => (prev === h ? prev : h));
                    return;
                  }
                  const target = tailY + h + BOTTOM_PAD;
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
                    style={[
                      styles.rateBtn,
                      compactRate && styles.rateBtnCompact,
                      { backgroundColor: speedOpen ? t.freshBg : t.field },
                    ]}
                    accessibilityLabel="速度の細かい調整"
                  >
                    <Text style={[styles.rateTxt, { color: t.ink }]}>{fmtRate(rateNow)}</Text>
                  </BouncePress>
                  {SPEEDS.map((v) => {
                    const on = Math.abs(rateNow - v) < 0.001;
                    return (
                      <BouncePress
                        key={v}
                        onPress={() => setRate(v)}
                        style={[styles.chip, { backgroundColor: on ? t.freshBg : t.field }]}
                        accessibilityLabel={`速度 ${v}倍`}
                      >
                        <Text style={[styles.chipTxt, { color: on ? t.fresh : t.ink2 }]}>{v}</Text>
                      </BouncePress>
                    );
                  })}
                </View>
                {speedOpen ? <SpeedSlider showValue={false} /> : null}
              </Animated.View>
            </View>
          ) : null}

          {/* 共通部品：ミニとカードで同じ要素が動く */}
          <Animated.View pointerEvents="none" style={[styles.abs, styles.thumbBox, { backgroundColor: t.field }, thumbFly]}>
            <Icon size={20} color={t.fresh} strokeWidth={1.9} />
          </Animated.View>
          <Animated.View pointerEvents="none" style={[styles.abs, titleBox, styles.titleBox]}>
            <Animated.Text numberOfLines={1} style={[styles.name, { color: t.ink }, titleText]}>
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
                style={[StyleSheet.absoluteFill, styles.playFill, { backgroundColor: t.freshBg }, playFill]}
              />
              {m.playing ? (
                <Pause size={44} color={t.ink} fill={t.ink} />
              ) : (
                <Play size={44} color={t.ink} fill={t.ink} style={{ marginLeft: 4 }} />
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
                    backgroundColor: t.fresh,
                    opacity: m.loop ? 0.45 : 0.25,
                  },
                ]}
              />
            ) : null}
            <View style={[styles.prog, { width: `${frac * 100}%`, backgroundColor: t.fresh }]} />
          </Animated.View>
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  dim: { backgroundColor: '#000', zIndex: 19 },
  box: { position: 'absolute', borderCurve: 'circular', overflow: 'hidden', zIndex: 20 },
  abs: { position: 'absolute' },
  cardLayer: { position: 'absolute', top: 0, left: '50%' },
  dragZone: { position: 'absolute', left: 0, right: 0, height: 84 },
  grab: {
    position: 'absolute',
    top: 8,
    alignSelf: 'center',
    left: '50%',
    marginLeft: -19,
    width: 38,
    height: 5,
    borderRadius: 3,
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
  videoBox: { borderRadius: 16, overflow: 'hidden', backgroundColor: '#000' },
  thumbBox: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', left: 0, top: 0 },
  titleBox: { justifyContent: 'center' },
  name: { fontWeight: '600' },
  sz56: { left: 0, top: 0, width: 56, height: 56 },
  sz84: { left: 0, top: 0, width: 84, height: 84 },
  playBtn: { width: 84, height: 84, borderRadius: 42 },
  playFill: { borderRadius: 42 },
  speedRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rateBtn: { width: 62, height: 40, borderRadius: 20 },
  rateBtnCompact: { width: 52 },
  rateTxt: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  chip: { flex: 1, minWidth: 0, height: 40, borderRadius: 20 },
  chipTxt: { fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  prog: { position: 'absolute', left: 0, bottom: 0, height: 2 },
});
