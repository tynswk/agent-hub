'use no memo';
// チャットの画像の拡大画面。押した場所から広がり、ピンチ（6倍まで）・ダブルタップ・移動ができ、下へ払うと元の場所へ戻る
import { Image } from 'expo-image';
import { Download, X } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Platform, Share, StyleSheet } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { GlassButton } from '@/components/Glass';
import { Loader } from '@/components/Loader';
import { temporaryFile } from '@/components/pc/fileContent';
import { toast } from '@/components/Toast';
import type { HubPicture } from '@/lib/chat';
import { getHubAuthHeaders } from '@/lib/hubAuth';
import { useWindowSize } from '@/lib/layout';

export type ZoomImage = HubPicture;

const MAX = 6;
const DOUBLE = 2.5;
const OPEN = { duration: 320, easing: Easing.out(Easing.cubic) };
const SETTLE = { duration: 160, easing: Easing.out(Easing.cubic) };

export function ImageZoom({ image, onClosed }: { image: ZoomImage | null; onClosed: () => void }) {
  const close = useRef<() => void>(onClosed);
  return (
    <Modal
      transparent
      statusBarTranslucent
      visible={!!image}
      animationType="none"
      supportedOrientations={['portrait', 'landscape']}
      onRequestClose={() => close.current()}
    >
      {image ? (
        <GestureHandlerRootView style={styles.fill}>
          <Stage image={image} onClosed={onClosed} closeRef={close} />
        </GestureHandlerRootView>
      ) : null}
    </Modal>
  );
}

function Stage({ image, onClosed, closeRef }: { image: ZoomImage; onClosed: () => void; closeRef: { current: () => void } }) {
  const win = useWindowSize();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const W = win.width;
  const H = win.height;
  const k = Math.min(W / image.w, H / image.h);
  const fw = image.w * k;
  const fh = image.h * k;
  const from = image.rect;

  const p = useSharedValue(0); // 0=押した場所 1=全面
  const s = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const s0 = useSharedValue(1);
  const x0 = useSharedValue(0);
  const y0 = useSharedValue(0);
  const fx = useSharedValue(0);
  const fy = useSharedValue(0);
  const closing = useSharedValue(false);
  const [saving, setSaving] = useState(false);
  const request = useRef<AbortController | null>(null);

  const open = reduce ? { duration: 1 } : OPEN;
  useEffect(() => {
    p.set(withTiming(1, open));
    return () => request.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shut = () => {
    'worklet';
    if (closing.get()) return;
    closing.set(true);
    s.set(withTiming(1, open));
    x.set(withTiming(0, open));
    y.set(withTiming(0, open));
    p.set(
      withTiming(0, open, () => {
        scheduleOnRN(onClosed);
      }),
    );
  };
  const close = useCallback(() => shut(), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    closeRef.current = close;
  }, [close, closeRef]);

  // 画像の端が画面の内側へ入らない範囲
  const edge = (size: number, full: number, scale: number) => {
    'worklet';
    return Math.max(0, (size * scale - full) / 2);
  };
  const hold = (v: number, m: number) => {
    'worklet';
    return Math.max(-m, Math.min(m, v));
  };
  // 指の下の点を動かさずに倍率を変える
  const zoomAt = (scale: number, cx: number, cy: number) => {
    'worklet';
    const r = scale / s.get();
    x.set(withTiming(hold(cx - (cx - x.get()) * r, edge(fw, W, scale)), SETTLE));
    y.set(withTiming(hold(cy - (cy - y.get()) * r, edge(fh, H, scale)), SETTLE));
    s.set(withTiming(scale, SETTLE));
  };

  const pinch = Gesture.Pinch()
    .onStart((e) => {
      s0.set(s.get());
      x0.set(x.get());
      y0.set(y.get());
      fx.set(e.focalX - W / 2);
      fy.set(e.focalY - H / 2);
    })
    .onUpdate((e) => {
      if (closing.get()) return;
      const scale = Math.max(0.7, Math.min(MAX, s0.get() * e.scale));
      const r = scale / s0.get();
      s.set(scale);
      x.set(e.focalX - W / 2 - (fx.get() - x0.get()) * r);
      y.set(e.focalY - H / 2 - (fy.get() - y0.get()) * r);
    })
    .onEnd(() => {
      if (closing.get()) return;
      const scale = Math.max(1, s.get());
      s.set(withTiming(scale, SETTLE));
      x.set(withTiming(hold(x.get(), edge(fw, W, scale)), SETTLE));
      y.set(withTiming(hold(y.get(), edge(fh, H, scale)), SETTLE));
    });
  const pan = Gesture.Pan()
    .maxPointers(1)
    .minDistance(6)
    .onStart(() => {
      x0.set(x.get());
      y0.set(y.get());
    })
    .onUpdate((e) => {
      if (closing.get()) return;
      const scale = s.get();
      if (scale > 1.01) {
        x.set(hold(x0.get() + e.translationX, edge(fw, W, scale)));
        y.set(hold(y0.get() + e.translationY, edge(fh, H, scale)));
      } else {
        x.set(e.translationX);
        y.set(e.translationY);
      }
    })
    .onEnd((e) => {
      if (closing.get() || s.get() > 1.01) return;
      if (e.translationY > 100 || (e.translationY > 20 && e.velocityY > 700)) return shut();
      x.set(withTiming(0, SETTLE));
      y.set(withTiming(0, SETTLE));
    });
  const double = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((e) => {
      if (closing.get()) return;
      if (s.get() > 1.01) zoomAt(1, 0, 0);
      else zoomAt(DOUBLE, e.x - W / 2, e.y - H / 2);
    });

  const box = useAnimatedStyle(() => {
    const v = p.get();
    const pulled = s.get() <= 1.01 ? 1 - Math.min(0.3, (Math.max(0, y.get()) / H) * 0.5) : 1;
    return {
      left: from.x + ((W - fw) / 2 - from.x) * v,
      top: from.y + ((H - fh) / 2 - from.y) * v,
      width: from.w + (fw - from.w) * v,
      height: from.h + (fh - from.h) * v,
      borderRadius: 7 * (1 - v),
      transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: s.get() * pulled }],
    };
  });
  const back = useAnimatedStyle(() => ({
    opacity: p.get() * (s.get() <= 1.01 ? 1 - Math.min(0.7, Math.abs(y.get()) / (H * 0.6)) : 1),
  }));

  // Web はホイールでも拡大できる
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const wheel = (e: WheelEvent) => {
      const scale = Math.max(1, Math.min(MAX, s.get() * Math.exp(-e.deltaY / 400)));
      const r = scale / s.get();
      const cx = e.clientX - W / 2;
      const cy = e.clientY - H / 2;
      x.set(hold(cx - (cx - x.get()) * r, edge(fw, W, scale)));
      y.set(hold(cy - (cy - y.get()) * r, edge(fh, H, scale)));
      s.set(scale);
    };
    window.addEventListener('wheel', wheel, { passive: true });
    return () => window.removeEventListener('wheel', wheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [W, H, fw, fh]);

  const embedded = image.url.startsWith('data:');
  const canSave = Platform.OS === 'web' || (Platform.OS === 'ios' && !embedded);
  async function save() {
    if (Platform.OS === 'web') {
      const a = document.createElement('a');
      a.href = image.url;
      a.download = image.name;
      a.click();
      return;
    }
    if (request.current) return;
    const c = new AbortController();
    request.current = c;
    setSaving(true);
    try {
      const got = await temporaryFile(image.url, image.name, c.signal);
      try {
        // 「画像を保存」は写真への追加の許可文が本体に入るまで外す（無いまま選ぶと iOS がアプリを落とす）
        if (!c.signal.aborted) {
          await Share.share({ url: got.file.uri }, { excludedActivityTypes: ['com.apple.UIKit.activity.SaveToCameraRoll'] });
        }
      } finally {
        got.dispose();
      }
    } catch {
      if (!c.signal.aborted) toast('保存できませんでした');
    } finally {
      request.current = null;
      if (!c.signal.aborted) setSaving(false);
    }
  }

  return (
    <>
      <Animated.View style={[StyleSheet.absoluteFill, styles.back, back]} />
      <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, double)}>
        <Animated.View style={StyleSheet.absoluteFill} collapsable={false}>
          <Animated.View style={[styles.box, box]}>
            <Image
              source={embedded || Platform.OS === 'web' ? { uri: image.url } : { uri: image.url, headers: getHubAuthHeaders() }}
              placeholder={image.thumb ? { uri: image.thumb } : undefined}
              placeholderContentFit="cover"
              contentFit="cover"
              allowDownscaling={false}
              cachePolicy="memory"
              style={styles.fill}
              accessibilityLabel={image.name}
              onError={() => toast('読み込めませんでした')}
            />
          </Animated.View>
        </Animated.View>
      </GestureDetector>
      <Animated.View pointerEvents="box-none" style={[styles.buttons, { top: insets.top + 6, right: Math.max(insets.right, 0) + 12 }, back]}>
        {canSave ? (
          <GlassButton radius={22} border={false} disabled={saving} onPress={() => void save()} style={styles.button} accessibilityRole="button" accessibilityLabel="画像を保存">
            {saving ? <Loader size={20} /> : <Download size={20} color="#ececee" />}
          </GlassButton>
        ) : null}
        <GlassButton radius={22} border={false} onPress={close} style={styles.button} accessibilityRole="button" accessibilityLabel="閉じる">
          <X size={21} color="#ececee" />
        </GlassButton>
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  back: { backgroundColor: '#000' },
  box: { position: 'absolute', overflow: 'hidden' },
  buttons: { position: 'absolute', flexDirection: 'row', gap: 8 },
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
});
