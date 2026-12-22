import { StyleSheet, Text, View } from 'react-native';
import { LimitRing } from '@/components/LimitRing';
import { SheetHeader, SheetSurface, useSheetHeaderHeight } from '@/components/SheetHeader';
import { useDiscardGuard } from '@/lib/discard';
import {
  COLAB_SHEET,
  CREDITS_META,
  CREDIT_SHEET,
  LIMITS_META,
  fmtCredit,
  fmtCu,
  fmtCuLeft,
  fmtReset,
  limSheet,
  useColab,
  useCredits,
  useLimits,
} from '@/lib/sessions';
import { useTheme } from '@/theme';

// AI 上限の詳細：大きな円・残り %・リセット日時（Gemini API はクレジット残高と取得日時）
export default function LimitSheet() {
  const { id } = limSheet.useStore();
  if (id === COLAB_SHEET) return <ColabSheet />;
  return id.startsWith(CREDIT_SHEET) ? <CreditSheet id={id.slice(CREDIT_SHEET.length)} /> : <QuotaSheet />;
}

function CreditSheet({ id }: { id: string }) {
  const t = useTheme();
  const headerH = useSheetHeaderHeight();
  const g = useCredits();
  const m = CREDITS_META.find((x) => x.id === id) ?? CREDITS_META[0];
  const c = g.data?.[m.id];
  const { close } = useDiscardGuard(false);
  return (
    <SheetSurface>
      <SheetHeader title={m.name} onClose={close} />
      <View style={[styles.body, { paddingTop: headerH + 20 }]}>
        <Text style={{ color: c ? t.ink : t.ink2, fontSize: 30, fontWeight: '700', fontVariant: ['tabular-nums'] }}>
          {fmtCredit(c)}
        </Text>
        <View style={{ gap: 8 }}>
          <Text style={{ color: t.ink, fontSize: 14 }}>
            <Text style={{ color: t.ink2 }}>期限　</Text>
            {c?.expires ? c.expires.replace(/^(\d+)-0?(\d+)-0?(\d+)$/, '$1/$2/$3') : '—'}
          </Text>
          <Text style={{ color: t.ink, fontSize: 14 }}>
            <Text style={{ color: t.ink2 }}>取得　</Text>
            {fmtReset(g.data?.fetched_at)}
          </Text>
        </View>
      </View>
    </SheetSurface>
  );
}

function ColabSheet() {
  const t = useTheme();
  const headerH = useSheetHeaderHeight();
  const { data: c } = useColab();
  const { close } = useDiscardGuard(false);
  const rows = [
    ...(c && c.rate > 0
      ? [
          ['消費', `${c.rate.toFixed(2)} CU/時`],
          ['あと', fmtCuLeft(c)],
        ]
      : []),
    ['取得', fmtReset(c?.fetched_at)],
  ];
  return (
    <SheetSurface>
      <SheetHeader title="Colab" onClose={close} />
      <View style={[styles.body, { paddingTop: headerH + 20 }]}>
        <Text style={{ color: c ? t.ink : t.ink2, fontSize: 30, fontWeight: '700', fontVariant: ['tabular-nums'] }}>
          {fmtCu(c)}
        </Text>
        <View style={{ gap: 8 }}>
          {rows.map(([k, v]) => (
            <Text key={k} style={{ color: t.ink, fontSize: 14 }}>
              <Text style={{ color: t.ink2 }}>{k}　</Text>
              {v}
            </Text>
          ))}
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
