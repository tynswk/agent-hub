import { router } from 'expo-router';
import { PanelLeft } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { GlassButton } from '@/components/Glass';
import { type HubStatus, chatUi, contextRate, useContextMeter, useHubJobs } from '@/lib/chat';
import { type Theme, useTheme } from '@/theme';

const RING = 30;
const STROKE = 2.6;

// 文脈の使用率の色。75% で琥珀、90% で赤
export const contextColor = (t: Theme, rate: number) => (rate >= 0.9 ? t.red : rate >= 0.75 ? t.fresh : t.ink);

// 使った割合の輪と、中の数字（%）
function ContextRing({ rate }: { rate: number | null }) {
  const t = useTheme();
  const r = (RING - STROKE) / 2;
  const c = 2 * Math.PI * r;
  const mid = RING / 2;
  return (
    <View style={styles.ring}>
      <Svg width={RING} height={RING} viewBox={`0 0 ${RING} ${RING}`}>
        <Circle cx={mid} cy={mid} r={r} fill="none" stroke={t.pillOn} strokeWidth={STROKE} />
        {rate ? (
          <Circle
            cx={mid}
            cy={mid}
            r={r}
            fill="none"
            stroke={contextColor(t, rate)}
            strokeWidth={STROKE}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - rate)}
            transform={`rotate(-90 ${mid} ${mid})`}
          />
        ) : null}
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.center]}>
        <Text style={[styles.pct, { color: t.ink }]} allowFontScaling={false}>
          {rate == null ? '–' : Math.round(rate * 100)}
        </Text>
      </View>
    </View>
  );
}

export function ChatTitle({ onSidebar }: { onSidebar: () => void }) {
  const t = useTheme();
  const { title } = chatUi.useStore();
  return (
    <View style={styles.title}>
      <GlassButton radius={20} fill={t.field} onPress={onSidebar} style={styles.btn} accessibilityLabel="サイドバー">
        <PanelLeft size={20} color={t.ink} strokeWidth={2} />
      </GlassButton>
      <Text style={[styles.name, { color: t.ink }]} numberOfLines={1}>
        {title || '新しいチャット'}
      </Text>
    </View>
  );
}

export function ContextButton({ status }: { status?: HubStatus }) {
  const t = useTheme();
  const rate = contextRate(useContextMeter(status));
  const jobs = useHubJobs(true).data;
  const runN = jobs?.running_jobs ?? 0;
  const schN = jobs?.active_schedules ?? 0;
  const badge = [runN > 0 ? `裏 ${runN}` : '', schN > 0 ? `定期 ${schN}` : ''].filter(Boolean).join(' · ');
  return (
    <View style={styles.rightWrap}>
      {badge ? (
        <View style={[styles.jobPill, { backgroundColor: t.field }]}>
          <Text style={[styles.jobText, { color: t.ink2 }]} allowFontScaling={false}>
            {badge}
          </Text>
        </View>
      ) : null}
      <GlassButton
        radius={20}
        fill={t.field}
        onPress={() => router.push('/chat-context')}
        style={styles.ctx}
        accessibilityRole="button"
        accessibilityLabel={rate == null ? '文脈の内訳' : `文脈 ${Math.round(rate * 100)}%、内訳`}
      >
        <ContextRing rate={rate} />
      </GlassButton>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingRight: 12 },
  name: { flex: 1, minWidth: 0, fontSize: 16, fontWeight: '700' },
  btn: { width: 40, height: 40, borderRadius: 20 },
  rightWrap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  jobPill: { height: 28, borderRadius: 14, paddingHorizontal: 10, justifyContent: 'center' },
  jobText: { fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  ctx: { width: 52, height: 40, borderRadius: 20 },
  ring: { width: RING, height: RING },
  center: { alignItems: 'center', justifyContent: 'center' },
  pct: { fontSize: 11, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
