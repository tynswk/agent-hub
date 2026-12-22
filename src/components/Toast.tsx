import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Glass, liquidGlass } from '@/components/Glass';
import { Press } from '@/components/Press';
import { useTheme } from '@/theme';

export type ToastAction = { label: string; onPress: () => void };
type Listener = (msg: string, action?: ToastAction) => void;
const listeners = new Set<Listener>(); // ウインドウごとに1つ

// どこからでも呼べる（コンポーネントの外からも）。action を渡すと右に操作ボタンが付く（表示は少し長め）
export function toast(msg: string, action?: ToastAction) {
  listeners.forEach((show) => show(msg, action));
}

// 各ウインドウのルートに 1 つ置く。上から小さく出て、2.2 秒（操作つきと長い文は 5 秒）で戻る。
export function ToastHost() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [msg, setMsg] = useState('');
  const [action, setAction] = useState<ToastAction | undefined>(undefined);
  const y = useSharedValue(-120);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const hide = () => {
      y.value = withTiming(-120, { duration: 150, easing: Easing.out(Easing.cubic) });
    };
    const show: Listener = (m, a) => {
      setMsg(m);
      setAction(a);
      y.value = withTiming(0, { duration: 150, easing: Easing.out(Easing.cubic) });
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(hide, a || m.length > 40 ? 5000 : 2200);
    };
    listeners.add(show);
    return () => {
      listeners.delete(show);
    };
  }, [y]);

  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const press = () => {
    const a = action;
    if (timer.current) clearTimeout(timer.current);
    y.set(withTiming(-120, { duration: 150, easing: Easing.out(Easing.cubic) }));
    setAction(undefined);
    a?.onPress();
  };
  return (
    <Animated.View pointerEvents={action ? 'box-none' : 'none'} style={[styles.wrap, { top: insets.top + 8 }, style]}>
      <View style={[styles.pill, { borderColor: liquidGlass ? 'transparent' : t.glassBrd }]}>
        <Glass radius={18} border={false} blur={60} fill={t.glass} style={StyleSheet.absoluteFill} />
        <View style={styles.row}>
          <Text style={[styles.text, { color: t.ink }]} numberOfLines={2}>
            {msg}
          </Text>
          {action ? (
            <Press mode="dim" onPress={press} style={styles.action} accessibilityRole="button">
              <Text style={[styles.actionText, { color: t.fresh }]} numberOfLines={1}>
                {action.label}
              </Text>
            </Press>
          ) : null}
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 100 },
  pill: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    paddingHorizontal: 16,
    paddingVertical: 9,
    maxWidth: '86%',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  text: { fontSize: 13.5, fontWeight: '600', flexShrink: 1 },
  action: { minHeight: 32, justifyContent: 'center' },
  actionText: { fontSize: 13.5, fontWeight: '700' },
});
