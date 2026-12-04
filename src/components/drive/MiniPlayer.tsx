import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { Film, Music, Pause, Play } from 'lucide-react-native';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { SkipButton } from '@/components/drive/SkipButton';
import { Press } from '@/components/Press';
import { media, stopMedia, togglePlay } from '@/lib/drive/media';
import { openViewer } from '@/lib/drive/open';
import { getGlass } from '@/lib/glass';
import { BAR_H, useTheme } from '@/theme';

const SWIPE_CLOSE = 80;

export function MiniPlayer() {
  const t = useTheme();
  const m = media.useStore();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const f = m.file;

  const expand = () => {
    const cur = media.get().file;
    if (cur) openViewer(cur);
  };
  const close = () => {
    Haptics.selectionAsync();
    stopMedia();
  };
  const dx = useSharedValue(0);
  const dy = useSharedValue(0);
  const pan = usePanGesture({
    activeOffsetX: [-10, 10],
    activeOffsetY: [-10, 10],
    onUpdate: (e) => {
      'worklet';
      dx.value = e.translationX;
      dy.value = e.translationY;
    },
    onDeactivate: () => {
      'worklet';
      const x = dx.value;
      const y = dy.value;
      if (Math.abs(x) > SWIPE_CLOSE && Math.abs(x) > Math.abs(y)) scheduleOnRN(close);
      else if (y < -24 && Math.abs(y) > Math.abs(x)) scheduleOnRN(expand);
    },
    onFinalize: () => {
      'worklet';
      dx.value = 0;
      dy.value = 0;
    },
  });
  const slide = useAnimatedStyle(() => ({
    transform: [{ translateX: dx.value }],
    opacity: 1 - Math.min(0.6, Math.abs(dx.value) / 240),
  }));

  if (!f || m.viewerOpen) return null;
  const glass = getGlass();
  const isVideo = f.mimeType.startsWith('video/');
  const Icon = isVideo ? Film : Music;
  const frac = m.duration > 0 ? Math.min(1, m.time / m.duration) : 0;
  const bottom = Math.max(insets.bottom - 6, 12) + BAR_H + 10;
  const w = Math.min(width - 24, 420);
  const GV = glass?.View;

  return (
    <Animated.View
      entering={FadeIn.duration(140)}
      exiting={FadeOut.duration(120)}
      style={[styles.wrap, { bottom }]}
      pointerEvents="box-none"
    >
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.bar, { width: w, borderColor: GV ? 'transparent' : t.glassBrd }, slide]}>
          {GV ? (
            <GV glassEffectStyle="regular" style={StyleSheet.absoluteFill} />
          ) : (
            <>
              <BlurView intensity={50} tint={t.blurTint} style={StyleSheet.absoluteFill} />
              <View style={[StyleSheet.absoluteFill, { backgroundColor: t.glassThin }]} />
              <View style={[styles.edge, { backgroundColor: t.glassEdge }]} />
            </>
          )}
          <Press
            onPress={() => {
              Haptics.selectionAsync();
              expand();
            }}
            style={styles.main}
            accessibilityLabel="全画面に戻る"
          >
            <View style={[styles.thumb, { backgroundColor: t.field }]}>
              <Icon size={20} color={t.fresh} strokeWidth={1.9} />
            </View>
            <Text style={[styles.name, { color: t.ink }]} numberOfLines={1}>
              {f.name}
            </Text>
          </Press>
          <SkipButton dir="back" size={38} icon={22} />
          <Press mode="dim" onPress={togglePlay} style={styles.btn} accessibilityLabel={m.playing ? '一時停止' : '再生'}>
            {m.playing ? (
              <Pause size={21} color={t.ink} fill={t.ink} />
            ) : (
              <Play size={21} color={t.ink} fill={t.ink} style={{ marginLeft: 2 }} />
            )}
          </Press>
          <SkipButton dir="fwd" size={38} icon={22} />
          {m.ab && m.duration > 0 ? (
            <View
              pointerEvents="none"
              style={[
                styles.prog,
                {
                  left: `${(m.ab.a / m.duration) * 100}%`,
                  width: `${((m.ab.b - m.ab.a) / m.duration) * 100}%`,
                  backgroundColor: t.fresh,
                  opacity: m.loop ? 0.45 : 0.25,
                },
              ]}
            />
          ) : null}
          <View style={[styles.prog, { width: `${frac * 100}%`, backgroundColor: t.fresh }]} />
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 20 },
  bar: {
    height: 58,
    borderRadius: 16,
    borderCurve: 'continuous',
    borderWidth: 1,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 6,
  },
  edge: { position: 'absolute', top: 0, left: 0, right: 0, height: 1 },
  main: { flex: 1, height: 58, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 10 },
  thumb: { width: 38, height: 38, borderRadius: 10, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
  name: { flex: 1, fontSize: 14.5, fontWeight: '600' },
  btn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  prog: { position: 'absolute', left: 0, bottom: 0, height: 2 },
});
