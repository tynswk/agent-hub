import { BlurView } from 'expo-blur';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLUMN_MAX, useControlsInset } from '@/lib/layout';
import { HEADER_H, useTheme } from '@/theme';

export function ScreenShell({
  title,
  right,
  column,
  children,
}: {
  title: ReactNode;
  right?: ReactNode;
  // 1 列表示の画面：内容を最大 720pt で中央に置く
  column?: boolean;
  children?: ReactNode;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const colEdge = column ? Math.max(0, (width - COLUMN_MAX) / 2) : 0;
  // 信号機が出ているときは、その右隣・縦中心に揃える（この列の左辺が信号機に重なるときだけ）
  const wc = useControlsInset(colEdge);
  const shiftY = wc.active && wc.top > 0 ? wc.top / 2 - (insets.top + HEADER_H / 2) : 0;
  return (
    <View style={[styles.flex, { backgroundColor: t.paper }, column && styles.column]}>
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
            wc.active && { paddingLeft: wc.left + 8 },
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
  column: { width: '100%', maxWidth: COLUMN_MAX, alignSelf: 'center' },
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
