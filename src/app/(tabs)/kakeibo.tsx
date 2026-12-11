import { FlashList, type FlashListRef } from '@shopify/flash-list';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Camera, ChevronLeft, ChevronRight, Clock, Pencil } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, RefreshControl, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CatBand, Calendar, DayBars, aggregate } from '@/components/KakeiboCharts';
import { Loader } from '@/components/Loader';
import { Press } from '@/components/Press';
import { ScreenShell } from '@/components/ScreenShell';
import { Skeleton, SkeletonGate, SkeletonText } from '@/components/Skeleton';
import { SwipeRow } from '@/components/SwipeRow';
import { toast } from '@/components/Toast';
import { apiGet, apiPost } from '@/lib/api';
import { PaneCtx, useLayoutClass } from '@/lib/layout';
import {
  type Entry,
  type PendingJob,
  dayLabel,
  fmt,
  kkSheet,
  kkView,
  monthNow,
  reloadEntries,
  reloadPending,
  removeEntryFromCache,
  shiftMonth,
  signed,
  useCats,
  useEntries,
  usePending,
} from '@/lib/kakeibo';
import { capture } from '@/lib/capture';
import {
  type JobStep,
  discardReceipt,
  flushOutbox,
  openCategorySheet,
  retryAll,
  retryReceipt,
  sendManual,
  useLocal,
} from '@/lib/local';
import { BAR_H, HEADER_H, MONO, useTheme } from '@/theme';

// ホストでの処理段階を、文言と全体のうちの位置（0〜1）にする
function stepView(s: JobStep | undefined): [string, number] {
  if (s?.step === 'read') return ['読み取り中', 0.2];
  if (s?.step === 'classify') {
    const total = s.total || 1;
    const done = s.done ?? 0;
    return [`分類中 ${Math.min(done + 1, total)}/${total}`, 0.6 + (0.3 * done) / total];
  }
  if (s?.step === 'record') return ['記録中', 0.95];
  return ['受付済み', 0.1];
}

type Item =
  | { t: 'sec'; key: string; label: string }
  | { t: 'row'; key: string; e: Entry }
  | { t: 'empty'; key: string; text: string };

// 月合計・グラフ・明細の読み込み表示（完成形と同じ寸法）
const SKEL_BARS = [14, 30, 8, 22, 40, 12, 26, 6, 34, 18, 10, 28, 20, 36, 9, 24, 16, 32, 7, 21, 38, 13, 27, 11, 33, 19, 8, 29, 15, 23];
const SKEL_CATS = [0.34, 0.26, 0.2, 0.12];

function SummarySkeleton() {
  return (
    <SkeletonGate>
      <View style={styles.sumbar}>
        <SkeletonText style={styles.tot} chars={7} />
        <View style={{ alignItems: 'flex-end', gap: 2 }}>
          <SkeletonText style={styles.bd} chars={9} />
          <SkeletonText style={styles.bd} chars={9} />
        </View>
      </View>
    </SkeletonGate>
  );
}

export function ChartsSkeleton({ ym }: { ym: string }) {
  const t = useTheme();
  const [vy, vm] = ym.split('-').map(Number);
  const days = new Date(vy, vm, 0).getDate();
  const first = new Date(vy, vm - 1, 1).getDay();
  const weeks = Math.ceil((first + days) / 7);
  return (
    <SkeletonGate>
      <View style={styles.barsSkel}>
        {Array.from({ length: days }, (_, i) => (
          <View key={i} style={styles.barColSkel}>
            <Skeleton width="70%" height={SKEL_BARS[i % SKEL_BARS.length]} radius={3} style={{ maxWidth: 16 }} />
            <View style={{ height: 3 + 10 }} />
          </View>
        ))}
      </View>
      <View style={{ height: 10 }} />
      <Skeleton height={16} radius={8} style={{ marginHorizontal: 16, marginTop: 4, marginBottom: 8 }} />
      {SKEL_CATS.map((w, i) => (
        <View key={i} style={styles.catSkel}>
          <Skeleton width={10} height={10} radius={3} />
          <SkeletonText style={styles.catText} chars={Math.round(4 + w * 10)} />
        </View>
      ))}
      <View style={styles.calSkel}>
        <View style={{ flexDirection: 'row', gap: 3 }}>
          {['日', '月', '火', '水', '木', '金', '土'].map((w) => (
            <Text key={w} style={[styles.calHSkel, { color: t.ink2 }]}>
              {w}
            </Text>
          ))}
        </View>
        {Array.from({ length: weeks }, (_, r) => (
          <View key={r} style={{ flexDirection: 'row', gap: 3 }}>
            {Array.from({ length: 7 }, (_, c) => (
              <View key={c} style={styles.calCellSkel}>
                {(r === 0 && c < first) || r * 7 + c - first >= days ? null : <Skeleton height={62} radius={10} />}
              </View>
            ))}
          </View>
        ))}
      </View>
    </SkeletonGate>
  );
}

function EntryRowSkeleton() {
  const t = useTheme();
  return (
    <View style={[styles.srow, { borderBottomColor: t.glassBrd }]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <SkeletonText style={styles.ttl} chars={13} />
        <View style={{ marginTop: 2 }}>
          <SkeletonText style={styles.sub} chars={10} />
        </View>
      </View>
      <SkeletonText style={styles.amt} chars={5} />
    </View>
  );
}

export function EntriesSkeleton() {
  return (
    <SkeletonGate>
      <View style={styles.secSkel}>
        <SkeletonText style={styles.secText} chars={3} />
      </View>
      {Array.from({ length: 7 }, (_, i) => (
        <EntryRowSkeleton key={i} />
      ))}
    </SkeletonGate>
  );
}

async function deleteEntry(id: string) {
  removeEntryFromCache(id);
  try {
    const d = await apiPost<{ ok?: boolean; message?: string }>(
      `/api/kakeibo/entries/${encodeURIComponent(id)}/delete`,
      {},
    );
    toast(d.ok ? '削除しました' : d.message || '削除できませんでした');
  } catch {
    toast('削除できませんでした');
  }
  void reloadEntries();
}

export default function KakeiboScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const wide = useLayoutClass() !== 'compact';
  const { width } = useWindowDimensions();
  const leftW = Math.round(Math.min(440, Math.max(300, width * 0.42)));
  const { month, day } = kkView.useStore();
  const entriesQ = useEntries(month);
  const catsQ = useCats();
  const pendingQ = usePending();
  const local = useLocal();
  const listRef = useRef<FlashListRef<Item>>(null);
  const headH = useRef(0);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const s = AppState.addEventListener('change', (st) => {
      if (st === 'active') {
        void reloadEntries();
        void reloadPending();
      }
    });
    return () => s.remove();
  }, []);

  const data = entriesQ.data;
  const { byDay, byCat } = useMemo(() => aggregate(data?.entries ?? []), [data]);

  const items = useMemo<Item[]>(() => {
    if (!data) return [];
    const rows = day ? data.entries.filter((r) => r.date === day) : data.entries;
    if (!rows.length) return [{ t: 'empty', key: 'empty', text: '記録はありません' }];
    const out: Item[] = [];
    let cur = '';
    for (const e of rows) {
      if (e.date !== cur) {
        cur = e.date;
        out.push({ t: 'sec', key: 's' + cur, label: dayLabel(cur) });
      }
      out.push({ t: 'row', key: e.id, e });
    }
    return out;
  }, [data, day]);

  const [vy, vm] = month.split('-').map(Number);
  const isNow = month === monthNow();

  const go = (m: string) => kkView.set({ month: m, day: '' });
  const pickDay = (key: string) => {
    const next = day === key ? '' : key;
    kkView.set({ day: next });
    if (next && !wide) {
      setTimeout(
        () =>
          listRef.current?.scrollToOffset({
            offset: Math.max(0, headH.current - 8),
            animated: true,
          }),
        60,
      );
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.allSettled([entriesQ.refetch(), catsQ.refetch(), pendingQ.refetch(), retryAll(true)]);
    setRefreshing(false);
  };

  const openEdit = (e: Entry) => {
    kkSheet.set({ ctx: { mode: 'edit', entry: e } });
    router.push('/manual');
  };
  const openNew = () => {
    kkSheet.set({ ctx: { mode: 'new' } });
    router.push('/manual');
  };
  const openReview = async (id: string) => {
    try {
      const d = await apiGet<{ pending?: PendingJob[] }>('/api/kakeibo/pending');
      const job = (d.pending ?? []).find((j) => j.id === id);
      if (job) {
        kkSheet.set({ ctx: { mode: 'review', job } });
        router.push('/review');
      }
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const round = [styles.nbtn, { borderColor: t.glassBrd, backgroundColor: t.field }];
  const nav = (
    <View style={styles.nav}>
      {!isNow ? (
        <Press
          mode="dim"
          style={[styles.thisM, { borderColor: t.glassBrd, backgroundColor: t.field }]}
          onPress={() => go(monthNow())}
        >
          <Text style={{ color: t.ink, fontSize: 12.5 }}>今月</Text>
        </Press>
      ) : null}
      <Press mode="dim" style={round} onPress={() => go(shiftMonth(month, -1))} accessibilityLabel="前の月">
        <ChevronLeft size={19} color={t.ink} />
      </Press>
      <Text style={[styles.mtitle, { color: t.ink }]} numberOfLines={1}>
        {vy}年{vm}月
      </Text>
      <Press mode="dim" style={round} onPress={() => go(shiftMonth(month, 1))} accessibilityLabel="次の月">
        <ChevronRight size={19} color={t.ink} />
      </Press>
    </View>
  );

  const abtn = [styles.abtn, { borderColor: t.glassBrd, backgroundColor: t.glass2 }];
  const pendingJobs = pendingQ.data ?? [];
  const rowBorder = { borderBottomColor: t.glassBrd };

  // 月合計・操作ボタン・送信待ち／確認待ち・グラフ・日の絞り込み。wide では左右の列に振り分ける
  const summaryNode = (
    <>
      {!data && entriesQ.isPending ? (
        <SummarySkeleton />
      ) : (
        <View style={styles.sumbar}>
          <Text style={[styles.tot, { color: t.ink }]}>{data ? signed(data.total) : '—'}</Text>
          {data ? (
            <View>
              <Text style={[styles.bd, { color: t.ink2 }]}>支出 −{fmt(data.expense)}</Text>
              <Text style={[styles.bd, { color: t.ink2 }]}>収入 +{fmt(data.income)}</Text>
            </View>
          ) : null}
        </View>
      )}
    </>
  );
  const actionsNode = (
    <>
      <View style={styles.actrow}>
        <Press
          style={abtn}
          onPress={() => void capture(false)}
          onLongPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            void capture(true);
          }}
          delayLongPress={350}
        >
          <Camera size={19} color={t.ink} />
          <Text style={{ color: t.ink, fontSize: 14 }}>撮影</Text>
        </Press>
        <Press style={abtn} onPress={openNew}>
          <Pencil size={18} color={t.ink} />
          <Text style={{ color: t.ink, fontSize: 14 }}>手入力</Text>
        </Press>
      </View>
    </>
  );
  const jobsNode = (
    <>
      {local.receipts.map((r) => {
        const p = local.sending[r.key];
        const sending = p !== undefined;
        return (
          <Press
            key={r.key}
            style={[styles.srow, rowBorder]}
            onPress={() => {
              if (!sending) void flushOutbox(true);
            }}
          >
            {sending ? <Loader /> : <Clock size={19} color={t.fresh} />}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.ttl, { color: t.ink }]}>レシート</Text>
              <Text style={[styles.sub, { color: t.ink2 }]}>
                {sending ? `送信中 ${Math.round(p * 100)}%` : '送信待ち'}
              </Text>
            </View>
            {sending ? <View style={[styles.prog, { backgroundColor: t.fresh, width: `${p * 100}%` }]} /> : null}
          </Press>
        );
      })}
      {local.jobs.map((j) => {
        const [label, at] = stepView(local.steps[j]);
        return (
          <View key={j} style={[styles.srow, rowBorder]}>
            <Loader />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.ttl, { color: t.ink }]}>レシート</Text>
              <Text style={[styles.sub, { color: t.ink2 }]}>{label}</Text>
            </View>
            <View style={[styles.prog, { backgroundColor: t.fresh, width: `${at * 100}%` }]} />
          </View>
        );
      })}
      {local.manual.map(({ payload, needsCategory }) => {
        const busy = local.busy.includes(payload.mid);
        const status = busy ? '登録中' : needsCategory ? '要確認' : '送信待ち';
        const body = (
          <>
            {busy ? <Loader /> : <Clock size={19} color={t.fresh} />}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.ttl, { color: t.ink }]} numberOfLines={1}>
                {payload.name || '手入力'}
              </Text>
              <Text style={[styles.sub, { color: t.ink2 }]}>{status}</Text>
            </View>
            <Text style={[styles.amt, { color: t.ink }]}>
              {signed(payload.income ? payload.amount : -payload.amount)}
            </Text>
          </>
        );
        return busy ? (
          <View key={payload.mid} style={[styles.srow, rowBorder]}>
            {body}
          </View>
        ) : (
          <Press
            key={payload.mid}
            style={[styles.srow, rowBorder]}
            onPress={() =>
              needsCategory ? openCategorySheet(payload) : void sendManual({ payload, needsCategory }, true)
            }
          >
            {body}
          </Press>
        );
      })}

      {pendingJobs.map((j) =>
        j.status === 'error' ? (
          <SwipeRow
            key={j.id}
            onPress={() => void retryReceipt(j.id).catch((e) => toast((e as Error).message))}
            onDelete={() => void discardReceipt(j.id).catch((e) => toast((e as Error).message))}
          >
            <View style={[styles.srow, rowBorder]}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.ttl, { color: t.ink }]}>レシート</Text>
                <Text style={[styles.sub, { color: t.ink2, fontFamily: undefined }]} numberOfLines={1}>
                  {j.error || '処理できませんでした'}
                </Text>
              </View>
              <Text style={[styles.badge, { color: t.fresh, borderColor: t.fresh }]}>再試行</Text>
            </View>
          </SwipeRow>
        ) : (
          <SwipeRow
            key={j.id}
            onPress={() => void openReview(j.id)}
            onDelete={() => void discardReceipt(j.id).catch((e) => toast((e as Error).message))}
          >
            <View style={[styles.srow, rowBorder]}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.ttl, { color: t.ink }]} numberOfLines={1}>
                  {j.store || 'レシート'}
                </Text>
                <Text style={[styles.sub, { color: t.ink2 }]}>{j.date || ''}</Text>
              </View>
              {j.total != null ? <Text style={[styles.amt, { color: t.ink }]}>−{fmt(j.total)}</Text> : null}
              <Text style={[styles.badge, { color: t.fresh, borderColor: t.fresh }]}>要確認</Text>
            </View>
          </SwipeRow>
        ),
      )}
    </>
  );
  const chartsNode = (
    <>
      {data ? (
        <>
          <DayBars ym={month} byDay={byDay} selectedDay={day} onPick={pickDay} />
          <View style={{ height: 10 }} />
          <CatBand byCat={byCat} />
          <Calendar ym={month} byDay={byDay} selectedDay={day} onPick={pickDay} />
        </>
      ) : entriesQ.isPending ? (
        <ChartsSkeleton ym={month} />
      ) : null}
    </>
  );
  const dayNode = (
    <>
      {day ? (
        <View style={styles.dayFilter}>
          <Text style={{ color: t.ink, fontSize: 13 }}>
            {Number(day.slice(5, 7))}/{Number(day.slice(8, 10))} の明細
          </Text>
          <Press
            mode="dim"
            style={[styles.clear, { borderColor: t.glassBrd, backgroundColor: t.field }]}
            onPress={() => kkView.set({ day: '' })}
          >
            <Text style={{ color: t.ink, fontSize: 12 }}>全日を表示</Text>
          </Press>
        </View>
      ) : null}
    </>
  );

  const header = (
    <View
      onLayout={(e) => {
        headH.current = e.nativeEvent.layout.height;
      }}
    >
      {summaryNode}
      {actionsNode}
      {jobsNode}
      {chartsNode}
      {dayNode}
    </View>
  );

  // wide：右の列は明細リスト（操作ボタン・送信待ち・日の絞り込みを頭に置く）
  const listHeader = wide ? (
    <View>
      {actionsNode}
      {jobsNode}
      {dayNode}
    </View>
  ) : (
    header
  );

  const list = (
  <FlashList
    ref={listRef}
    data={items}
    keyExtractor={(i) => i.key}
    getItemType={(i) => i.t}
    ListHeaderComponent={listHeader}
    ListEmptyComponent={
      entriesQ.isError ? (
        <Text style={[styles.empty, { color: t.ink2 }]}>
          読み込めませんでした（{(entriesQ.error as Error).message}）
        </Text>
      ) : (
        <EntriesSkeleton />
      )
    }
    contentContainerStyle={{
      paddingTop: insets.top + HEADER_H,
      paddingBottom: BAR_H + insets.bottom + 48,
    }}
    refreshControl={
      <RefreshControl
        refreshing={refreshing}
        onRefresh={onRefresh}
        progressViewOffset={insets.top + HEADER_H}
        tintColor={t.ink2}
      />
    }
    renderItem={({ item }) => {
      if (item.t === 'sec') {
        return <Text style={[styles.sec, { color: t.ink2 }]}>{item.label}</Text>;
      }
      if (item.t === 'empty') {
        return <Text style={[styles.empty, { color: t.ink2 }]}>{item.text}</Text>;
      }
      const r = item.e;
      const name = r.name || r.category || '（内容なし）';
      const sub = [r.category && r.name ? r.category : '', r.source].filter(Boolean).join(' · ');
      return (
        <SwipeRow onPress={() => openEdit(r)} onDelete={() => void deleteEntry(r.id)}>
          <View style={[styles.srow, rowBorder]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.ttl, { color: t.ink }]} numberOfLines={1}>
                {name}
              </Text>
              {sub ? (
                <Text style={[styles.sub, { color: t.ink2, fontFamily: undefined }]} numberOfLines={1}>
                  {sub}
                </Text>
              ) : null}
            </View>
            <Text style={[styles.amt, { color: t.ink }]}>{signed(r.amount)}</Text>
          </View>
        </SwipeRow>
      );
    }}
  />
  );

  if (wide) {
    return (
      <View style={styles.split}>
        <View style={[styles.left, { width: leftW }]}>
          <ScreenShell title="家計簿">
            <ScrollView
              contentContainerStyle={{
                paddingTop: insets.top + HEADER_H,
                paddingBottom: BAR_H + insets.bottom + 48,
              }}
            >
              {summaryNode}
              {chartsNode}
            </ScrollView>
          </ScreenShell>
        </View>
        <PaneCtx.Provider value={{ left: leftW, embedded: false }}>
          <View style={[styles.right, { borderLeftColor: t.line }]}>
            <ScreenShell title={nav}>{list}</ScreenShell>
          </View>
        </PaneCtx.Provider>
      </View>
    );
  }
  return (
    <ScreenShell title="家計簿" right={nav} column>
      {list}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  split: { flex: 1, flexDirection: 'row' },
  left: { minWidth: 0 },
  right: { flex: 1, minWidth: 0, borderLeftWidth: StyleSheet.hairlineWidth },
  nav: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  nbtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mtitle: {
    fontSize: 15,
    fontWeight: '700',
    minWidth: 98,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  thisM: {
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sumbar: {
    paddingHorizontal: 16,
    paddingTop: 12,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  tot: { fontFamily: MONO, fontSize: 19 },
  bd: { fontFamily: MONO, fontSize: 11.5, textAlign: 'right' },
  actrow: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 2,
  },
  abtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    padding: 12,
    borderRadius: 13,
    borderCurve: 'continuous',
    borderWidth: 1,
    overflow: 'hidden',
  },
  srow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  prog: { position: 'absolute', left: 0, bottom: 0, height: 2 },
  ttl: { fontSize: 15 },
  sub: { fontSize: 11.5, marginTop: 2, fontFamily: MONO },
  amt: { fontFamily: MONO, fontSize: 14.5 },
  badge: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
    fontSize: 11,
  },
  barsSkel: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, paddingHorizontal: 16, paddingTop: 14, height: 90 },
  barColSkel: { flex: 1, minWidth: 0, height: '100%', alignItems: 'center', justifyContent: 'flex-end' },
  catSkel: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 16, paddingVertical: 5 },
  catText: { fontSize: 12.5 },
  calSkel: { paddingHorizontal: 12, paddingTop: 8, gap: 3 },
  calHSkel: { flex: 1, textAlign: 'center', fontSize: 10.5, paddingVertical: 2 },
  calCellSkel: { flex: 1, flexBasis: 0, minWidth: 0, height: 62 },
  secSkel: { paddingHorizontal: 16, paddingTop: 18, paddingBottom: 4 },
  secText: { fontSize: 12, letterSpacing: 0.6 },
  sec: {
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 4,
    fontSize: 12,
    letterSpacing: 0.6,
  },
  empty: { padding: 26, fontSize: 13.5 },
  dayFilter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  clear: {
    borderWidth: 1,
    borderRadius: 14,
    borderCurve: 'circular',
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
});
