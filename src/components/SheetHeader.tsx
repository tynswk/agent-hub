import { BlurView } from 'expo-blur';
import { Check, Play, X } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Loader } from '@/components/Loader';
import { Press } from '@/components/Press';
import { useTheme } from '@/theme';

const HEADER_BASE_H = 52;
const IOS_GRABBER_PAD = 10;

export function useSheetHeaderHeight(): number {
  const insets = useSafeAreaInsets();
  const top = Platform.OS === 'android' ? insets.top : IOS_GRABBER_PAD;
  return HEADER_BASE_H + top;
}

// 下から出るシートのすりガラス背景ラッパー
export function SheetSurface({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <GestureHandlerRootView
      style={[
        styles.flex,
        { backgroundColor: Platform.OS === 'ios' ? 'transparent' : t.paper2 },
      ]}
    >
      {Platform.OS === 'ios' ? (
        <>
          <BlurView intensity={75} tint={t.blurTint} style={StyleSheet.absoluteFill} />
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: t.dark ? 'rgba(18,19,22,0.42)' : 'rgba(255,255,255,0.55)' },
            ]}
          />
        </>
      ) : null}
      {children}
    </GestureHandlerRootView>
  );
}

// シートのヘッダ：× と ✓ だけ（formSheet での ScrollView 重なりを防ぐため上端に絶対固定）
export function SheetHeader({
  title,
  onClose,
  onOk,
  busy,
  okIcon = 'check',
  okLabel = '確定',
}: {
  title: string;
  onClose: () => void;
  onOk?: () => void;
  busy?: boolean;
  okIcon?: 'check' | 'play';
  okLabel?: string;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const top = Platform.OS === 'android' ? insets.top : IOS_GRABBER_PAD;
  return (
    <View
      style={[
        styles.row,
        {
          borderBottomColor: t.glassBrd,
          paddingTop: top,
          height: HEADER_BASE_H + top,
          backgroundColor: Platform.OS === 'ios' ? 'transparent' : t.paper2,
        },
      ]}
    >
      {Platform.OS === 'ios' ? (
        <>
          <BlurView intensity={65} tint={t.blurTint} style={StyleSheet.absoluteFill} />
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: t.dark ? 'rgba(18,19,22,0.35)' : 'rgba(255,255,255,0.45)' },
            ]}
          />
        </>
      ) : null}
      <Press mode="dim" onPress={onClose} style={styles.btn} accessibilityLabel="閉じる">
        <X size={21} color={t.ink} strokeWidth={2} />
      </Press>
      <View pointerEvents="none" style={[styles.titleWrap, { top }]}>
        <Text style={[styles.title, { color: t.ink }]} numberOfLines={1}>
          {title}
        </Text>
      </View>
      {onOk ? (
        <Press mode="dim" onPress={onOk} disabled={busy} style={styles.btn} accessibilityLabel={okLabel}>
          {busy ? (
            <Loader size={20} color={t.fresh} />
          ) : okIcon === 'play' ? (
            <Play size={19} color={t.fresh} fill={t.fresh} />
          ) : (
            <Check size={22} color={t.fresh} strokeWidth={2.4} />
          )}
        </Press>
      ) : (
        <View style={styles.btn} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  btn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  titleWrap: {
    position: 'absolute',
    left: 56,
    right: 56,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 16, fontWeight: '700' },
});
