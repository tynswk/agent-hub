import { BlurView } from 'expo-blur';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Background } from '@/components/Background';
import { HEADER_H, useTheme } from '@/theme';
import { useWindowControlsInset } from '../../modules/window-controls/src';

export function ScreenShell({
  title,
  right,
  children,
}: {
  title: ReactNode;
  right?: ReactNode;
  children?: ReactNode;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const wc = useWindowControlsInset();
  // 信号機が出ているときは、その右隣・縦中心に揃える
  const withControls = wc.left > 0;
  const shiftY = withControls && wc.top > 0 ? wc.top / 2 - (insets.top + HEADER_H / 2) : 0;
  return (
    <View style={[styles.flex, { backgroundColor: t.paper }]}>
      <Background />
      <View style={styles.flex}>{children}</View>
      <View
        style={[
          styles.header,
          { height: insets.top + HEADER_H, borderBottomColor: t.glassBrd },
        ]}
      >
        <BlurView intensity={60} tint={t.blurTint} style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: t.glass2 }]} />
        <View
          style={[
            styles.titleRow,
            { paddingTop: insets.top, transform: [{ translateY: shiftY }] },
            withControls && { paddingLeft: wc.left + 8 },
          ]}
        >
          {typeof title === 'string' ? <Text style={[styles.title, { color: t.ink }]}>{title}</Text> : title}
          {right}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    borderBottomWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  titleRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
  },
  title: { fontSize: 20, fontWeight: '700' },
});
