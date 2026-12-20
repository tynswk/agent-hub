import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { Folder, MessageCircle, Terminal, Wallet } from 'lucide-react-native';
import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  GestureDetector,
  useCompetingGestures,
  usePanGesture,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { Glass, liquidGlass } from '@/components/Glass';
import { tabBoot } from '@/tabState';
import { BAR_H, useTheme } from '@/theme';
import { useWindowSize } from '@/lib/layout';

type BottomTabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

export const LAST_TAB_KEY = 'agenthub.lastTab';

const ICONS = { index: Terminal, chat: MessageCircle, kakeibo: Wallet, drive: Folder } as const;
// 4 項目で幅いっぱいに使えるよう上限を広げる（各項目が 44pt 以上になる下限は MIN_ITEM_W）
const MAX_BAR_W = 340;
const MIN_ITEM_W = 44;
const PAD = 5;
const SPRING = { damping: 22, stiffness: 260, mass: 0.7 };

export function PillTabBar({ state, descriptors, navigateToTab }: BottomTabBarProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowSize();
  const n = state.routes.length;
  // 幅の狭い端末でも各項目を 44pt 以上に（余白 48 を削ってでも）。広い画面は上限 340
  const barW = Math.min(Math.max(width - 48, n * MIN_ITEM_W + PAD * 2 + 2), MAX_BAR_W);
  // borderWidth: 1 の上下左右 2px を引いた内側サイズで計算する
  const innerW = barW - 2;
  const innerH = BAR_H - 2;
  const step = (innerW - PAD * 2) / n;
  const pillH = innerH - PAD * 2;

  const pos = useSharedValue(state.index);
  const startPos = useSharedValue(state.index);

  useEffect(() => {
    pos.value = tabBoot.instant ? state.index : withSpring(state.index, SPRING);
    tabBoot.current = state.routes[state.index].name;
    AsyncStorage.setItem(LAST_TAB_KEY, state.routes[state.index].name).catch(() => {});
  }, [state.index, state.routes, pos]);

  const go = (index: number) => {
    const route = state.routes[index];
    if (!route || index === state.index) return;
    Haptics.selectionAsync();
    navigateToTab(route.key);
  };

  const pan = usePanGesture({
    activeOffsetX: [-8, 8],
    failOffsetY: [-14, 14],
    onBegin: () => {
      'worklet';
      startPos.value = pos.value;
    },
    onUpdate: (e) => {
      'worklet';
      const next = startPos.value + e.translationX / step;
      pos.value = Math.min(n - 1, Math.max(0, next));
    },
    onDeactivate: () => {
      'worklet';
      const target = Math.round(pos.value);
      pos.value = withSpring(target, SPRING);
      scheduleOnRN(go, target);
    },
  });

  const tap = useTapGesture({
    maxDistance: 10,
    onDeactivate: (e) => {
      'worklet';
      const target = Math.min(n - 1, Math.max(0, Math.floor((e.x - 1 - PAD) / step)));
      pos.value = withSpring(target, SPRING);
      scheduleOnRN(go, target);
    },
  });

  const gesture = useCompetingGestures(pan, tap);

  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pos.value * step }],
  }));

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrap, { bottom: Math.max(insets.bottom - 6, 12) }]}
    >
      <GestureDetector gesture={gesture}>
        <View
          style={[styles.bar, { width: barW, height: BAR_H, borderColor: liquidGlass ? 'transparent' : t.glassBrd }]}
        >
          <Glass radius={BAR_H / 2} border={false} blur={40} fill={t.field} interactive style={StyleSheet.absoluteFill} />
          <Animated.View
            style={[
              styles.pill,
              {
                left: PAD,
                top: PAD,
                width: step,
                height: pillH,
                borderRadius: pillH / 2,
                backgroundColor: t.pillOn,
              },
              pillStyle,
            ]}
          />
          {state.routes.map((route, i) => {
            const Icon = ICONS[route.name as keyof typeof ICONS] ?? Terminal;
            const focused = state.index === i;
            return (
              <View
                key={route.key}
                accessible
                accessibilityRole="tab"
                accessibilityLabel={descriptors[route.key].options.title ?? route.name}
                accessibilityState={{ selected: focused }}
                onAccessibilityTap={() => go(i)}
                pointerEvents="none"
                style={[styles.item, { left: PAD + i * step, top: PAD, width: step, height: pillH }]}
              >
                <Icon size={22} strokeWidth={2} color={focused ? t.fresh : t.ink2} />
              </View>
            );
          })}
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  bar: { borderRadius: BAR_H / 2, borderCurve: 'circular', borderWidth: 1, overflow: 'hidden' },
  pill: { position: 'absolute', borderCurve: 'circular' },
  item: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
});
