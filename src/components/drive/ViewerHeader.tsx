'use no memo';
import * as Clipboard from 'expo-clipboard';
import { Check, Ellipsis, Maximize2, Minimize2, Pencil, Search, X } from 'lucide-react-native';
import { useContext } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { offlineItem, useOfflineOn } from '@/components/drive/FileMenu';
import { FileName } from '@/components/drive/parts';
import { GlassButton } from '@/components/Glass';
import { GlassMenu } from '@/components/GlassMenu';
import { Loader } from '@/components/Loader';
import { toast } from '@/components/Toast';
import { type DFile, fullPath } from '@/lib/drive/api';
import { canSave } from '@/lib/drive/offline';
import { PaneCtx, useControlsInset } from '@/lib/layout';
import { HEADER_H, useTheme } from '@/theme';

export type EditCtl = {
  editing: boolean;
  busy: boolean;
  onEdit: () => void;
  onSave: () => void;
  onCancel: () => void;
};

export function ViewerHeader({
  file,
  onClose,
  edit,
  onFullscreen,
  onExpand,
  onSearch,
  searchActive,
}: {
  file: DFile;
  onClose: () => void;
  edit?: EditCtl;
  onFullscreen?: () => void;
  // 右ペインの中：従来の全画面表示へ
  onExpand?: () => void;
  onSearch?: () => void;
  searchActive?: boolean;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  // iPadのウインドウ操作ボタンが出ているときは、その右隣に同じ行で並べる。
  const wc = useControlsInset();
  const withControls = wc.active;
  // 右ペインの中は、左のヘッダ（ScreenShell）と高さを揃える
  const base = useContext(PaneCtx).embedded ? HEADER_H : 52;
  const top = insets.top;
  const rowH = base + top;
  const offOn = useOfflineOn(file.id);

  const copyPath = async () => {
    try {
      await Clipboard.setStringAsync(await fullPath(file));
      toast('フルパスをコピーしました');
    } catch {
      toast('コピーできませんでした');
    }
  };
  const copyLink = async () => {
    try {
      const p = (await fullPath(file)).split('/').slice(1).join('/');
      await Clipboard.setStringAsync(`agenthub://drive?path=${encodeURIComponent(p)}`);
      toast('リンクをコピーしました');
    } catch {
      toast('コピーできませんでした');
    }
  };

  return (
    <View style={[
        styles.row,
        { borderBottomColor: t.line, paddingTop: top, height: rowH },
        withControls && { paddingLeft: wc.left + 8 },
      ]}>
      <GlassButton radius={22} border={false} onPress={onClose} style={styles.btn} accessibilityLabel="閉じる">
        <X size={21} color={t.ink} strokeWidth={2} />
      </GlassButton>
      <View style={styles.title}>
        <FileName name={file.name} style={{ color: t.ink, fontSize: 16, fontWeight: '700' }} />
      </View>
      {!edit?.editing && onSearch ? (
        <GlassButton
          radius={22}
          border={false}
          onPress={onSearch}
          style={styles.btn}
          accessibilityLabel={searchActive ? '検索を閉じる' : 'ファイル内を検索'}
        >
          <Search size={19} color={searchActive ? t.fresh : t.ink} strokeWidth={2} />
        </GlassButton>
      ) : null}
      {!edit?.editing && onExpand ? (
        <GlassButton radius={22} border={false} onPress={onExpand} style={styles.btn} accessibilityLabel="全画面で開く">
          <Maximize2 size={19} color={t.ink} strokeWidth={2} />
        </GlassButton>
      ) : null}
      {!edit?.editing && onFullscreen ? (
        <GlassButton radius={22} border={false} onPress={onFullscreen} style={styles.btn} accessibilityLabel="フルスクリーン">
          <Maximize2 size={19} color={t.ink} strokeWidth={2} />
        </GlassButton>
      ) : null}
      {edit?.editing ? (
        <GlassButton radius={22} border={false} onPress={edit.onCancel} style={styles.btn} accessibilityLabel="編集をやめる">
          <X size={20} color={t.ink2} strokeWidth={2} />
        </GlassButton>
      ) : null}
      {edit ? (
        edit.editing ? (
          <GlassButton radius={22} border={false} onPress={edit.onSave} disabled={edit.busy} style={styles.btn} accessibilityLabel="保存">
            {edit.busy ? <Loader size={20} color={t.fresh} /> : <Check size={22} color={t.fresh} strokeWidth={2.4} />}
          </GlassButton>
        ) : (
          <GlassButton radius={22} border={false} onPress={edit.onEdit} style={styles.btn} accessibilityLabel="編集">
            <Pencil size={19} color={t.ink} strokeWidth={2} />
          </GlassButton>
        )
      ) : null}
      <GlassMenu
        width={230}
        items={[
          ...(canSave(file) ? [offlineItem(file, offOn)] : []),
          { key: 'path', label: 'フルパスをコピー', onSelect: () => void copyPath() },
          { key: 'link', label: 'リンクをコピー', onSelect: () => void copyLink() },
          {
            key: 'drive',
            label: 'Driveで開く',
            onSelect: () => void Linking.openURL(`https://drive.google.com/file/d/${encodeURIComponent(file.id)}/view`),
          },
        ]}
      >
        {(open) => (
          <GlassButton radius={22} border={false} onPress={open} style={styles.btn} accessibilityLabel="その他">
            <Ellipsis size={22} color={t.ink} />
          </GlassButton>
        )}
      </GlassMenu>
    </View>
  );
}

export function FullscreenExitButton({ onPress }: { onPress: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <GlassButton
      radius={20}
      fill={t.glass}
      onPress={onPress}
      accessibilityLabel="フルスクリーンを終了"
      style={[
        styles.exitFs,
        {
          top: Math.max(insets.top, 12) + 8,
          right: Math.max(insets.right, 12) + 12,
        },
      ]}
    >
      <Minimize2 size={18} color={t.ink} strokeWidth={2} />
    </GlassButton>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    // ガラスの丸ボタンどうしがくっつかないよう間を空ける
    gap: 8,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  btn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, minWidth: 0, paddingHorizontal: 6, flexDirection: 'row' },
  exitFs: {
    position: 'absolute',
    zIndex: 20,
    width: 40,
    height: 40,
  },
});
