'use no memo';
import * as Haptics from 'expo-haptics';
import { type ReactNode, useEffect } from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';

// 押下の反応の値（実機で詰めるときはここだけ触る）
export const BOUNCE = {
  // 押した瞬間：すぐ凹む
  pressScale: 0.86,
  pressSpring: { damping: 18, stiffness: 600 },
  // 離したとき：行き過ぎてから戻る（ぽよん）。rest へ戻る途中で releasePeak 付近まで膨らむ
  releasePeak: 1.06,
  releaseSpring: { damping: 8.5, stiffness: 350 },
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

// ミニバー・カードの丸ボタン用。押すと凹み、離すと弾んで戻る。暗くはしない。
export function BouncePress({ style, onPress, onLongPress, accessibilityLabel, pulse, children }: Props) {
  const scale = useSharedValue(1);
  const hl = useSharedValue(0);
  useEffect(() => {
    if (!pulse) return;
    hl.set(withSequence(withTiming(1, { duration: BOUNCE.highlightInMs }), withTiming(0, { duration: BOUNCE.highlightOutMs })));
    scale.set(
      withSequence(
        withTiming(BOUNCE.pressScale, { duration: 70 }),
        withSpring(1, { ...BOUNCE.releaseSpring, velocity: (BOUNCE.releasePeak - BOUNCE.pressScale) * 12 }),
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
        // 現在値から 1 へ。初速を付けて、行き過ぎ（releasePeak 付近）から戻す
        scale.set(withSpring(1, { ...BOUNCE.releaseSpring, velocity: (BOUNCE.releasePeak - BOUNCE.pressScale) * 12 }));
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
