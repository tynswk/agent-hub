import { Check, Play, X } from 'lucide-react-native';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Loader } from '@/components/Loader';
import { Press } from '@/components/Press';
import { useTheme } from '@/theme';

// シートのヘッダ：× と ✓ だけ
export function SheetHeader({
  title,
  onClose,
  onOk,
  busy,
  okIcon = 'check',
  okLabel = '確定',
}: {
  title: string;
  onClose: () => void;
  onOk?: () => void;
  busy?: boolean;
  okIcon?: 'check' | 'play';
  okLabel?: string;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  // Android は全面モーダルなのでステータスバー分を空ける。iOS formSheet はネイティブ側で上端が確保されるため 0。
  const top = Platform.OS === 'android' ? insets.top : 0;
  return (
    <View style={[styles.row, { borderBottomColor: t.line, paddingTop: top, height: 54 + top }]}>
      <Press mode="dim" onPress={onClose} style={styles.btn} accessibilityLabel="閉じる">
        <X size={21} color={t.ink} strokeWidth={2} />
      </Press>
      <View pointerEvents="none" style={[styles.titleWrap, { top }]}>
        <Text style={[styles.title, { color: t.ink }]} numberOfLines={1}>
          {title}
        </Text>
      </View>
      {onOk ? (
        <Press mode="dim" onPress={onOk} disabled={busy} style={styles.btn} accessibilityLabel={okLabel}>
          {busy ? <Loader size={20} color={t.fresh} /> : okIcon === 'play' ? (
            <Play size={19} color={t.fresh} fill={t.fresh} />
          ) : (
            <Check size={22} color={t.fresh} strokeWidth={2.4} />
          )}
        </Press>
      ) : (
        <View style={styles.btn} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    height: 54,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  btn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  titleWrap: {
    position: 'absolute',
    left: 56,
    right: 56,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 16, fontWeight: '700' },
});
