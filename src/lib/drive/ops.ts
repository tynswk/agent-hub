// ファイルの作成・アップロード・改名・移動・ゴミ箱（Google Drive と自宅PC）。
// 一覧の長押しメニュー（FileMenu / TreeList / PcTreeList）とヘッダの＋から呼ぶ。名前入力・移動先・確認は FileOpsHost のシート。
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import type { MenuItem } from '@/components/GlassMenu';
import { toast } from '@/components/Toast';
import { ApiError } from '@/lib/api';
import {
  DriveError, createFile, createFolder, getRootId, mimeFromName, moveFile, renameFile, trashFile,
  untrashFile, uploadFile,
} from '@/lib/drive/api';
import { loadKids, loadRecent } from '@/lib/drive/data';
import {
  type Item, type Loc, type Picked, isDir, itemName, locKey, movable, parentLoc, parentPath, topLevel,
} from '@/lib/drive/items';
import { clearSel, selStore, toggleSel, withSelection } from '@/lib/drive/select';
import { createStore } from '@/lib/kakeibo';
import {
  pcCreate, pcMkdir, pcMove, pcRename, pcTrash, pcUpload, refreshPcFolder,
} from '@/lib/pcFiles';
import { pcTree } from '@/lib/pcTree';

// 選んだ時点で場所が決まるもの（ヘッダの＋は Drive のルート ID をその場で引く）
export type LocSrc = Loc | (() => Promise<Loc>);
const resolveLoc = (src: LocSrc) => (typeof src === 'function' ? src() : Promise.resolve(src));
/* ===== シートの状態（FileOpsHost が描く） ===== */
export type Sheet =
  | { kind: 'name'; title: string; initial: string; base: number; resolve: (v: string | null) => void }
  | { kind: 'trash'; title: string; resolve: (ok: boolean) => void }
  | { kind: 'folder'; items: Item[]; resolve: (d: Loc | null) => void };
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
    toast(`選べませんでした（${e instanceof Error ? e.message.slice(0, 120) : String(e)}）`);
    return [];
  }
}

export async function uploadIn(src: LocSrc, from: 'files' | 'photos') {
  const picked = await pick(from);
  if (picked.length) await uploadFiles(src, picked);
}

// folders：フォルダごと落としたときの階層一覧（空のフォルダも作るため、ファイルとは別に受け取る）
export async function uploadFiles(src: LocSrc, picked: Picked[], folders: string[][] = []) {
  let loc: Loc;
  try {
    loc = await resolveLoc(src);
  } catch (e) {
    return fail(e, 'アップロードできませんでした');
  }
  // 同じ階層は1回だけ作る。PC は同名だと番号が付くので、作った結果の場所を使い回す
  const made = new Map<string, Promise<Loc>>();
  const folderFor = (dirs: string[]): Promise<Loc> => {
    if (!dirs.length) return Promise.resolve(loc);
    const key = JSON.stringify(dirs);
    let p = made.get(key);
    if (!p) {
      const name = dirs[dirs.length - 1];
      p = folderFor(dirs.slice(0, -1)).then(async (up): Promise<Loc> =>
        up.kind === 'drive'
          ? { kind: 'drive', id: (await createFolder(up.id, name)).id }
          : { kind: 'pc', root: up.root, path: (await pcMkdir(up.root, up.path, name)).path });
      made.set(key, p);
    }
    return p;
  };
  let done = 0;
  let bad = 0;
  let lastError: unknown;
  for (const dirs of folders) {
    try {
      await folderFor(dirs);
    } catch (e) {
      lastError = e;
      // 中のファイルも失敗として数えるので、空のフォルダだけここで数える
      if (!picked.some((p) => dirs.every((d, i) => p.dirs?.[i] === d))) bad++;
    }
  }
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
      const to = await folderFor(p.dirs ?? []);
      if (to.kind === 'drive') await uploadFile(to.id, p.src, p.name, p.mime, onProgress);
      else await pcUpload(to.root, to.path, p.src, p.name, onProgress);
      done++;
    } catch (e) {
      console.warn('upload', p.name, e);
      lastError = e;
      bad++;
    }
  }
  void refresh(loc);
  if (bad) {
    const why = lastError instanceof Error ? lastError.message.slice(0, 120) : '';
    toast(`${bad} 件をアップロードできませんでした（${failText(lastError, why || '通信エラー')}）`);
  }
  else if (done) toast(done === 1 ? 'アップロードしました' : `${done} 件をアップロードしました`);
  else if (folders.length) toast('フォルダを作成しました');
}

/* ===== 改名・移動・ゴミ箱 ===== */
export async function renameItem(it: Item) {
  const old = itemName(it);
  const name = (await promptName('名前を変更', old, isDir(it)))?.trim();
  if (!name || name === old) return;
  try {
    if (it.kind === 'drive') {
      await renameFile(it.f.id, name);
      void refresh(parentLoc(it));
    } else {
      await pcRename(it.root, it.path, name);
      if (it.dir) closePcUnder(it.root, it.path);
      void refresh(parentLoc(it));
    }
    clearSel();
    toast('名前を変更しました');
  } catch (e) {
    fail(e, '名前を変更できませんでした');
  }
}

export async function moveItems(items: Item[]) {
  const dest = await ask<Loc | null>((resolve) => ({ kind: 'folder', items, resolve }));
  if (dest) await moveTo(items, dest);
}

// 移動の本体（移動先シートとドラッグの両方から呼ぶ）。終わったら「元に戻す」を出す
export async function moveTo(list: Item[], dest: Loc) {
  const items = movable(list, dest);
  if (!items.length) return;
  clearSel();
  if (items.length > 1) toast(`${items.length} 件を移動中`);
  const touched = new Map<string, Loc>([[locKey(dest), dest]]);
  const undo: (() => Promise<unknown>)[] = [];
  let done = 0;
  let lastError: unknown;
  for (const it of items) {
    const from = parentLoc(it);
    try {
      if (it.kind === 'drive' && dest.kind === 'drive') {
        await moveFile(it.f.id, it.f.parents[0], dest.id);
        if (from?.kind === 'drive') undo.push(() => moveFile(it.f.id, dest.id, from.id));
      } else if (it.kind === 'pc' && dest.kind === 'pc') {
        const now = await pcMove(it.root, it.path, dest.root, dest.path);
        if (it.dir) closePcUnder(it.root, it.path);
        undo.push(async () => {
          await pcMove(dest.root, now.path, it.root, parentPath(it.path));
          if (it.dir) closePcUnder(dest.root, now.path);
        });
      }
      if (from) touched.set(locKey(from), from);
      done++;
    } catch (e) {
      console.warn('move', itemName(it), e);
      lastError = e;
    }
  }
  const locs = [...touched.values()];
  void refresh(...locs);
  const back = undo.length === done && done > 0
    ? {
        label: '元に戻す',
        onPress: () => void (async () => {
          const res = await Promise.allSettled(undo.map((f) => f()));
          void refresh(...locs);
          const ng = res.find((r) => r.status === 'rejected');
          if (ng) fail(ng.reason, '元に戻せませんでした');
          else toast('元に戻しました');
        })(),
      }
    : undefined;
  const bad = items.length - done;
  if (bad) {
    const why = failText(lastError, '移動できませんでした');
    toast(items.length === 1 ? why : `${done} 件を移動、${bad} 件は失敗（${why}）`, back);
  } else toast(done === 1 ? '移動しました' : `${done} 件を移動しました`, back);
}

export async function trashItems(list: Item[]) {
  const items = topLevel(list).filter((it) => !it.protect);
  if (!items.length) return;
  const title = items.length === 1 ? `「${itemName(items[0])}」をゴミ箱に入れる` : `${items.length} 件をゴミ箱に入れる`;
  if (!(await ask<boolean>((resolve) => ({ kind: 'trash', title, resolve })))) return;
  clearSel();
  const touched = new Map<string, Loc>();
  const undo: string[] = [];
  let done = 0;
  let lastError: unknown;
  for (const it of items) {
    try {
      if (it.kind === 'drive') {
        await trashFile(it.f.id);
        undo.push(it.f.id);
      } else {
        await pcTrash(it.root, it.path);
        if (it.dir) closePcUnder(it.root, it.path);
      }
      const from = parentLoc(it);
      if (from) touched.set(locKey(from), from);
      done++;
    } catch (e) {
      console.warn('trash', itemName(it), e);
      lastError = e;
    }
  }
  const locs = [...touched.values()];
  void refresh(...locs);
  const back = undo.length
    ? {
        label: '元に戻す',
        onPress: () => {
          Promise.all(undo.map((id) => untrashFile(id)))
            .catch((e) => fail(e, '元に戻せませんでした'))
            .finally(() => void refresh(...locs));
        },
      }
    : undefined;
  const bad = items.length - done;
  if (bad) {
    const why = failText(lastError, 'ゴミ箱に入れられませんでした');
    toast(items.length === 1 ? why : `${done} 件をゴミ箱へ、${bad} 件は失敗（${why}）`, back);
  } else toast(done === 1 ? 'ゴミ箱に入れました' : `${done} 件をゴミ箱に入れました`, back);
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
// 選択・名前を変更・移動・ゴミ箱に入れる。sep：直前に区切りを入れる（前に項目があるとき）
// 選択に入っている行で開いたときは、選択全体への操作になる
export function manageItems(it: Item, sep: boolean): MenuItem[] {
  if (it.protect) return [];
  const items = withSelection(it);
  return [
    ...(selStore.get().on ? [] : [{ key: 'select', label: '選択', sep, onSelect: () => toggleSel(it) }]),
    ...(items.length > 1 ? [] : [{ key: 'rename', label: '名前を変更', onSelect: () => void renameItem(it) }]),
    { key: 'move', label: '移動', onSelect: () => void moveItems(items) },
    { key: 'trash', label: 'ゴミ箱に入れる', danger: true, onSelect: () => void trashItems(items) },
  ];
}
export const folderMenuItems = (loc: Loc, it: Item | null): MenuItem[] => [
  ...createItems(loc),
  ...(it ? manageItems(it, true) : []),
];

// ヘッダの＋：Drive のスコープ根（マイドライブ直下）に作る
export const driveRootItems = () => createItems(async () => ({ kind: 'drive', id: await getRootId() }));
