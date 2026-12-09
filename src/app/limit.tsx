import { StyleSheet, Text, View } from 'react-native';
import { LimitRing } from '@/components/LimitRing';
import { SheetHeader, SheetSurface, useSheetHeaderHeight } from '@/components/SheetHeader';
import { useDiscardGuard } from '@/lib/discard';
import { GEMINI_SHEET, LIMITS_META, fmtCredit, fmtReset, limSheet, useGeminiCredit, useLimits } from '@/lib/sessions';
import { useTheme } from '@/theme';

// AI 上限の詳細：大きな円・残り %・リセット日時（Gemini API はクレジット残高と取得日時）
export default function LimitSheet() {
  const { id } = limSheet.useStore();
  return id === GEMINI_SHEET ? <CreditSheet /> : <QuotaSheet />;
}

function CreditSheet() {
  const t = useTheme();
  const headerH = useSheetHeaderHeight();
  const g = useGeminiCredit();
  const { close } = useDiscardGuard(false);
  return (
    <SheetSurface>
      <SheetHeader title="Gemini API" onClose={close} />
      <View style={[styles.body, { paddingTop: headerH + 20 }]}>
        <Text style={{ color: g.data ? t.ink : t.ink2, fontSize: 30, fontWeight: '700', fontVariant: ['tabular-nums'] }}>
          {fmtCredit(g.data)}
        </Text>
        <View style={{ gap: 8 }}>
          <Text style={{ color: t.ink, fontSize: 14 }}>
            <Text style={{ color: t.ink2 }}>取得　</Text>
            {fmtReset(g.data?.fetched_at)}
          </Text>
        </View>
      </View>
    </SheetSurface>
  );
}

function QuotaSheet() {
  const t = useTheme();
  const headerH = useSheetHeaderHeight();
  const { id } = limSheet.useStore();
  const q = useLimits();
  const { close } = useDiscardGuard(false);
  const m = LIMITS_META.find((x) => x.id === id) ?? LIMITS_META[0];
  const d = q.data?.[m.id];
  const v = d?.remain ?? null;
  return (
    <SheetSurface>
      <SheetHeader title={m.name + (m.sub ? `（${m.sub}）` : '')} onClose={close} />
      <View style={[styles.body, { paddingTop: headerH + 20 }]}>
        <View>
          <LimitRing value={v} size={92} stroke={8} font={24} />
        </View>
        <View style={{ gap: 8 }}>
          <Text style={{ color: t.ink, fontSize: 14 }}>
            <Text style={{ color: t.ink2 }}>残り　</Text>
            {v === null ? '—' : `${v}%`}
          </Text>
          <Text style={{ color: t.ink, fontSize: 14 }}>
            <Text style={{ color: t.ink2 }}>リセット　</Text>
            {fmtReset(d?.reset)}
          </Text>
        </View>
      </View>
    </SheetSurface>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { flexDirection: 'row', alignItems: 'center', gap: 22, padding: 22 },
});
