// ファイル操作の対象と場所の型・判定（Google Drive と自宅PC で共通）。画面にも通信にも依存しない
import type { DFile } from '@/lib/drive/api';
import type { PcUploadSource } from '@/lib/pcFiles';

export type Loc = { kind: 'drive'; id: string } | { kind: 'pc'; root: string; path: string };
// protect：ピン留めの範囲やドライブ直下など、改名・移動・ゴミ箱の対象にしないもの
// chain：分かっている範囲の上位フォルダのID（Drive は親をたどれないので一覧側で持たせる。PC はパスで分かる）
export type Item =
  | { kind: 'drive'; f: DFile; protect?: boolean; chain?: string[] }
  | { kind: 'pc'; root: string; path: string; name: string; dir: boolean; protect?: boolean };
// 落とし先。chain は Drive のときの自分を含む上位フォルダのID
export type Target = { loc: Loc; chain: string[] };
// アップロードする1ファイル。dirs：フォルダごと落としたときの、落とし先からの階層
export type Picked = { name: string; mime: string; src: PcUploadSource & { size?: number }; dirs?: string[] };

const FOLDER_MIME = 'application/vnd.google-apps.folder';
export const locKey = (l: Loc) => (l.kind === 'drive' ? 'd:' + l.id : 'p:' + JSON.stringify([l.root, l.path]));
export const itemName = (it: Item) => (it.kind === 'drive' ? it.f.name : it.name);
export const isDir = (it: Item) => (it.kind === 'drive' ? it.f.mimeType === FOLDER_MIME : it.dir);
export const itemLoc = (it: Item): Loc =>
  it.kind === 'drive' ? { kind: 'drive', id: it.f.id } : { kind: 'pc', root: it.root, path: it.path };
export const itemKey = (it: Item) => locKey(itemLoc(it));
export const parentPath = (path: string) => path.split('/').slice(0, -1).join('/');
export function parentLoc(it: Item): Loc | null {
  if (it.kind === 'pc') return { kind: 'pc', root: it.root, path: parentPath(it.path) };
  return it.f.parents[0] ? { kind: 'drive', id: it.f.parents[0] } : null;
}

// a が b の中（何段下でも）にあるか
function inside(a: Item, b: Item) {
  if (a.kind === 'drive') return b.kind === 'drive' && !!a.chain?.includes(b.f.id);
  return b.kind === 'pc' && b.dir && a.root === b.root && a.path.startsWith(b.path + '/');
}
// 親フォルダも一緒に選ばれているものを除く（親と一緒に動くので、二重に動かさない）
export const topLevel = (items: Item[]) => items.filter((a) => !items.some((b) => a !== b && inside(a, b)));

// 今の親へは動かしても変わらないので除く
export const movable = (items: Item[], dest: Loc) =>
  topLevel(items).filter((it) => {
    const p = parentLoc(it);
    return !it.protect && it.kind === dest.kind && !(p && locKey(p) === locKey(dest));
  });

// 自分自身・子孫へは落とせない。Drive で chain に出ない関係（未読込の階層）は API 側のエラーに任せる
export function canDrop(items: Item[], to: Target) {
  const { loc } = to;
  const cyclic = items.some((it) => {
    if (it.kind === 'drive') return to.chain.includes(it.f.id);
    return loc.kind === 'pc' && it.dir && it.root === loc.root && (loc.path + '/').startsWith(it.path + '/');
  });
  return !cyclic && movable(items, loc).length > 0;
}
