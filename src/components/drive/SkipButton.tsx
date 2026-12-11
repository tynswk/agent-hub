'use no memo';
// 戻し・送りボタン。タップで skipStore の秒数だけ動かし、長押しで秒数メニュー
import * as Haptics from 'expo-haptics';
import { RotateCcw, RotateCw } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Platform, StyleSheet, Text, View } from 'react-native';
import { GlassMenu } from '@/components/GlassMenu';
import { BouncePress } from '@/components/BouncePress';
import { setSkip, skipBy, skipStore } from '@/lib/drive/media';
import { useTheme } from '@/theme';

const PRESETS = [5, 10, 15, 30];

function askCustom(dir: 'back' | 'fwd') {
  if (Platform.OS !== 'ios') return;
  Alert.prompt(
    dir === 'back' ? '戻し（秒）' : '送り（秒）',
    undefined,
    [
      { text: 'キャンセル', style: 'cancel' },
      {
        text: '設定',
        onPress: (v?: string) => {
          const n = Math.round(Number(v));
          if (Number.isFinite(n) && n >= 1 && n <= 600) setSkip(dir, n);
        },
      },
    ],
    'plain-text',
    String(skipStore.get()[dir]),
    'number-pad',
  );
}

export function SkipButton({ dir, size = 44, icon = 26 }: { dir: 'back' | 'fwd'; size?: number; icon?: number }) {
  const t = useTheme();
  const sec = skipStore.useStore()[dir];
  const sign = dir === 'back' ? -1 : 1;
  const Icon = dir === 'back' ? RotateCcw : RotateCw;
  const items = [
    ...PRESETS.map((n) => ({ key: String(n), label: `${n}秒`, onSelect: () => setSkip(dir, n) })),
    { key: 'custom', label: '指定…', onSelect: () => askCustom(dir) },
  ];
  const go = () => skipBy(sign * skipStore.get()[dir]);
  // iOS ではネイティブのメニューが押下を受けるので、タップ確定時に弾みだけ再生する
  const [pulse, setPulse] = useState(0);
  return (
    <GlassMenu
      items={items}
      selectedKey={String(sec)}
      onPrimaryAction={() => {
        Haptics.selectionAsync();
        setPulse((n) => n + 1);
        go();
      }}
      style={{ width: size, height: size }}
    >
      {(open) => (
        <BouncePress
          onPress={go}
          onLongPress={open}
          pulse={pulse}
          style={[styles.btn, { width: size, height: size, borderRadius: size / 2 }]}
          accessibilityLabel={dir === 'back' ? `${sec}秒戻す` : `${sec}秒進める`}
        >
          <Icon size={icon} color={t.ink} strokeWidth={1.8} />
          <View style={styles.num} pointerEvents="none">
            <Text style={{ color: t.ink, fontSize: icon * 0.36, fontWeight: '700', fontVariant: ['tabular-nums'] }}>
              {sec}
            </Text>
          </View>
        </BouncePress>
      )}
    </GlassMenu>
  );
}

const styles = StyleSheet.create({
  btn: { alignItems: 'center', justifyContent: 'center' },
  num: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
});
