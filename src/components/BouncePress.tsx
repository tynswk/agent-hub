'use no memo';
import * as Haptics from 'expo-haptics';
import { type ReactNode, useEffect } from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';

// 押下の反応の値（実機で詰めるときはここだけ触る）
// Reanimated 4 は mass 省略時の既定が 4 なので必ず mass: 1 を明示する
export const BOUNCE = {
  // 押した瞬間：振動せずスッと凹む（臨界減衰・mass 1）
  pressScale: 0.86,
  pressSpring: { damping: 48, stiffness: 600, mass: 1 },
  // 離したとき：1回だけ 1.055 付近まで膨らんで、振動せずピタッと 1 へ戻る（臨界減衰・mass 1＋初速）
  releaseSpring: { damping: 41, stiffness: 420, mass: 1 },
  releaseVelocity: 8.5,
  // 後ろの丸いハイライト
  highlight: 'rgba(255,255,255,0.12)',
  highlightInMs: 80,
  highlightOutMs: 220,
};

type Props = {
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  onLongPress?: () => void;
  accessibilityLabel?: string;
  // 値が変わるたびに「凹んで弾む」を1回だけ再生する。
  // iOS で SwiftUI のメニューが上に重なり、押下がこの部品に届かないボタン用
  pulse?: number;
  children?: ReactNode;
};

// ミニバー・カードの丸ボタン用。押すと凹み、離すと1回だけ弾んで戻る。暗くはしない。
export function BouncePress({ style, onPress, onLongPress, accessibilityLabel, pulse, children }: Props) {
  const scale = useSharedValue(1);
  const hl = useSharedValue(0);
  useEffect(() => {
    if (!pulse) return;
    hl.set(withSequence(withTiming(1, { duration: BOUNCE.highlightInMs }), withTiming(0, { duration: BOUNCE.highlightOutMs })));
    scale.set(
      withSequence(
        withTiming(BOUNCE.pressScale, { duration: 70 }),
        withSpring(1, { ...BOUNCE.releaseSpring, velocity: BOUNCE.releaseVelocity }),
      ),
    );
  }, [pulse, hl, scale]);
  const body = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const glow = useAnimatedStyle(() => ({ opacity: hl.get() }));
  return (
    <Pressable
      onPressIn={() => {
        Haptics.selectionAsync();
        hl.set(withTiming(1, { duration: BOUNCE.highlightInMs }));
        scale.set(withSpring(BOUNCE.pressScale, BOUNCE.pressSpring));
      }}
      onPressOut={() => {
        hl.set(withTiming(0, { duration: BOUNCE.highlightOutMs }));
        // 臨界減衰＋初速で 1 回だけ膨らんで振動ゼロで戻る
        scale.set(withSpring(1, { ...BOUNCE.releaseSpring, velocity: BOUNCE.releaseVelocity }));
      }}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={style}
    >
      <Animated.View style={[styles.fill, body]}>
        <Animated.View pointerEvents="none" style={[styles.glow, glow]} />
        {children}
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  glow: { ...StyleSheet.absoluteFill, borderRadius: 999, backgroundColor: BOUNCE.highlight },
});
