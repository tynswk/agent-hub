import { Alert, Platform } from 'react-native';
import { createStore } from '@/lib/kakeibo';
import { useWindowId } from '@/lib/layout';

// ファイルタブ（medium・wide）の右ペインに出しているもの
export type PreviewSel =
  | { kind: 'drive'; id: string }
  | { kind: 'pc'; root: string; path: string; name: string; size?: number; t?: number }
  | null;

// 右ペインの選択はウインドウごとに持つ（別ウインドウの右ペインには出さない）
const stores = new Map<string, ReturnType<typeof makeStore>>();
const makeStore = () => createStore({ sel: null as PreviewSel });
export const previewStoreOf = (winId: string) => {
  let st = stores.get(winId);
  if (!st) {
    st = makeStore();
    stores.set(winId, st);
  }
  return st;
};
// このウインドウの右ペインの選択
export const usePreviewSel = (): PreviewSel => previewStoreOf(useWindowId()).useStore().sel;
// このウインドウの右ペインを替える関数
export function useSelectPreview() {
  const winId = useWindowId();
  return (sel: PreviewSel) => selectPreview(winId, sel);
}

const same = (a: PreviewSel, b: PreviewSel) =>
  a === b ||
  (!!a && !!b && a.kind === b.kind &&
    (a.kind === 'drive' ? a.id === (b as typeof a).id : a.root === (b as typeof a).root && a.path === (b as typeof a).path));

// 編集中のビューアが、未保存の変更があるかを答える関数を登録する
const dirtyChecks = new Map<string, () => boolean>();
export function setPreviewDirtyCheck(winId: string, fn: (() => boolean) | null) {
  if (fn) dirtyChecks.set(winId, fn);
  else dirtyChecks.delete(winId);
}

// 右ペインの表示を替える。編集中の変更があれば破棄の確認を挟む
export function selectPreview(winId: string, sel: PreviewSel) {
  const store = previewStoreOf(winId);
  if (same(store.get().sel, sel)) return;
  const apply = () => store.set({ sel });
  if (dirtyChecks.get(winId)?.()) {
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
