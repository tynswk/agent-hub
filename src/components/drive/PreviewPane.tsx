import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DriveFileViewer } from '@/components/drive/DriveFileViewer';
import { PcFileViewer } from '@/components/pc/PcFileViewer';
import { previewStore } from '@/lib/drive/preview';
import { PaneCtx } from '@/lib/layout';
import { BAR_H, useTheme } from '@/theme';

// ファイルタブ（medium・wide）の右ペイン。未選択のときは何も置かない
export function PreviewPane({ left }: { left: number }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { sel } = previewStore.useStore();
  return (
    <PaneCtx.Provider value={{ left, embedded: true }}>
      <View
        style={[
          styles.pane,
          // 下のピルバーに内容が隠れないようにする
          { backgroundColor: t.paper, borderLeftColor: t.line, paddingBottom: Math.max(insets.bottom - 6, 12) + BAR_H + 8 },
        ]}
      >
        {sel?.kind === 'drive' ? (
          <DriveFileViewer key={sel.id} id={sel.id} />
        ) : sel?.kind === 'pc' ? (
          <PcFileViewer
            key={JSON.stringify([sel.root, sel.path, sel.t])}
            root={sel.root}
            path={sel.path}
            name={sel.name}
            size={sel.size != null ? String(sel.size) : undefined}
            t={sel.t != null ? String(sel.t) : undefined}
          />
        ) : null}
      </View>
    </PaneCtx.Provider>
  );
}

const styles = StyleSheet.create({
  pane: { flex: 1, minWidth: 0, borderLeftWidth: StyleSheet.hairlineWidth },
});
