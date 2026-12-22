// ファイル一覧の複数選択。Web は Ctrl（⌘）／Shift＋クリック、共通は長押しメニューの「選択」から始める
import { type Item, itemKey } from '@/lib/drive/items';
import { createStore } from '@/lib/kakeibo';

export const selStore = createStore({ on: false, items: {} as Record<string, Item> });
// 画面に出ている並び（Shift の範囲選択用）。一覧が描くたびに渡す
let order: Item[] = [];
let anchor = '';
export const setSelectOrder = (items: Item[]) => {
  order = items;
};

export function clearSel() {
  anchor = '';
  if (selStore.get().on) selStore.set({ on: false, items: {} });
}
export function toggleSel(it: Item) {
  if (it.protect) return;
  const key = itemKey(it);
  const items = { ...selStore.get().items };
  if (items[key]) delete items[key];
  else items[key] = it;
  anchor = key;
  selStore.set({ on: Object.keys(items).length > 0, items });
}
function rangeSel(it: Item) {
  const to = order.findIndex((o) => itemKey(o) === itemKey(it));
  const from = order.findIndex((o) => itemKey(o) === anchor);
  if (to < 0 || from < 0) return toggleSel(it);
  const items = { ...selStore.get().items };
  for (const o of order.slice(Math.min(from, to), Math.max(from, to) + 1)) if (!o.protect) items[itemKey(o)] = o;
  selStore.set({ on: Object.keys(items).length > 0, items });
}

// その項目が選択に入っていれば選択全体を、いなければその項目だけを返す
export function withSelection(it: Item): Item[] {
  const { items } = selStore.get();
  return items[itemKey(it)] ? Object.values(items) : [it];
}

// 行のタップ。選択中か修飾キーつきなら選択に使い、それ以外は act（開く・開閉）
export function pressItem(e: { nativeEvent?: unknown } | undefined, it: Item, act: () => void) {
  const k = (e?.nativeEvent ?? {}) as { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean };
  if (k.shiftKey) rangeSel(it);
  else if (k.ctrlKey || k.metaKey || (selStore.get().on && !it.protect)) toggleSel(it);
  else act();
}

export function useSelected(it: Item) {
  const { on, items } = selStore.useStore();
  return { on, checked: on && !!items[itemKey(it)] };
}
