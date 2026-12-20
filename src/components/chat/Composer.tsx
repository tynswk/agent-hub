'use no memo';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import { ArrowUp, Brain, Paperclip, Square, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Image, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Glass, liquidGlass } from '@/components/Glass';
import { GlassMenu } from '@/components/GlassMenu';
import { Loader } from '@/components/Loader';
import { Press } from '@/components/Press';
import { toast } from '@/components/Toast';
import {
  type ThinkingLevel,
  cancelWait,
  chatUi,
  chatWait,
  composer,
  enqueueSend,
  patchSettings,
  postToChat,
  removeQueued,
  requestSend,
  sendQueue,
} from '@/lib/chat';
import { useTheme } from '@/theme';

const MAX_BYTES = 512 * 1024;
const MAX_IMAGE_CHARS = 4 * 1024 * 1024;
const LINE_H = 21;
const PAD_V = 11;
const MIN_H = LINE_H + PAD_V * 2;
const MAX_H = LINE_H * 6 + PAD_V * 2;
const R = 24;
const MAX_W = 720;

const THINKING: { key: ThinkingLevel; label: string }[] = [
  { key: 'none', label: 'オフ' },
  { key: 'low', label: '低' },
  { key: 'medium', label: '中' },
  { key: 'high', label: '高' },
];

// 思考の深さ。次の送信から効く
function EffortButton() {
  const t = useTheme();
  const { settings } = chatUi.useStore();
  if (!settings) return null;
  const cur = THINKING.find((x) => x.key === settings.thinking) ?? THINKING[3];
  const on = cur.key !== 'none';
  return (
    <GlassMenu
      items={THINKING.map((x) => ({ ...x, onSelect: () => patchSettings({ thinking: x.key }) }))}
      selectedKey={cur.key}
      width={150}
    >
      {(open) => (
        <Press
          mode="dim"
          onPress={open}
          style={styles.effort}
          accessibilityRole="button"
          accessibilityLabel={'思考の深さ、' + cur.label}
        >
          <Brain size={18} color={on ? t.fresh : t.ink2} strokeWidth={2} />
          <Text style={[styles.effortText, { color: on ? t.ink : t.ink2 }]}>{cur.label}</Text>
        </Press>
      )}
    </GlassMenu>
  );
}

const byteLength = (s: string) => (typeof TextEncoder === 'undefined' ? s.length : new TextEncoder().encode(s).length);

async function pickImage() {
  try {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.7,
      base64: true,
    });
    const a = res.canceled ? null : res.assets[0];
    if (!a) return;
    const mime = a.mimeType && a.mimeType.startsWith('image/') ? a.mimeType : 'image/jpeg';
    const b64 = a.base64;
    if (!b64) {
      toast('画像を読み込めませんでした');
      return;
    }
    const url = `data:${mime};base64,${b64}`;
    if (url.length > MAX_IMAGE_CHARS) {
      toast('画像が大きすぎます');
      return;
    }
    const name = a.fileName || a.uri.split('/').pop() || 'photo.jpg';
    composer.set({ images: [...composer.get().images, { name, url }] });
  } catch {
    toast('写真を選べませんでした');
  }
}

async function pickFile() {
  try {
    const res = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
    const a = res.canceled ? null : res.assets[0];
    if (!a) return;
    if (a.mimeType?.startsWith('image/')) {
      toast('画像は「写真を選ぶ」から添付できます');
      return;
    }
    if ((a.size ?? 0) > MAX_BYTES) {
      toast('添付は512KBまでです');
      return;
    }
    const text =
      Platform.OS === 'web' && a.file
        ? await a.file.text()
        : await FileSystem.readAsStringAsync(a.uri, { encoding: FileSystem.EncodingType.UTF8 });
    if (text.includes('\u0000')) {
      toast('テキストファイルだけ添付できます');
      return;
    }
    if (byteLength(text) > MAX_BYTES) {
      toast('添付は512KBまでです');
      return;
    }
    composer.set({ files: [...composer.get().files, { name: a.name, text }] });
  } catch {
    toast('ファイルを読み込めませんでした');
  }
}

const ATTACH_ITEMS = [
  { key: 'photo', label: '写真を選ぶ', onSelect: () => void pickImage() },
  { key: 'file', label: 'ファイルを選ぶ', onSelect: () => void pickFile() },
];

function AttachButton() {
  const t = useTheme();
  return (
    <GlassMenu items={ATTACH_ITEMS} width={170}>
      {(open) => (
        <Press mode="dim" onPress={open} style={styles.side} accessibilityRole="button" accessibilityLabel="添付">
          <Paperclip size={22} color={t.ink2} strokeWidth={2} />
        </Press>
      )}
    </GlassMenu>
  );
}

// 入力欄。bottom：画面下端から入力欄の下端までの距離（キーボード・ピルバー・ミニプレーヤーを避けた位置）
export function Composer({
  bottom,
  duration,
  onHeight,
}: {
  bottom: number;
  duration: number;
  onHeight: (h: number) => void;
}) {
  const t = useTheme();
  const { text, files, images } = composer.useStore();
  const { items: queued } = sendQueue.useStore();
  const { busy, ready } = chatUi.useStore();
  const { active: waiting } = chatWait.useStore();
  const [webH, setWebH] = useState(MIN_H);

  const y = useSharedValue(-bottom);
  useEffect(() => {
    y.set(withTiming(-bottom, { duration, easing: Easing.out(Easing.cubic) }));
  }, [bottom, duration, y]);
  const anim = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));

  const canSend = text.trim().length > 0 || files.length > 0 || images.length > 0;

  const send = () => {
    if (waiting || !canSend) return;
    if (busy) {
      enqueueSend(text.trim(), files, images);
      toast('送信キューに追加しました');
      return;
    }
    if (!ready) {
      toast('チャットを読み込み中です');
      return;
    }
    void requestSend(text.trim(), files, images);
  };

  const onSendPress = () => {
    if (waiting) cancelWait();
    else if (busy && canSend) send();
    else if (busy) postToChat({ type: 'stop' });
    else send();
  };

  const showStop = busy && !canSend;
  const active = waiting || busy || canSend;
  const fill = waiting || canSend ? t.fresh : showStop ? t.ink : t.pillOn;

  return (
    <Animated.View pointerEvents="box-none" style={[styles.wrap, anim]}>
      <View
        style={[styles.box, { borderColor: liquidGlass ? 'transparent' : t.glassBrd }]}
        onLayout={(e) => onHeight(Math.round(e.nativeEvent.layout.height))}
      >
        <Glass radius={R} border={false} blur={40} fill={t.field} style={StyleSheet.absoluteFill} />
        {queued.length ? (
          <View style={styles.queueWrap}>
            {queued.map((q) => (
              <View key={q.id} style={[styles.chip, { backgroundColor: t.field, borderColor: t.glassBrd }]}>
                <Text style={[styles.chipText, { color: t.ink2 }]} numberOfLines={1}>
                  送信待ち: {q.text || `添付${q.files.length + q.images.length}件`}
                </Text>
                <Press
                  mode="dim"
                  onPress={() => removeQueued(q.id)}
                  style={styles.chipX}
                  accessibilityLabel="送信待ちを取り消す"
                >
                  <X size={15} color={t.ink2} />
                </Press>
              </View>
            ))}
          </View>
        ) : null}
        {files.length || images.length ? (
          <View style={styles.chips}>
            {images.map((im, i) => (
              <View key={`img-${i}`} style={[styles.chip, styles.imgChip, { backgroundColor: t.field, borderColor: t.glassBrd }]}>
                <Image source={{ uri: im.url }} style={styles.thumb} />
                <Text style={[styles.chipText, { color: t.ink }]} numberOfLines={1}>
                  {im.name}
                </Text>
                <Press
                  mode="dim"
                  onPress={() => composer.set({ images: composer.get().images.filter((_, j) => j !== i) })}
                  style={styles.chipX}
                  accessibilityLabel="画像を削除"
                >
                  <X size={15} color={t.ink2} />
                </Press>
              </View>
            ))}
            {files.map((f, i) => (
              <View key={i} style={[styles.chip, { backgroundColor: t.field, borderColor: t.glassBrd }]}>
                <Text style={[styles.chipText, { color: t.ink }]} numberOfLines={1}>
                  {f.name}
                </Text>
                <Press
                  mode="dim"
                  onPress={() => composer.set({ files: composer.get().files.filter((_, j) => j !== i) })}
                  style={styles.chipX}
                  accessibilityLabel="添付を外す"
                >
                  <X size={15} color={t.ink2} />
                </Press>
              </View>
            ))}
          </View>
        ) : null}
        <View style={styles.row}>
          <AttachButton />
          <TextInput
            value={text}
            onChangeText={(v) => composer.set({ text: v })}
            multiline
            autoComplete="off"
            accessibilityLabel="メッセージ"
            selectionColor={t.fresh}
            style={[
              styles.input,
              { color: t.ink },
              Platform.OS === 'web' && ({ height: text ? webH : MIN_H, outlineStyle: 'none' } as object),
            ]}
            onChange={
              Platform.OS === 'web'
                ? (e) => {
                    const el = e.target as unknown as HTMLTextAreaElement;
                    el.style.height = 'auto';
                    setWebH(Math.max(MIN_H, Math.min(MAX_H, el.scrollHeight)));
                  }
                : undefined
            }
            onKeyPress={
              Platform.OS === 'web'
                ? (e) => {
                    // Enter で送信、Shift+Enter で改行。変換確定の Enter では送らない
                    const n = e.nativeEvent as unknown as {
                      key: string;
                      shiftKey?: boolean;
                      isComposing?: boolean;
                      keyCode?: number;
                    };
                    if (n.key === 'Enter' && !n.shiftKey && !n.isComposing && n.keyCode !== 229) {
                      e.preventDefault();
                      send();
                    }
                  }
                : undefined
            }
          />
          <EffortButton />
          <Press
            mode="dim"
            disabled={!active}
            onPress={onSendPress}
            style={styles.side}
            accessibilityLabel={waiting || showStop ? '中止' : busy && canSend ? 'キューに追加' : '送信'}
          >
            <View style={[styles.circle, { backgroundColor: fill }]}>
              {waiting ? (
                <Loader size={18} color="#000" />
              ) : showStop ? (
                <Square size={14} color="#000" fill="#000" />
              ) : (
                <ArrowUp size={20} color={canSend ? '#000' : t.ink2} strokeWidth={2.4} />
              )}
            </View>
          </Press>
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', paddingHorizontal: 12 },
  box: {
    width: '100%',
    maxWidth: MAX_W,
    paddingHorizontal: 4,
    borderRadius: R,
    borderCurve: 'circular',
    borderWidth: 1,
    overflow: 'hidden',
  },
  row: { flexDirection: 'row', alignItems: 'flex-end' },
  side: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  effort: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8 },
  effortText: { fontSize: 14, fontWeight: '600' },
  circle: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: MIN_H,
    maxHeight: MAX_H,
    paddingVertical: PAD_V,
    paddingHorizontal: 4,
    fontSize: 16,
    lineHeight: LINE_H,
  },
  queueWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 8, paddingHorizontal: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 8, paddingHorizontal: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 16,
    borderCurve: 'circular',
    paddingLeft: 12,
    paddingRight: 4,
    maxWidth: '100%',
  },
  chipText: { fontSize: 13, flexShrink: 1 },
  imgChip: { paddingLeft: 4, gap: 6 },
  thumb: { width: 24, height: 24, borderRadius: 6 },
  chipX: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
