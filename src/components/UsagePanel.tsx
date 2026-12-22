import { StyleSheet, Text, View } from 'react-native';
import { LimitRing } from '@/components/LimitRing';
import { Skeleton, SkeletonGate, SkeletonText } from '@/components/Skeleton';
import {
  CREDITS_META,
  LIMITS_META,
  type Credit,
  creditUi,
  fmtCredit,
  fmtCu,
  fmtCuLeft,
  fmtReset,
  useColab,
  useCredits,
  useLimits,
} from '@/lib/sessions';
import { useTheme } from '@/theme';

// セッション一覧（wide）の右列：使用量の詳細（limit シートと同じ内容を常設）
export function UsagePanel() {
  const t = useTheme();
  const lq = useLimits();
  const cq = useCredits();
  const colab = useColab();
  const cu = colab.data;
  const { loading } = creditUi.useStore();
  const rule = { borderBottomColor: t.glassBrd };

  return (
    <View>
      {LIMITS_META.map((m) => {
        const d = lq.data?.[m.id];
        const v = d?.remain ?? null;
        return (
          <View key={m.id} style={[styles.card, rule]}>
            <Text style={[styles.name, { color: t.ink }]}>{m.name}</Text>
            <View style={styles.body}>
              {lq.isPending ? (
                <SkeletonGate>
                  <Skeleton width={RING} height={RING} radius={RING / 2} />
                  <View style={{ gap: 8 }}>
                    <SkeletonText style={styles.line} chars={7} />
                    <SkeletonText style={styles.line} chars={11} />
                  </View>
                </SkeletonGate>
              ) : (
                <>
                  <LimitRing value={v} size={RING} stroke={5} font={14} />
                  <View style={styles.lines}>
                    <Text style={[styles.line, { color: t.ink }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                      <Text style={{ color: t.ink2 }}>残り　</Text>
                      {v === null ? '—' : `${v}%`}
                    </Text>
                    <Text style={[styles.line, { color: t.ink }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                      <Text style={{ color: t.ink2 }}>リセット　</Text>
                      {fmtReset(d?.reset)}
                    </Text>
                  </View>
                </>
              )}
            </View>
          </View>
        );
      })}
      {CREDITS_META.map((m) => {
        const c: Credit | null | undefined = cq.data?.[m.id];
        return (
          <View key={m.id} style={[styles.card, rule]}>
            <Text style={[styles.name, { color: t.ink }]}>{m.name}</Text>
            {cq.isPending ? (
              <SkeletonGate>
                <View style={styles.credit}>
                  <Skeleton width={76} height={22} />
                </View>
                <SkeletonText style={styles.line} chars={11} />
              </SkeletonGate>
            ) : (
              <>
                <Text
                  style={[styles.amount, { color: c && !loading ? t.ink : t.ink2 }]}
                  numberOfLines={1}
                >
                  {fmtCredit(c)}
                </Text>
                <Text style={[styles.line, { color: t.ink }]}>
                  <Text style={{ color: t.ink2 }}>期限　</Text>
                  {c?.expires ? c.expires.replace(/^(\d+)-0?(\d+)-0?(\d+)$/, '$1/$2/$3') : '—'}
                </Text>
              </>
            )}
          </View>
        );
      })}
      <View style={[styles.card, rule]}>
        <Text style={[styles.name, { color: t.ink }]}>Colab</Text>
        {colab.isPending ? (
          <SkeletonGate>
            <View style={styles.credit}>
              <Skeleton width={76} height={22} />
            </View>
          </SkeletonGate>
        ) : (
          <>
            <Text style={[styles.amount, { color: cu ? t.ink : t.ink2 }]} numberOfLines={1}>
              {fmtCu(cu)}
            </Text>
            {cu && cu.rate > 0 ? (
              <>
                <Text style={[styles.line, { color: t.ink }]}>
                  <Text style={{ color: t.ink2 }}>消費　</Text>
                  {cu.rate.toFixed(2)} CU/時
                </Text>
                <Text style={[styles.line, { color: t.ink }]}>
                  <Text style={{ color: t.ink2 }}>あと　</Text>
                  {fmtCuLeft(cu)}
                </Text>
              </>
            ) : null}
          </>
        )}
      </View>
    </View>
  );
}

const RING = 52;

const styles = StyleSheet.create({
  card: { paddingHorizontal: 16, paddingVertical: 10, gap: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  name: { fontSize: 13, fontWeight: '600' },
  body: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: RING },
  credit: { height: 28, justifyContent: 'center' },
  amount: { fontSize: 22, lineHeight: 28, fontWeight: '700', fontVariant: ['tabular-nums'] },
  lines: { flex: 1, minWidth: 0, gap: 4 },
  line: { fontSize: 13 },
});
