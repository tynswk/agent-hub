import { router } from 'expo-router';
import { PanelLeft, SlidersHorizontal, SquarePen } from 'lucide-react-native';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { GlassButton } from '@/components/Glass';
import { GlassMenu, type MenuItem } from '@/components/GlassMenu';
import { Press } from '@/components/Press';
import {
  type DotKind,
  type HubStatus,
  dotKind,
  isStarting,
  isUp,
  newChat,
  startHub,
  stopHub,
  useContextMeter,
} from '@/lib/chat';
import { MONO, useTheme } from '@/theme';

// ready=緑、starting/loading=琥珀で明滅、busy=琥珀、stopped/unloaded=灰、error=赤
export function StatusDot({ kind }: { kind: DotKind }) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const o = useSharedValue(1);
  const blink = kind === 'starting' && !reduce;
  useEffect(() => {
    cancelAnimation(o);
    if (blink) {
      o.set(withRepeat(withSequence(withTiming(0.3, { duration: 500 }), withTiming(1, { duration: 500 })), -1, false));
    } else {
      o.set(1);
    }
    return () => cancelAnimation(o);
  }, [blink, o]);
  const anim = useAnimatedStyle(() => ({ opacity: o.get() }));
  const color =
    kind === 'ready' ? t.green : kind === 'error' ? t.red : kind === 'stopped' ? t.ink2 : t.fresh;
  return (
    <Animated.View
      style={[styles.dot, { backgroundColor: color }, kind === 'stopped' && { opacity: 0.5 }, kind !== 'stopped' && anim]}
    />
  );
}

const kilo = (n: number) => (n < 1000 ? String(n) : (n / 1000).toFixed(n < 99_950 ? 1 : 0) + 'k');

// 文脈の使用量。75% で琥珀、90% で赤
function ContextMeter({ status }: { status?: HubStatus }) {
  const t = useTheme();
  const { used, max } = useContextMeter(status);
  if (!max) return null;
  const rate = Math.min(1, (used ?? 0) / max);
  const color = rate >= 0.9 ? t.red : rate >= 0.75 ? t.fresh : t.ink;
  return (
    <View style={styles.meter} accessible accessibilityLabel={`文脈 ${used ?? '不明'} / ${max}`}>
      <View style={[styles.track, { backgroundColor: t.pillOn }]}>
        <View style={[styles.bar, { width: `${rate * 100}%`, backgroundColor: color }]} />
      </View>
      <Text style={[styles.ctx, { color }]} numberOfLines={1}>
        {used == null ? '–' : kilo(used)} / {kilo(max)}
      </Text>
    </View>
  );
}

export function ChatTitle({
  status,
  failed,
  compact,
  onHistory,
}: {
  status?: HubStatus;
  failed: boolean;
  compact: boolean;
  onHistory: () => void;
}) {
  const t = useTheme();
  const kind = dotKind(status, failed);
  const state = status?.state;
  const items: MenuItem[] = [];
  if (state && isUp(state)) items.push({ key: 'stop', label: '停止', danger: true, onSelect: () => void stopHub() });
  else if (state && isStarting(state)) items.push({ key: 'wait', label: '起動中', onSelect: () => undefined });
  else items.push({ key: 'start', label: '起動', onSelect: () => void startHub() });
  return (
    <View style={styles.title}>
      {compact ? (
        <GlassButton
          radius={20}
          fill={t.field}
          onPress={onHistory}
          style={styles.btn}
          accessibilityLabel="履歴"
        >
          <PanelLeft size={20} color={t.ink} strokeWidth={2} />
        </GlassButton>
      ) : null}
      <View style={styles.center}>
        <GlassMenu items={items} width={220}>
          {(open) => (
            <Press
              mode="dim"
              onPress={open}
              style={styles.chip}
              accessibilityRole="button"
              accessibilityLabel={'モデル、' + (status?.label || 'Strata')}
            >
              <View style={styles.nameRow}>
                <StatusDot kind={kind} />
                <Text style={[styles.name, { color: t.ink }]} numberOfLines={1}>
                  {status?.label || 'Strata'}
                </Text>
              </View>
              <ContextMeter status={status} />
            </Press>
          )}
        </GlassMenu>
      </View>
    </View>
  );
}

export function ChatActions() {
  const t = useTheme();
  return (
    <View style={styles.right}>
      <GlassButton
        radius={20}
        fill={t.field}
        onPress={() => router.push('/chat-settings')}
        style={styles.btn}
        accessibilityLabel="設定"
      >
        <SlidersHorizontal size={19} color={t.ink} strokeWidth={2} />
      </GlassButton>
      <GlassButton
        radius={20}
        fill={t.field}
        onPress={newChat}
        style={styles.btn}
        accessibilityLabel="新しい会話"
      >
        <SquarePen size={19} color={t.ink} strokeWidth={2} />
      </GlassButton>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 },
  center: { flex: 1, minWidth: 0, alignItems: 'center' },
  chip: { minHeight: 44, alignItems: 'center', justifyContent: 'center', gap: 2, maxWidth: '100%' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '100%' },
  name: { fontSize: 15, lineHeight: 20, fontWeight: '700', flexShrink: 1 },
  meter: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  track: { width: 72, height: 4, borderRadius: 2, overflow: 'hidden' },
  bar: { height: 4, borderRadius: 2 },
  ctx: { fontFamily: MONO, fontSize: 12.5, lineHeight: 16, fontVariant: ['tabular-nums'] },
  dot: { width: 8, height: 8, borderRadius: 4 },
  btn: { width: 40, height: 40, borderRadius: 20 },
  right: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
