// ファイルの作成・アップロード・改名・移動・ゴミ箱（Google Drive と自宅PC）。
// 一覧の長押しメニュー（FileMenu / TreeList / PcTreeList）とヘッダの＋から呼ぶ。名前入力・移動先・確認は FileOpsHost のシート。
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import type { MenuItem } from '@/components/GlassMenu';
import { toast } from '@/components/Toast';
import { ApiError } from '@/lib/api';
import {
  type DFile, DriveError, createFile, createFolder, getRootId, mimeFromName, moveFile, renameFile, trashFile,
  untrashFile, uploadFile,
} from '@/lib/drive/api';
import { loadKids, loadRecent } from '@/lib/drive/data';
import { createStore } from '@/lib/kakeibo';
import {
  type PcUploadSource, pcCreate, pcMkdir, pcMove, pcRename, pcTrash, pcUpload, refreshPcFolder,
} from '@/lib/pcFiles';
import { pcTree } from '@/lib/pcTree';

export type Loc = { kind: 'drive'; id: string } | { kind: 'pc'; root: string; path: string };
// 選んだ時点で場所が決まるもの（ヘッダの＋は Drive のルート ID をその場で引く）
export type LocSrc = Loc | (() => Promise<Loc>);
const resolveLoc = (src: LocSrc) => (typeof src === 'function' ? src() : Promise.resolve(src));
// protect：ピン留めの範囲やドライブ直下など、改名・移動・ゴミ箱の対象にしないもの
export type Item =
  | { kind: 'drive'; f: DFile; protect?: boolean }
  | { kind: 'pc'; root: string; path: string; name: string; dir: boolean; protect?: boolean };

/* ===== シートの状態（FileOpsHost が描く） ===== */
export type Sheet =
  | { kind: 'name'; title: string; initial: string; base: number; resolve: (v: string | null) => void }
  | { kind: 'trash'; name: string; resolve: (ok: boolean) => void }
  | { kind: 'folder'; item: Item; resolve: (d: Loc | null) => void };
export const opsUi = createStore<{ sheet: Sheet | null }>({ sheet: null });

const ask = <T>(make: (resolve: (v: T) => void) => Sheet) =>
  new Promise<T>((resolve) => {
    opsUi.set({ sheet: make((v) => { opsUi.set({ sheet: null }); resolve(v); }) });
  });

const stem = (name: string, dir: boolean) => {
  const i = name.lastIndexOf('.');
  return dir || i <= 0 ? name.length : i;
};
const promptName = (title: string, initial: string, dir: boolean) =>
  ask<string | null>((resolve) => ({ kind: 'name', title, initial, base: stem(initial, dir), resolve }));

const itemName = (it: Item) => (it.kind === 'drive' ? it.f.name : it.name);
const isDir = (it: Item) => (it.kind === 'drive' ? it.f.mimeType === 'application/vnd.google-apps.folder' : it.dir);

function failText(e: unknown, fallback: string) {
  if (e instanceof ApiError) {
    if (e.status === 409) return '同じ名前があります';
    if (e.status === 400) return '使えない名前です';
    if (e.status === 423) return '使用中です';
    if (e.status === 507) return '空き容量がありません';
  }
  if (e instanceof DriveError && e.status === 403) return '権限がありません';
  return fallback;
}
function fail(e: unknown, fallback: string) {
  console.warn(fallback, e);
  toast(failText(e, fallback));
}

/* ===== 反映 ===== */
const parentOf = (path: string) => path.split('/').slice(0, -1).join('/');
async function refresh(...locs: (Loc | null | undefined)[]) {
  for (const l of locs) {
    if (!l) continue;
    if (l.kind === 'drive') void loadKids(l.id);
    else void refreshPcFolder(l.root, l.path);
  }
  if (locs.some((l) => l?.kind === 'drive')) void loadRecent(true);
}
// 消えた・動いたPCフォルダ以下の開いた状態を畳む
function closePcUnder(root: string, path: string) {
  const open = pcTree.get().open.filter((f) => f.root !== root || (f.path !== path && !f.path.startsWith(path + '/')));
  pcTree.set({ open });
}
const driveParent = (f: DFile) => f.parents[0];

/* ===== 作成 ===== */
export async function createIn(src: LocSrc, what: 'folder' | 'file') {
  const initial = what === 'folder' ? '新規フォルダ' : '新規ファイル.md';
  const name = (await promptName(initial.replace(/\.md$/, ''), initial, what === 'folder'))?.trim();
  if (!name) return;
  try {
    const loc = await resolveLoc(src);
    if (loc.kind === 'drive') await (what === 'folder' ? createFolder : createFile)(loc.id, name);
    else await (what === 'folder' ? pcMkdir : pcCreate)(loc.root, loc.path, name);
    void refresh(loc);
    toast(what === 'folder' ? 'フォルダを作成しました' : 'ファイルを作成しました');
  } catch (e) {
    fail(e, '作成できませんでした');
  }
}

/* ===== アップロード ===== */
type Picked = { name: string; mime: string; src: PcUploadSource & { size?: number } };
async function pick(from: 'files' | 'photos'): Promise<Picked[]> {
  try {
    if (from === 'photos') {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true });
      if (res.canceled) return [];
      return res.assets.map((a) => {
        const name = a.fileName || a.uri.split('/').pop() || 'photo.jpg';
        return { name, mime: a.mimeType || mimeFromName(name), src: { uri: a.uri, size: a.fileSize } };
      });
    }
    const res = await DocumentPicker.getDocumentAsync({
      type: '*/*', multiple: true, copyToCacheDirectory: Platform.OS !== 'web',
    });
    if (res.canceled) return [];
    return res.assets.map((a) => ({
      name: a.name,
      mime: a.mimeType || mimeFromName(a.name),
      src: { uri: a.uri, blob: a.file, size: a.size },
    }));
  } catch (e) {
    console.warn('pick', e);
    toast('選べませんでした');
    return [];
  }
}

export async function uploadIn(src: LocSrc, from: 'files' | 'photos') {
  const picked = await pick(from);
  if (!picked.length) return;
  let loc: Loc;
  try {
    loc = await resolveLoc(src);
  } catch (e) {
    return fail(e, 'アップロードできませんでした');
  }
  let done = 0;
  for (const [i, p] of picked.entries()) {
    const label = (picked.length > 1 ? `${i + 1}/${picked.length} ` : '') + p.name;
    let last = 0;
    const onProgress = (r: number) => {
      const now = Date.now();
      if (r < 1 && now - last < 400) return;
      last = now;
      toast(`${label}  ${Math.round(r * 100)}%`);
    };
    toast(`${label}  0%`);
    try {
      if (loc.kind === 'drive') await uploadFile(loc.id, p.src, p.name, p.mime, onProgress);
      else await pcUpload(loc.root, loc.path, p.src, p.name, onProgress);
      done++;
    } catch (e) {
      fail(e, `${p.name} をアップロードできませんでした`);
    }
  }
  void refresh(loc);
  if (done) toast(done === 1 ? 'アップロードしました' : `${done} 件をアップロードしました`);
}

/* ===== 改名・移動・ゴミ箱 ===== */
export async function renameItem(it: Item) {
  const old = itemName(it);
  const name = (await promptName('名前を変更', old, isDir(it)))?.trim();
  if (!name || name === old) return;
  try {
    if (it.kind === 'drive') {
      await renameFile(it.f.id, name);
      void refresh(driveParent(it.f) ? { kind: 'drive', id: driveParent(it.f) } : null);
    } else {
      await pcRename(it.root, it.path, name);
      if (it.dir) closePcUnder(it.root, it.path);
      void refresh({ kind: 'pc', root: it.root, path: parentOf(it.path) });
    }
    toast('名前を変更しました');
  } catch (e) {
    fail(e, '名前を変更できませんでした');
  }
}

export async function moveItem(it: Item) {
  const dest = await ask<Loc | null>((resolve) => ({ kind: 'folder', item: it, resolve }));
  if (!dest) return;
  try {
    if (it.kind === 'drive' && dest.kind === 'drive') {
      const from = driveParent(it.f);
      await moveFile(it.f.id, from, dest.id);
      void refresh(from ? { kind: 'drive', id: from } : null, dest);
    } else if (it.kind === 'pc' && dest.kind === 'pc') {
      await pcMove(it.root, it.path, dest.root, dest.path);
      if (it.dir) closePcUnder(it.root, it.path);
      void refresh({ kind: 'pc', root: it.root, path: parentOf(it.path) }, dest);
    } else return;
    toast('移動しました');
  } catch (e) {
    fail(e, '移動できませんでした');
  }
}

export async function trashItem(it: Item) {
  const ok = await ask<boolean>((resolve) => ({ kind: 'trash', name: itemName(it), resolve }));
  if (!ok) return;
  try {
    if (it.kind === 'drive') {
      const from = driveParent(it.f);
      await trashFile(it.f.id);
      const loc: Loc | null = from ? { kind: 'drive', id: from } : null;
      void refresh(loc);
      toast('ゴミ箱に入れました', {
        label: '元に戻す',
        onPress: () => {
          untrashFile(it.f.id).then(() => refresh(loc), (e) => fail(e, '元に戻せませんでした'));
        },
      });
    } else {
      await pcTrash(it.root, it.path);
      if (it.dir) closePcUnder(it.root, it.path);
      void refresh({ kind: 'pc', root: it.root, path: parentOf(it.path) });
      toast('ゴミ箱に入れました');
    }
  } catch (e) {
    fail(e, 'ゴミ箱に入れられませんでした');
  }
}

/* ===== メニュー項目 ===== */
// フォルダ長押し・＋ボタンの作成系。写真は端末のライブラリがあるネイティブだけ（Web は「ファイル」で兼ねる）
export function createItems(loc: LocSrc): MenuItem[] {
  return [
    { key: 'mkdir', label: '新規フォルダ', onSelect: () => void createIn(loc, 'folder') },
    { key: 'newfile', label: '新規ファイル', onSelect: () => void createIn(loc, 'file') },
    { key: 'upfile', label: 'ファイルをアップロード', onSelect: () => void uploadIn(loc, 'files') },
    ...(Platform.OS === 'web'
      ? []
      : [{ key: 'upphoto', label: '写真をアップロード', onSelect: () => void uploadIn(loc, 'photos') }]),
  ];
}
// 名前を変更・移動・ゴミ箱に入れる。sep：直前に区切りを入れる（前に項目があるとき）
export function manageItems(it: Item, sep: boolean): MenuItem[] {
  if (it.protect) return [];
  return [
    { key: 'rename', label: '名前を変更', sep, onSelect: () => void renameItem(it) },
    { key: 'move', label: '移動', onSelect: () => void moveItem(it) },
    { key: 'trash', label: 'ゴミ箱に入れる', danger: true, onSelect: () => void trashItem(it) },
  ];
}
export const folderMenuItems = (loc: Loc, it: Item | null): MenuItem[] => [
  ...createItems(loc),
  ...(it ? manageItems(it, true) : []),
];

// ヘッダの＋：Drive のスコープ根（マイドライブ直下）に作る
export const driveRootItems = () => createItems(async () => ({ kind: 'drive', id: await getRootId() }));
