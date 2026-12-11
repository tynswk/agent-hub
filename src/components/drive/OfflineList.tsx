'use no memo';
// 場所メニューの「オフライン」：保存したファイルの一覧。タップで通常どおり開く。左スワイプで解除
import { Trash2 } from 'lucide-react-native';
import { Alert, FlatList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FileName, KindIcon } from '@/components/drive/parts';
import { Press } from '@/components/Press';
import { SwipeRow } from '@/components/SwipeRow';
import { type DFile, reg } from '@/lib/drive/api';
import { type OfflineRec, offlineStore, removeAllOffline, removeOffline } from '@/lib/drive/offline';
import { useFileOpeners } from '@/lib/drive/open';
import { fmtSize } from '@/lib/drive/util';
import { BAR_H, HEADER_H, useTheme } from '@/theme';

const toFile = (r: OfflineRec): DFile =>
  reg.get(r.id) ?? {
    id: r.id,
    name: r.name,
    mimeType: r.mimeType,
    modifiedTime: r.t ? new Date(r.t).toISOString() : '',
    t: r.t ?? r.at,
    size: r.bytes,
    version: r.version,
    parents: [],
  };

export function OfflineList() {
  const t = useTheme();
  const { openFile } = useFileOpeners();
  const insets = useSafeAreaInsets();
  const { list } = offlineStore.useStore();
  const rows = [...list].sort((a, b) => a.name.localeCompare(b.name, 'ja'));
  const total = list.reduce((a, r) => a + r.bytes, 0);

  const clearAll = () =>
    Alert.alert('保存をすべて解除しますか', undefined, [
      { text: 'キャンセル', style: 'cancel' },
      { text: '解除', style: 'destructive', onPress: () => void removeAllOffline() },
    ]);

  return (
    <FlatList
      data={rows}
      keyExtractor={(r) => r.id}
      ListHeaderComponent={
        rows.length ? (
          <View style={styles.head}>
            <Text style={[styles.total, { color: t.ink2 }]}>
              {rows.length}件 ・ {fmtSize(total)}
            </Text>
            <Press mode="dim" onPress={clearAll} style={styles.clear} accessibilityLabel="すべて解除">
              <Trash2 size={17} color={t.red} strokeWidth={2} />
              <Text style={[styles.clearText, { color: t.red }]}>すべて解除</Text>
            </Press>
          </View>
        ) : undefined
      }
      ListEmptyComponent={<Text style={[styles.empty, { color: t.ink2 }]}>ファイルはありません</Text>}
      renderItem={({ item: r }) => (
        <SwipeRow onPress={() => openFile(toFile(r))} onDelete={() => void removeOffline(r.id)}>
          <View style={styles.row}>
            <View style={styles.ico}>
              <KindIcon file={{ name: r.name, mimeType: r.mimeType, size: r.bytes }} color={t.ink2} />
            </View>
            <View style={styles.label}>
              <FileName name={r.name} style={[styles.name, { color: t.ink }]} />
            </View>
            <Text style={[styles.size, { color: t.ink2 }]}>{fmtSize(r.bytes)}</Text>
          </View>
        </SwipeRow>
      )}
      contentContainerStyle={{
        paddingTop: insets.top + HEADER_H + 8,
        paddingBottom: BAR_H + insets.bottom + 110,
      }}
    />
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingBottom: 6 },
  total: { fontSize: 13, fontVariant: ['tabular-nums'] },
  clear: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 36, paddingLeft: 8 },
  clearText: { fontSize: 14, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 9, gap: 12 },
  ico: { width: 24, alignItems: 'center' },
  label: { flex: 1, minWidth: 0 },
  name: { fontSize: 16 },
  size: { fontSize: 12.5, fontVariant: ['tabular-nums'] },
  empty: { padding: 24, fontSize: 15 },
});
