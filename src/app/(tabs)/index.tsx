import * as Haptics from 'expo-haptics';
import { router, useFocusEffect } from 'expo-router';
import { FolderOpen, Play, Plus } from 'lucide-react-native';
import { useCallback, useMemo, useRef, useState } from 'react';
import { AppState, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ElevatedApprovalBar, ElevatedSecretButton } from '@/components/ElevatedApprovalBar';
import { LimitRing } from '@/components/LimitRing';
import { Loader } from '@/components/Loader';
import { GlassButton } from '@/components/Glass';
import { Press } from '@/components/Press';
import { NewSessionFields, useNewSession } from '@/components/NewSessionForm';
import { ScreenShell } from '@/components/ScreenShell';
import { Skeleton, SkeletonGate, SkeletonText } from '@/components/Skeleton';
import { toast } from '@/components/Toast';
import { UsagePanel } from '@/components/UsagePanel';
import { ApiError, apiGet } from '@/lib/api';
import { PaneCtx, useLayoutClass, useRecentlyResized, useWindowSize } from '@/lib/layout';
import {
  COLAB_SHEET,
  CREDITS_META,
  CREDIT_SHEET,
  creditUi,
  LIMITS_META,
  type Session,
  ago,
  isFresh,
  keyOf,
  limSheet,
  refreshCredits,
  reloadLimits,
  beginSession,
  reloadSessions,
  sessUi,
  toggleSession,
  fmtCredit,
  fmtCu,
  fmtCuRate,
  useColab,
  useCredits,
  useLimits,
  useSessions,
} from '@/lib/sessions';
import { BAR_H, HEADER_H, useTheme } from '@/theme';

const SLIDE = LinearTransition.duration(240);

type Item = { t: 'sec'; key: string; label: string } | { t: 'row'; key: string; s: Session };

function Row({
  s,
  busy,
  quiet,
  onFolder,
}: {
  s: Session;
  busy: boolean;
  quiet: boolean;
  onFolder: (id: string) => void;
}) {
  const t = useTheme();
  const model = s.model && !s.model.startsWith('<') ? s.model : '';
  const fresh = isFresh(s.last_active);
  return (
    <Animated.View layout={quiet ? undefined : SLIDE} style={[styles.srow, { borderBottomColor: t.glassBrd }]}>
      <View
        style={[styles.dot, fresh ? { backgroundColor: t.fresh } : { backgroundColor: t.ink2, opacity: 0.35 }]}
      />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.ttl, { color: t.ink }]} numberOfLines={1}>
          {s.title || '（無題）'}
        </Text>
        {model ? (
          <Text style={[styles.sub, { color: t.ink2 }]} numberOfLines={1}>
            {model}
          </Text>
        ) : null}
      </View>
      <Text style={[styles.time, { color: fresh ? t.fresh : t.ink2 }]}>{ago(s.last_active)}</Text>
      {s.kind === 'claude' && !s.isNew ? (
        <Press mode="dim" style={styles.act} onPress={() => onFolder(s.id)} accessibilityRole="button" accessibilityLabel="作業フォルダを開く">
          <FolderOpen size={18} color={t.ink2} />
        </Press>
      ) : null}
      <Press
        mode="dim"
        disabled={busy || !!s.isNew}
        onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          void toggleSession(s);
        }}
        style={styles.act}
        accessibilityLabel={s.running ? '停止' : '再開'}
      >
        {busy || s.isNew ? (
          <Loader />
        ) : s.running ? (
          <View style={[styles.stop, { backgroundColor: t.red }]} />
        ) : (
          <Play size={17} color={t.green} fill={t.green} style={{ marginLeft: 2 }} />
        )}
      </Press>
    </Animated.View>
  );
}

// 行と同じ寸法の読み込み表示
function RowSkeleton() {
  const t = useTheme();
  return (
    <View style={[styles.srow, { borderBottomColor: t.glassBrd }]}>
      <Skeleton width={8} height={8} radius={4} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <SkeletonText style={styles.ttl} chars={16} />
        <View style={{ marginTop: 2 }}>
          <SkeletonText style={styles.sub} chars={9} />
        </View>
      </View>
      <SkeletonText style={styles.time} chars={4} />
      <View style={styles.act}>
        <Skeleton width={17} height={17} radius={8.5} />
      </View>
    </View>
  );
}

export function SessionListSkeleton() {
  return (
    <SkeletonGate>
      <View style={styles.secSkel}>
        <SkeletonText style={styles.secText} chars={3} />
      </View>
      {Array.from({ length: 6 }, (_, i) => (
        <RowSkeleton key={i} />
      ))}
    </SkeletonGate>
  );
}

// wide の右列：使用量の詳細・管理者承認・新規起動
function SessionSide() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const form = useNewSession();
  const { starting } = sessUi.useStore();
  const start = () => {
    if (starting) return;
    const req = form.request();
    const file = form.file;
    form.reset();
    void beginSession(req, file);
  };
  return (
    <ScreenShell title="">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: insets.top + HEADER_H, paddingBottom: BAR_H + insets.bottom + 48 }}
      >
        <ElevatedApprovalBar />
        <UsagePanel />
        <NewSessionFields s={form} />
      </ScrollView>
      {/* 開始ボタンは右列の右下に浮かせて固定（ピルバーと縦中心を揃える） */}
      <GlassButton
        radius={START_D / 2}
        fill={t.fresh}
        border={false}
        tint={t.fresh}
        disabled={!!starting}
        onPress={start}
        style={[
          styles.start,
          styles.startFloat,
          { bottom: Math.max(insets.bottom - 6, 12) + (BAR_H - START_D) / 2, opacity: starting ? 0.5 : 1 },
        ]}
        accessibilityLabel="セッションを開始"
      >
        <Play size={20} color="#000" fill="#000" style={{ marginLeft: 2 }} />
      </GlassButton>
    </ScreenShell>
  );
}

export default function SessionsScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const wide = useLayoutClass() !== 'compact';
  const { width } = useWindowSize();
  const sideW = width >= 1000 ? 360 : 280;
  const quiet = useRecentlyResized();
  const q = useSessions();
  const lq = useLimits();
  const cq = useCredits();
  const colab = useColab();
  const { loading: creditLoading } = creditUi.useStore();
  const { pending, starting } = sessUi.useStore();
  const [refreshing, setRefreshing] = useState(false);
  const folderRequest = useRef(0);
  useFocusEffect(useCallback(() => () => { folderRequest.current += 1; }, []));
  const openFolder = async (id: string) => {
    const request = ++folderRequest.current;
    try {
      const location = await apiGet<{ root: string; path: string }>('/api/files/session?id=' + encodeURIComponent(id));
      if (folderRequest.current === request) {
        router.push({ pathname: '/(tabs)/drive', params: { pcRoot: location.root, pcPath: location.path } });
      }
    } catch (error) {
      if (folderRequest.current !== request) return;
      toast(error instanceof ApiError && error.status === 404
        ? '開ける作業フォルダが見つかりません'
        : 'PCの作業フォルダに接続できませんでした');
    }
  };

  // 前面にいる間だけ：一覧は30秒ごと、上限は5分ごと
  useFocusEffect(
    useCallback(() => {
      const a = setInterval(() => {
        if (AppState.currentState === 'active') void reloadSessions();
      }, 30_000);
      const b = setInterval(() => {
        if (AppState.currentState === 'active') void reloadLimits();
      }, 300_000);
      const s = AppState.addEventListener('change', (st) => {
        if (st === 'active') void reloadSessions();
      });
      return () => {
        clearInterval(a);
        clearInterval(b);
        s.remove();
      };
    }, []),
  );

  const items = useMemo<Item[]>(() => {
    const list = q.data ?? [];
    const run: Session[] = [];
    const stop: Session[] = [];
    for (const s of list) ((pending[keyOf(s)] ?? s.running) ? run : stop).push(s);
    const out: Item[] = [];
    if (starting || run.length) {
      out.push({ t: 'sec', key: 'sec-run', label: '実行中' });
      if (starting) out.push({ t: 'row', key: keyOf(starting), s: starting });
      run.forEach((s) => out.push({ t: 'row', key: keyOf(s), s }));
    }
    if (stop.length) {
      out.push({ t: 'sec', key: 'sec-stop', label: '停止中' });
      stop.forEach((s) => out.push({ t: 'row', key: keyOf(s), s }));
    }
    return out;
  }, [q.data, pending, starting]);

  const onRefresh = async () => {
    setRefreshing(true);
    void refreshCredits();
    void colab.refetch();
    await Promise.allSettled([q.refetch(), lq.refetch()]);
    setRefreshing(false);
  };

  const top = insets.top + HEADER_H;
  const rightActions = (
    <View style={styles.rightRow}>
      <ElevatedSecretButton />
      <GlassButton
        radius={18}
        fill={t.field}
        disabled={!!starting}
        onPress={() => router.push('/session-new')}
        style={[styles.plus, { opacity: starting ? 0.5 : 1 }]}
        accessibilityLabel="新規セッション"
      >
        <Plus size={21} color={t.ink} />
      </GlassButton>
    </View>
  );

  const limits = (
    <View style={styles.lims}>
      {LIMITS_META.map((m) => (
        <Press
          key={m.id}
          mode="dim"
          style={styles.lim}
          onPress={() => {
            limSheet.set({ id: m.id });
            router.push('/limit');
          }}
        >
          <Text style={[styles.limNm, { color: t.ink }]} numberOfLines={1}>
            {m.name}
          </Text>
          {lq.isPending ? (
            <SkeletonGate>
              <Skeleton width={22} height={22} radius={11} />
            </SkeletonGate>
          ) : (
            <LimitRing value={lq.data?.[m.id]?.remain ?? null} size={22} stroke={3} font={9} />
          )}
          <Text style={[styles.limSub, { color: t.ink2 }]} numberOfLines={1}>
            {m.sub || ' '}
          </Text>
        </Press>
      ))}
      {CREDITS_META.map((m) => {
        const c = cq.data?.[m.id];
        return (
          <Press
            key={m.id}
            mode="dim"
            style={styles.lim}
            onPress={() => {
              limSheet.set({ id: CREDIT_SHEET + m.id });
              router.push('/limit');
            }}
          >
            <Text style={[styles.limNm, { color: t.ink }]} numberOfLines={1}>
              {m.name}
            </Text>
            {cq.isPending ? (
              <SkeletonGate>
                <View style={styles.creditSkel}>
                  <Skeleton width={40} height={14} />
                </View>
              </SkeletonGate>
            ) : (
              <Text style={[styles.credit, { color: c && !creditLoading ? t.ink : t.ink2 }]} numberOfLines={1}>
                {fmtCredit(c)}
              </Text>
            )}
            <Text style={[styles.limSub, { color: t.ink2 }]} numberOfLines={1}>
              {' '}
            </Text>
          </Press>
        );
      })}
      <Press
        mode="dim"
        style={styles.lim}
        onPress={() => {
          limSheet.set({ id: COLAB_SHEET });
          router.push('/limit');
        }}
      >
        <Text style={[styles.limNm, { color: t.ink }]} numberOfLines={1}>
          Colab
        </Text>
        {colab.isPending ? (
          <SkeletonGate>
            <View style={styles.creditSkel}>
              <Skeleton width={40} height={14} />
            </View>
          </SkeletonGate>
        ) : (
          <Text style={[styles.credit, { color: colab.data ? t.ink : t.ink2 }]} numberOfLines={1}>
            {fmtCu(colab.data)}
          </Text>
        )}
        <Text style={[styles.limSub, { color: t.fresh }]} numberOfLines={1}>
          {fmtCuRate(colab.data) || ' '}
        </Text>
      </Press>
    </View>
  );

  const list = (
      <Animated.ScrollView
        contentContainerStyle={{ paddingTop: top, paddingBottom: BAR_H + insets.bottom + 48 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            progressViewOffset={top}
            tintColor={t.ink2}
          />
        }
      >
        {wide ? null : <ElevatedApprovalBar />}
        {items.map((it) =>
          it.t === 'sec' ? (
            <Animated.Text key={it.key} layout={quiet ? undefined : SLIDE} style={[styles.sec, { color: t.ink2 }]}>
              {it.label}
            </Animated.Text>
          ) : (
            <Row key={it.key} s={it.s} busy={keyOf(it.s) in pending} quiet={quiet} onFolder={openFolder} />
          ),
        )}
        {!items.length ? (
          q.isError ? (
            <Text style={[styles.empty, { color: t.ink2 }]}>読み込めませんでした（{(q.error as Error).message}）</Text>
          ) : q.isPending ? (
            <SessionListSkeleton />
          ) : (
            <Text style={[styles.empty, { color: t.ink2 }]}>セッションがありません</Text>
          )
        ) : null}
      </Animated.ScrollView>
  );

  if (wide) {
    return (
      <View style={styles.split}>
        <View style={styles.main}>
          <ScreenShell title="セッション" right={<ElevatedSecretButton />}>
            {list}
          </ScreenShell>
        </View>
        <PaneCtx.Provider value={{ left: Math.max(0, width - sideW), embedded: false }}>
          <View style={[styles.side, { width: sideW, borderLeftColor: t.line }]}>
            <SessionSide />
          </View>
        </PaneCtx.Provider>
      </View>
    );
  }
  return (
    <ScreenShell title={limits} right={rightActions} column>
      {list}
    </ScreenShell>
  );
}

const START_D = 52;

const styles = StyleSheet.create({
  split: { flex: 1, flexDirection: 'row' },
  main: { flex: 1, minWidth: 0 },
  side: { borderLeftWidth: StyleSheet.hairlineWidth },
  start: { width: START_D, height: START_D, borderRadius: START_D / 2 },
  startFloat: {
    position: 'absolute',
    right: 16,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  rightRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  plus: { width: 36, height: 36, borderRadius: 18 },
  lims: { flex: 1, flexDirection: 'row', gap: 18, marginRight: 8, alignSelf: 'stretch' },
  lim: { alignItems: 'center', justifyContent: 'center', gap: 1, minWidth: 44 },
  credit: { height: 22, lineHeight: 22, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  creditSkel: { height: 22, justifyContent: 'center' },
  secSkel: { paddingHorizontal: 16, paddingTop: 18, paddingBottom: 4 },
  secText: { fontSize: 12, letterSpacing: 0.6 },
  limNm: { fontSize: 9.5, fontWeight: '600', lineHeight: 11 },
  limSub: { fontSize: 8.5, lineHeight: 10 },
  srow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 16,
    paddingRight: 6,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  ttl: { fontSize: 15 },
  sub: { fontSize: 11.5, marginTop: 2 },
  time: { fontSize: 11.5 },
  act: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  stop: { width: 13, height: 13, borderRadius: 3 },
  sec: { paddingHorizontal: 16, paddingTop: 18, paddingBottom: 4, fontSize: 12, letterSpacing: 0.6 },
  empty: { padding: 26, fontSize: 13.5 },
});
