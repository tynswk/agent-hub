'use no memo';
// 全画面プレーヤーの操作部品：シークバー（区間 A-B）、ループ、速度スライダー
import * as Haptics from 'expo-haptics';
import { Check, Crosshair, Repeat, Trash2 } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GestureDetector, useSimultaneousGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { BouncePress } from '@/components/BouncePress';
import { Press } from '@/components/Press';
import {
  AB_MIN,
  type Ab,
  enterAbEdit,
  exitAbEdit,
  media,
  seekTo,
  setAb,
  setLoop,
  setRate,
} from '@/lib/drive/media';
import { mmss } from '@/lib/drive/util';
import { useTheme } from '@/theme';

const HANDLE_W = 30;

export function SeekBar() {
  const t = useTheme();
  const m = media.useStore();
  const [w, setW] = useState(1);
  const drag = useRef<{ which: 'a' | 'b'; x0: number; v0: number } | null>(null);
  const dur = m.duration;
  const px = (sec: number) => (dur > 0 ? (sec / dur) * w : 0);
  // Apple Music と同じ相対シーク：タップした位置へは飛ばず、指を動かした分だけ進める・戻す。
  // つまんでいる間はバーを太くし、位置と時刻だけ先に動かして、離したときに一度だけシークする
  const scrub = useRef<{ x0: number; t0: number; t: number } | null>(null);
  const [scrubT, setScrubT] = useState<number | null>(null);
  const scrubTo = (pageX: number) => {
    const s = scrub.current;
    if (!s || dur <= 0) return;
    s.t = Math.max(0, Math.min(dur, s.t0 + ((pageX - s.x0) / w) * dur));
    setScrubT(s.t);
  };
  const endScrub = () => {
    const s = scrub.current;
    scrub.current = null;
    setScrubT(null);
    if (s && s.t !== s.t0) seekTo(s.t);
  };
  const moveHandle = (pageX: number) => {
    const d = drag.current;
    const ab = media.get().ab;
    if (!d || !ab || dur <= 0) return;
    const v = d.v0 + ((pageX - d.x0) / w) * dur;
    if (d.which === 'a') setAb({ a: Math.max(0, Math.min(ab.b - AB_MIN, v)), b: ab.b }, false);
    else setAb({ a: ab.a, b: Math.min(dur, Math.max(ab.a + AB_MIN, v)) }, false);
  };
  const handle = (which: 'a' | 'b') => ({
    onStartShouldSetResponder: () => true,
    onResponderTerminationRequest: () => false,
    onResponderGrant: (e: { nativeEvent: { pageX: number } }) => {
      const ab = media.get().ab;
      if (ab) drag.current = { which, x0: e.nativeEvent.pageX, v0: ab[which] };
    },
    onResponderMove: (e: { nativeEvent: { pageX: number } }) => moveHandle(e.nativeEvent.pageX),
    onResponderRelease: () => {
      drag.current = null;
      setAb(media.get().ab);
    },
    onResponderTerminate: () => {
      drag.current = null;
      setAb(media.get().ab);
    },
  });
  const ab = m.ab;
  const shownT = scrubT ?? m.time;
  const frac = dur > 0 ? Math.min(1, shownT / dur) : 0;
  const thick = scrubT !== null;
  return (
    <View>
      <View
        onLayout={(e) => setW(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => {
          const t0 = media.get().time;
          scrub.current = { x0: e.nativeEvent.pageX, t0, t: t0 };
          setScrubT(media.get().time);
        }}
        onResponderMove={(e) => scrubTo(e.nativeEvent.pageX)}
        onResponderRelease={endScrub}
        onResponderTerminate={endScrub}
        style={{ height: 40, justifyContent: 'center' }}
      >
        <View style={[styles.track, { backgroundColor: t.line }, thick && styles.trackThick]}>
          {ab ? (
            <View
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: px(ab.a),
                width: px(ab.b - ab.a),
                backgroundColor: t.fresh,
                opacity: m.abEdit || m.loop ? 0.4 : 0.2,
              }}
            />
          ) : null}
          <View style={{ width: `${frac * 100}%`, height: thick ? 10 : 4, borderRadius: thick ? 5 : 2, backgroundColor: t.fresh }} />
        </View>
        {m.abEdit && ab ? (
          <>
            {(['a', 'b'] as const).map((k) => (
              <View
                key={k}
                {...handle(k)}
                style={[styles.handle, { left: px(ab[k]) - HANDLE_W / 2 }]}
                accessibilityLabel={k === 'a' ? '区間の始点' : '区間の終点'}
              >
                <View style={[styles.grip, { backgroundColor: t.fresh }]} />
                <Text style={[styles.hl, { color: t.fresh }]}>{k.toUpperCase()}</Text>
              </View>
            ))}
          </>
        ) : null}
      </View>
      <View style={styles.times}>
        <Text style={[styles.time, { color: thick ? t.ink : t.ink2 }]}>{mmss(shownT)}</Text>
        <Text style={[styles.time, { color: t.ink2 }]}>{mmss(m.duration)}</Text>
      </View>
    </View>
  );
}

// Repeat：タップでオン／オフ、長押しで区間編集
export function LoopButton({ size = 44 }: { size?: number }) {
  const t = useTheme();
  const m = media.useStore();
  return (
    <BouncePress
      onPress={() => setLoop(!media.get().loop)}
      onLongPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        enterAbEdit();
      }}
      style={{ width: size, height: size, borderRadius: size / 2 }}
      accessibilityLabel="ループ"
    >
      <Repeat size={size * 0.5} color={m.loop ? t.fresh : t.ink2} strokeWidth={m.loop ? 2.2 : 1.8} />
    </BouncePress>
  );
}

// A-B：タップで区間編集の入／切（区間がなければ今の位置から作る）、長押しで区間を消す
export function AbButton({ size = 44 }: { size?: number }) {
  const t = useTheme();
  const m = media.useStore();
  const on = !!m.ab;
  return (
    <BouncePress
      onPress={() => (media.get().abEdit ? exitAbEdit() : enterAbEdit())}
      onLongPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        setAb(null);
        exitAbEdit();
      }}
      style={{ width: size, height: size, borderRadius: size / 2 }}
      accessibilityLabel="区間 A-B"
    >
      <Text style={{ color: on ? t.fresh : t.ink2, fontSize: size * 0.32, fontWeight: '800' }}>A–B</Text>
    </BouncePress>
  );
}

function EditBtn({ children, onPress, label }: { children: React.ReactNode; onPress: () => void; label: string }) {
  const t = useTheme();
  return (
    <Press
      mode="dim"
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      accessibilityLabel={label}
      style={[styles.editBtn, { backgroundColor: t.field, borderColor: t.glassBrd }]}
    >
      {children}
    </Press>
  );
}

// 区間編集中だけ出る小さなボタン列
export function AbEditBar() {
  const t = useTheme();
  const m = media.useStore();
  if (!m.abEdit) return null;
  const setFromNow = (which: 'a' | 'b') => {
    const { ab, time, duration } = media.get();
    if (!ab) return;
    const next: Ab =
      which === 'a'
        ? { a: Math.max(0, Math.min(ab.b - AB_MIN, time)), b: ab.b }
        : { a: ab.a, b: Math.min(duration > 0 ? duration : time, Math.max(ab.a + AB_MIN, time)) };
    setAb(next);
  };
  return (
    <View style={styles.editRow}>
      <EditBtn label="今の位置を始点に" onPress={() => setFromNow('a')}>
        <Text style={[styles.hl2, { color: t.fresh }]}>A</Text>
        <Crosshair size={16} color={t.ink} />
      </EditBtn>
      <EditBtn label="今の位置を終点に" onPress={() => setFromNow('b')}>
        <Text style={[styles.hl2, { color: t.fresh }]}>B</Text>
        <Crosshair size={16} color={t.ink} />
      </EditBtn>
      <EditBtn
        label="区間を消す"
        onPress={() => {
          setAb(null);
          exitAbEdit();
        }}
      >
        <Trash2 size={17} color={t.ink} />
      </EditBtn>
      <EditBtn label="完了" onPress={exitAbEdit}>
        <Check size={18} color={t.fresh} strokeWidth={2.4} />
      </EditBtn>
    </View>
  );
}

// ---- 速度スライダー（0.5〜2.0・0.05刻み）
const R_MIN = 0.5;
const R_MAX = 2;
const R_STEP = 0.05;
const TICK = 0.25;
const TICKS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const THUMB = 26;

const rateFrac = (r: number) => {
  'worklet';
  return (r - R_MIN) / (R_MAX - R_MIN);
};
export const fmtRate = (r: number) => `${+r.toFixed(2)}×`;

function tickHaptic() {
  Haptics.selectionAsync();
}
function commitRate(r: number) {
  setRate(r);
}

export function SpeedSlider({ showValue = true }: { showValue?: boolean }) {
  const t = useTheme();
  const m = media.useStore();
  const [w, setW] = useState(1);
  const width = useSharedValue(1);
  const pos = useSharedValue(rateFrac(m.rate));
  const last = useSharedValue(m.rate);
  const tick = useSharedValue(Math.floor(m.rate / TICK + 1e-6));

  useEffect(() => {
    pos.set(rateFrac(m.rate));
    last.set(m.rate);
    tick.set(Math.floor(m.rate / TICK + 1e-6));
  }, [m.rate, pos, last, tick]);

  const apply = (x: number) => {
    'worklet';
    const raw = R_MIN + Math.max(0, Math.min(1, (x - THUMB / 2) / (width.value - THUMB))) * (R_MAX - R_MIN);
    let v = Math.round(raw / R_STEP) * R_STEP;
    if (Math.abs(raw - 1) <= 0.03) v = 1;
    v = Math.round(Math.max(R_MIN, Math.min(R_MAX, v)) * 100) / 100;
    pos.set((v - R_MIN) / (R_MAX - R_MIN));
    if (v === last.get()) return;
    last.set(v);
    const k = Math.floor(v / TICK + 1e-6);
    if (k !== tick.get()) {
      tick.set(k);
      scheduleOnRN(tickHaptic);
    }
    scheduleOnRN(commitRate, v);
  };

  const pan = usePanGesture({
    minDistance: 0,
    onUpdate: (e) => {
      'worklet';
      apply(e.x);
    },
  });
  const dbl = useTapGesture({
    numberOfTaps: 2,
    onDeactivate: () => {
      'worklet';
      pos.set(rateFrac(1));
      last.set(1);
      tick.set(Math.floor(1 / TICK + 1e-6));
      scheduleOnRN(tickHaptic);
      scheduleOnRN(commitRate, 1);
    },
  });
  const gesture = useSimultaneousGestures(pan, dbl);
  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pos.get() * (width.value - THUMB) }],
  }));
  const inner = Math.max(1, w - THUMB);

  return (
    <View style={{ gap: 6 }}>
      {showValue ? <Text style={[styles.rateText, { color: t.ink }]}>{fmtRate(m.rate)}</Text> : null}
      <GestureDetector gesture={gesture}>
        <View
          onLayout={(e) => {
            setW(e.nativeEvent.layout.width);
            width.value = e.nativeEvent.layout.width;
          }}
          style={{ height: 44, justifyContent: 'center' }}
        >
          <View style={[styles.rtrack, { backgroundColor: t.line }]} />
          {TICKS.map((r) => (
            <View
              key={r}
              pointerEvents="none"
              style={[
                styles.tickMark,
                { left: THUMB / 2 + rateFrac(r) * inner - 1, backgroundColor: r === 1 ? t.ink2 : t.line, height: r === 1 ? 14 : 10, top: r === 1 ? 15 : 17 },
              ]}
            />
          ))}
          <Animated.View
            pointerEvents="none"
            style={[styles.thumb, { backgroundColor: t.fresh }, thumbStyle]}
          />
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  trackThick: { height: 10, borderRadius: 5 },
  handle: { position: 'absolute', top: 0, bottom: 0, width: HANDLE_W, alignItems: 'center', justifyContent: 'center' },
  grip: { width: 4, height: 28, borderRadius: 2 },
  hl: { position: 'absolute', top: -2, fontSize: 11, fontWeight: '800' },
  times: { flexDirection: 'row', justifyContent: 'space-between' },
  time: { fontSize: 12.5, fontVariant: ['tabular-nums'] },
  editRow: { flexDirection: 'row', justifyContent: 'center', gap: 8 },
  editBtn: {
    minWidth: 52,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  hl2: { fontSize: 14, fontWeight: '800' },
  rateText: { textAlign: 'center', fontSize: 20, fontWeight: '700', fontVariant: ['tabular-nums'] },
  rtrack: { position: 'absolute', left: THUMB / 2, right: THUMB / 2, height: 4, borderRadius: 2 },
  tickMark: { position: 'absolute', width: 2, borderRadius: 1 },
  thumb: { position: 'absolute', left: 0, width: THUMB, height: THUMB, borderRadius: THUMB / 2 },
});
