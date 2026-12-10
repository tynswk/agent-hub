import { Alert, Platform } from 'react-native';
import { createStore } from '@/lib/kakeibo';

// ファイルタブ（medium・wide）の右ペインに出しているもの
export type PreviewSel =
  | { kind: 'drive'; id: string }
  | { kind: 'pc'; root: string; path: string; name: string; size?: number; t?: number }
  | null;

export const previewStore = createStore({ sel: null as PreviewSel });

const same = (a: PreviewSel, b: PreviewSel) =>
  a === b ||
  (!!a && !!b && a.kind === b.kind &&
    (a.kind === 'drive' ? a.id === (b as typeof a).id : a.root === (b as typeof a).root && a.path === (b as typeof a).path));

// 編集中のビューアが、未保存の変更があるかを答える関数を登録する
let dirtyCheck: (() => boolean) | null = null;
export function setPreviewDirtyCheck(fn: (() => boolean) | null) {
  dirtyCheck = fn;
}

// 右ペインの表示を替える。編集中の変更があれば破棄の確認を挟む
export function selectPreview(sel: PreviewSel) {
  if (same(previewStore.get().sel, sel)) return;
  const apply = () => previewStore.set({ sel });
  if (dirtyCheck?.()) {
    // react-native-web の Alert は何も出さないので、Web はブラウザの確認を使う
    if (Platform.OS === 'web') {
      if (window.confirm('変更を破棄しますか')) apply();
      return;
    }
    Alert.alert('変更を破棄しますか', undefined, [
      { text: 'キャンセル', style: 'cancel' },
      { text: '破棄', style: 'destructive', onPress: apply },
    ]);
    return;
  }
  apply();
}
