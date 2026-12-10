import { type ReactNode, createContext, useContext, useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  makeMutable,
  useAnimatedStyle,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '@/theme';

// 全ての塊が同じ不透明度で明滅する（周期 約1秒）。光の帯は流さない。
const pulse = makeMutable(1);
let users = 0;
let reduceMotion = false;
let reduceInit = false;

function sync() {
  cancelAnimation(pulse);
  if (users > 0 && !reduceMotion) {
    const ease = Easing.inOut(Easing.sin);
    pulse.value = withRepeat(
      withSequence(withTiming(0.4, { duration: 500, easing: ease }), withTiming(1, { duration: 500, easing: ease })),
      -1,
      false,
    );
  } else {
    pulse.value = 1;
  }
}

function acquire() {
  users += 1;
  if (!reduceInit) {
    reduceInit = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        reduceMotion = v;
        sync();
      })
      .catch(() => undefined);
    AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => {
      reduceMotion = v;
      sync();
    });
  }
  if (users === 1) sync();
  return () => {
    users -= 1;
    if (users === 0) sync();
  };
}

// SkeletonGate の中では、猶予の間は透明のまま場所だけ確保する（レイアウトを動かさない）
const GateCtx = createContext(true);

function useSkeletonPulse() {
  const visible = useContext(GateCtx);
  useEffect(acquire, []);
  return useAnimatedStyle(() => ({ opacity: visible ? pulse.value : 0 }));
}

// 塊。完成形の要素と同じ寸法を渡す
export function Skeleton({
  width,
  height,
  radius = 4,
  style,
}: {
  width?: number | `${number}%`;
  height: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const anim = useSkeletonPulse();
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ width, height, borderRadius: radius, backgroundColor: t.skel }, anim, style]}
    />
  );
}

// 文字の行。実物と同じ文字スタイルで高さを揃える（中身は透明な全角空白）
export function SkeletonText({
  style,
  chars,
  radius = 4,
}: {
  style: StyleProp<TextStyle>;
  chars: number;
  radius?: number;
}) {
  const t = useTheme();
  const anim = useSkeletonPulse();
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ alignSelf: 'flex-start', borderRadius: radius, backgroundColor: t.skel, overflow: 'hidden' }, anim]}
    >
      <Text style={[style, { color: 'transparent', backgroundColor: 'transparent' }]} numberOfLines={1}>
        {'　'.repeat(chars)}
      </Text>
    </Animated.View>
  );
}

// 読み込みが始まって ms 経ってもまだ続いているときだけ見せる（マウント時点から数える）。
// 読み込み中だけマウントして使う。
export function SkeletonGate({ ms = 150, children }: { ms?: number; children: ReactNode }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setOn(true), ms);
    return () => clearTimeout(id);
  }, [ms]);
  return <GateCtx.Provider value={on}>{children}</GateCtx.Provider>;
}

// 本文（ビューア・プレビュー）の読み込み用：不揃いな長さの行を並べる
const WIDTHS: (`${number}%`)[] = ['86%', '94%', '72%', '90%', '58%', '88%', '78%', '92%', '46%'];
export function BodySkeleton({ lines = 9 }: { lines?: number }) {
  return (
    <SkeletonGate>
      <View style={styles.body}>
        {Array.from({ length: lines }, (_, i) => (
          <Skeleton key={i} width={WIDTHS[i % WIDTHS.length]} height={14} />
        ))}
      </View>
    </SkeletonGate>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 14 },
});
