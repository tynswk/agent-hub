// 文脈の内訳。下から出るカード
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { contextColor } from '@/components/chat/ChatHeader';
import { SheetSurface } from '@/components/SheetHeader';
import { SkeletonText } from '@/components/Skeleton';
import { chatUi, contextRate, ctxParts, postToChat, useContextMeter, useHubStatus } from '@/lib/chat';
import { useTheme } from '@/theme';

const num = (n: number) => Math.round(n).toLocaleString('en-US');
const pct = (r: number) => (r > 0 && r < 0.01 ? '<1%' : `${Math.round(r * 100)}%`);

function Card() {
  const t = useTheme();
  const { chatId, context, busy } = chatUi.useStore();
  const { data: status } = useHubStatus(true);
  const meter = useContextMeter(status);
  const { used, max } = meter;
  const rate = contextRate(meter);
  const got = ctxParts.useStore();

  useEffect(() => {
    postToChat({ type: 'context' });
  }, [chatId, context, busy]);
  useEffect(() => () => ctxParts.set({ chatId: '', parts: null, done: false }), []);

  const here = got.done && got.chatId === chatId;
  const p = here ? got.parts : null;
  const sum = p ? p.user + p.answer + p.think + p.tool : 0;
  const rows = [
    { key: 'user', label: '自分の発言', n: p?.user, color: t.ink },
    { key: 'answer', label: '回答', n: p?.answer, color: t.fresh },
    { key: 'think', label: '思考', n: p?.think, color: t.ink2 },
    { key: 'tool', label: 'ツールの実行と結果', n: p?.tool, color: t.green },
    // 画面が数えた本文と、モデルが読んだ合計との差
    { key: 'base', label: 'ツールの定義・書式', n: p && used != null ? Math.max(0, used - sum) : undefined, color: t.dark ? '#565b64' : '#b3b9c2' },
  ];
  return (
    <View style={styles.body}>
      <View style={styles.head}>
        <Text style={[styles.big, { color: contextColor(t, rate ?? 0) }]}>
          {rate == null ? '–' : `${Math.round(rate * 100)}%`}
        </Text>
        <Text style={[styles.sum, { color: t.ink2 }]}>
          {used == null ? '–' : num(used)} / {max ? num(max) : '–'}
        </Text>
      </View>
      <View style={[styles.track, { backgroundColor: t.field }]}>
        {max
          ? rows.map((r) =>
              r.n ? <View key={r.key} style={{ width: `${Math.min(1, r.n / max) * 100}%`, backgroundColor: r.color }} /> : null,
            )
          : null}
      </View>
      {rows.map((r) => (
        <View key={r.key} style={styles.row}>
          <View style={[styles.mark, { backgroundColor: r.color }]} />
          <Text style={[styles.label, { color: t.ink }]}>{r.label}</Text>
          {here ? (
            <Text style={[styles.n, { color: t.ink }]}>{r.n == null ? '–' : num(r.n)}</Text>
          ) : (
            <SkeletonText style={styles.n} chars={4} />
          )}
          <Text style={[styles.pct, { color: t.ink2 }]}>{here && r.n != null && max ? pct(r.n / max) : ''}</Text>
        </View>
      ))}
      <View style={[styles.row, styles.last, { borderTopColor: t.glassBrd }]}>
        <View style={[styles.mark, { borderWidth: 1, borderColor: t.ink2 }]} />
        <Text style={[styles.label, { color: t.ink }]}>空き</Text>
        <Text style={[styles.n, { color: t.ink }]}>{used == null || !max ? '–' : num(Math.max(0, max - used))}</Text>
        <Text style={[styles.pct, { color: t.ink2 }]}>{rate == null ? '' : pct(1 - rate)}</Text>
      </View>
    </View>
  );
}

export default function ChatContextSheet() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  if (Platform.OS === 'ios') {
    return (
      <SheetSurface>
        <View style={styles.sheet}>
          <Card />
        </View>
      </SheetSurface>
    );
  }
  return (
    <View style={styles.back}>
      <Pressable
        style={[StyleSheet.absoluteFill, styles.scrim]}
        onPress={() => router.back()}
        accessibilityLabel="閉じる"
      />
      <Animated.View
        entering={SlideInDown.duration(160)}
        style={[
          styles.card,
          { backgroundColor: t.paper2, borderColor: t.glassBrd, marginBottom: Math.max(insets.bottom, 12) },
        ]}
      >
        <Card />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { paddingTop: 18 },
  back: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: 12 },
  scrim: { backgroundColor: 'rgba(0,0,0,0.55)' },
  card: { width: '100%', maxWidth: 480, borderRadius: 22, borderCurve: 'continuous', borderWidth: 1 },
  body: { paddingHorizontal: 22, paddingTop: 18, paddingBottom: 14 },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  big: { fontSize: 30, fontWeight: '700', fontVariant: ['tabular-nums'] },
  sum: { fontSize: 14, fontVariant: ['tabular-nums'] },
  track: { height: 10, borderRadius: 5, overflow: 'hidden', flexDirection: 'row', gap: 1, marginTop: 10, marginBottom: 10 },
  row: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 10 },
  last: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 4, paddingTop: 4 },
  mark: { width: 10, height: 10, borderRadius: 3 },
  label: { flex: 1, minWidth: 0, fontSize: 15 },
  n: { fontSize: 15, fontVariant: ['tabular-nums'] },
  pct: { width: 44, textAlign: 'right', fontSize: 13, fontVariant: ['tabular-nums'] },
});
