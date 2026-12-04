// ファイル単位のオフライン保存（ADR-0029）。保存庫は documentDirectory（OSに消されない）、索引は dv_offline。
// 読み込み口 localBody は保存庫→本文キャッシュの順に探す。ネイティブ専用（Web では何もしない）。
import NetInfo from '@react-native-community/netinfo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { toast } from '@/components/Toast';
import { type DFile, DriveError, contentUrl, getVersion } from '@/lib/drive/api';
import { accessToken, forceRefresh } from '@/lib/drive/auth';
import { dk, getBody, jget, jset } from '@/lib/drive/cache';
import { kindOf } from '@/lib/drive/util';

export type OfflineRec = {
  id: string;
  version: string;
  bytes: number;
  at: number;
  path: string;
  name: string;
  mimeType: string;
  t?: number; // Drive 上の更新時刻（ms）。一覧から開いたときの表示用
};
type Job = { id: string; name: string; mimeType: string; size?: number; user: boolean };
type State = { list: OfflineRec[]; progress: Record<string, number>; online: boolean };

const ENABLED = Platform.OS !== 'web';
const MOCK = process.env.EXPO_PUBLIC_DRIVE_MOCK === '1';
const DIR = (FileSystem.documentDirectory ?? '') + 'drive/offline/';
const K_IDX = 'dv_offline';
const K_QUEUE = 'dv_offline_q';

/* ===== 状態（行ごとに必要な部分だけ購読できる小さなストア） ===== */
let state: State = { list: [], progress: {}, online: true };
const subs = new Set<() => void>();
function setState(p: Partial<State>) {
  state = { ...state, ...p };
  subs.forEach((f) => f());
}
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};
export const offlineStore = {
  get: () => state,
  useStore: () => useSyncExternalStore(subscribe, () => state),
};

// 行の状態を短い文字列に畳む。同じ文字列なら行は再描画されない（進捗は0.05刻み）
function rowCode(id: string) {
  const p = state.progress[id];
  const pc = p == null ? '' : String(Math.round(p * 20) / 20);
  if (state.list.some((r) => r.id === id)) return 's' + pc;
  if (p != null) return 'p' + pc;
  return state.online ? '-' : 'x';
}
export type RowOffline = { saved: boolean; progress: number | null; dim: boolean };
export function useOfflineRow(id: string): RowOffline {
  const code = useSyncExternalStore(subscribe, () => rowCode(id));
  const saved = code[0] === 's';
  const rest = code.slice(1);
  return {
    saved,
    progress: (code[0] === 's' || code[0] === 'p') && rest !== '' ? Number(rest) : null,
    dim: code === 'x',
  };
}
export const useIsSaved = (id: string) => useOfflineRow(id).saved;

const nameOf = (p: string) => p.slice(p.lastIndexOf('/') + 1);
// 端末のコンテナの場所はアプリ更新で変わりうるので、索引の絶対パスは使わず保存庫＋ファイル名で組み直す
export const pathOf = (r: OfflineRec) => DIR + nameOf(r.path);

/* ===== 索引 ===== */
let loading: Promise<void> | null = null;
let queue: Job[] = [];
function loadIndex() {
  if (!ENABLED) return Promise.resolve();
  loading ??= (async () => {
    const list = (await jget<OfflineRec[]>(K_IDX)) ?? [];
    queue = (await jget<Job[]>(K_QUEUE)) ?? [];
    const progress: Record<string, number> = {};
    queue.forEach((j) => {
      progress[j.id] = 0;
    });
    setState({ list, progress });
  })();
  return loading;
}
const saveIdx = () => jset(K_IDX, state.list);
const saveQueue = () => jset(K_QUEUE, queue);

export const isSaved = (id: string) => state.list.some((r) => r.id === id);
export const offlineList = () => state.list;
export const totalBytes = () => state.list.reduce((a, r) => a + r.bytes, 0);
export const canSave = (f: Pick<DFile, 'mimeType'>) => ENABLED && !(f.mimeType || '').startsWith('application/vnd.google-apps.');

/* ===== 拡張子 ===== */
const MIME_EXT: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/svg+xml': 'svg',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/flac': 'flac',
};
export function extOf(f: Pick<DFile, 'name' | 'mimeType' | 'size'>) {
  const k = kindOf(f);
  // DocViewer が開く種類は本文をそのまま txt として置く（readAsStringAsync で読める）
  if (k === 'md' || k === 'code' || k === 'html') return 'txt';
  const byMime = MIME_EXT[f.mimeType];
  if (byMime) return byMime;
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(f.name);
  return m ? m[1].toLowerCase() : 'bin';
}

/* ===== 読み込み口 ===== */
// 保存庫を先に、無ければ本文キャッシュ。ここでは認証を呼ばない
export async function localBody(id: string): Promise<{ version: string; path: string; offline: boolean } | undefined> {
  if (ENABLED) {
    await loadIndex();
    const rec = state.list.find((r) => r.id === id);
    if (rec) {
      const path = pathOf(rec);
      const info = await FileSystem.getInfoAsync(path).catch(() => null);
      if (info?.exists) return { version: rec.version, path, offline: true };
      setState({ list: state.list.filter((r) => r.id !== id) });
      void saveIdx();
    }
  }
  const c = await getBody(id);
  return c ? { ...c, offline: false } : undefined;
}

// 開いたファイルを取り直したとき、保存済みなら保存庫の本文も入れ替える（テキスト）
export async function putOfflineText(id: string, version: string, text: string) {
  const rec = state.list.find((r) => r.id === id);
  if (!rec) return;
  try {
    const path = pathOf(rec);
    await FileSystem.writeAsStringAsync(path, text);
    const info = await FileSystem.getInfoAsync(path).catch(() => null);
    const bytes = info?.exists && 'size' in info ? info.size : rec.bytes;
    setState({ list: state.list.map((r) => (r.id === id ? { ...r, version, bytes, at: Date.now() } : r)) });
    void saveIdx();
  } catch (e) {
    console.warn('offline text', e);
  }
}

/* ===== ダウンロード ===== */
let active: { id: string; cancel: () => Promise<void> } | null = null;
const cancelled = new Set<string>();
const inflight = new Map<string, Promise<OfflineRec | undefined>>();

function setProgress(id: string, p: number | null) {
  const cur = state.progress[id];
  if (p == null) {
    if (cur == null) return;
    const { [id]: _, ...rest } = state.progress;
    setState({ progress: rest });
    return;
  }
  if (cur != null && Math.round(cur * 20) === Math.round(p * 20)) {
    state.progress[id] = p; // 刻みが同じなら再描画させない
    return;
  }
  setState({ progress: { ...state.progress, [id]: p } });
}

async function download(id: string, tmp: string, size: number | undefined, file: Job) {
  if (MOCK) {
    const mock = require('@/lib/drive/mock') as typeof import('@/lib/drive/mock');
    const k = kindOf(file);
    const text = k === 'pdf' ? mock.mockPdf : await (await mock.mockFetch(contentUrl(id), {})).text();
    await FileSystem.writeAsStringAsync(tmp, text || file.name);
    return true;
  }
  const run = async (token: string) => {
    const task = FileSystem.createDownloadResumable(
      contentUrl(id),
      tmp,
      { headers: { Authorization: 'Bearer ' + token } },
      (p) => {
        const total = p.totalBytesExpectedToWrite > 0 ? p.totalBytesExpectedToWrite : (size ?? 0);
        if (total > 0) setProgress(id, Math.min(0.99, p.totalBytesWritten / total));
      },
    );
    active = { id, cancel: () => task.cancelAsync() };
    try {
      return await task.downloadAsync();
    } finally {
      active = null;
    }
  };
  let r = await run(await accessToken());
  if (r && r.status === 401) r = await run(await forceRefresh());
  if (!r) return false; // 取り消し
  if (r.status < 200 || r.status >= 300) {
    await FileSystem.deleteAsync(tmp, { idempotent: true }).catch(() => undefined);
    throw new DriveError(`Drive ${r.status} media`, r.status);
  }
  return true;
}

// 1件を取り直して保存庫に入れる。同じ id の同時実行は1本にまとめる
function fetchOne(job: Job): Promise<OfflineRec | undefined> {
  const cur = inflight.get(job.id);
  if (cur) return cur;
  const p = (async () => {
    await FileSystem.makeDirectoryAsync(DIR, { intermediates: true }).catch(() => undefined);
    const meta = await getVersion(job.id);
    const f = { name: job.name, mimeType: job.mimeType, size: meta.size != null ? Number(meta.size) : job.size };
    const name = `${job.id}.${extOf(f)}`;
    const tmp = DIR + job.id + '.part';
    const ok = await download(job.id, tmp, f.size, job);
    if (!ok || cancelled.has(job.id)) {
      await FileSystem.deleteAsync(tmp, { idempotent: true }).catch(() => undefined);
      return undefined;
    }
    const dest = DIR + name;
    await FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => undefined);
    await FileSystem.moveAsync({ from: tmp, to: dest });
    const info = await FileSystem.getInfoAsync(dest).catch(() => null);
    const old = state.list.find((r) => r.id === job.id);
    if (old && nameOf(old.path) !== name) {
      await FileSystem.deleteAsync(pathOf(old), { idempotent: true }).catch(() => undefined);
    }
    const rec: OfflineRec = {
      id: job.id,
      version: meta.version,
      bytes: info?.exists && 'size' in info ? info.size : (f.size ?? 0),
      at: Date.now(),
      path: dest,
      name: job.name,
      mimeType: job.mimeType,
      t: Date.parse(meta.modifiedTime),
    };
    setState({ list: [...state.list.filter((r) => r.id !== job.id), rec] });
    await saveIdx();
    return rec;
  })().finally(() => {
    inflight.delete(job.id);
  });
  inflight.set(job.id, p);
  return p;
}

// 通信の失敗（待てば直るもの）か、取れないもの（権限・削除）かを分ける
const hopeless = (e: unknown) =>
  e instanceof DriveError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429;

let pumping = false;
async function pump() {
  if (!ENABLED || pumping) return;
  await loadIndex();
  pumping = true;
  try {
    while (queue.length && state.online) {
      const job = queue[0];
      let stop = false;
      try {
        await fetchOne(job);
      } catch (e) {
        console.warn('offline', e);
        if (hopeless(e)) {
          if (job.user) toast('オフライン保存できませんでした');
        } else {
          stop = true; // 通信の失敗。前面復帰・回線復帰で続きから
        }
      }
      if (stop) {
        setProgress(job.id, 0);
        break;
      }
      queue = queue.filter((j) => j !== job);
      setProgress(job.id, null);
      void saveQueue();
    }
  } finally {
    pumping = false;
  }
}

function enqueue(job: Job) {
  if (queue.some((j) => j.id === job.id)) return;
  queue = [...queue, job];
  setProgress(job.id, 0);
  void saveQueue();
  void pump();
}

/* ===== 公開API ===== */
export async function saveOffline(file: Pick<DFile, 'id' | 'name' | 'mimeType' | 'size'>) {
  if (!canSave(file)) return;
  await loadIndex();
  if (isSaved(file.id) && !queue.some((j) => j.id === file.id)) return;
  enqueue({ id: file.id, name: file.name, mimeType: file.mimeType, size: file.size, user: true });
}

// 開いたファイルが保存済みで版が違うときに、順番待ちを通さず今すぐ取り直す
export async function refreshSavedNow(file: Pick<DFile, 'id' | 'name' | 'mimeType' | 'size'>) {
  const rec = state.list.find((r) => r.id === file.id);
  if (!rec) return undefined;
  const done = await fetchOne({ id: file.id, name: rec.name, mimeType: rec.mimeType, size: file.size, user: false });
  return done ? pathOf(done) : undefined;
}

export async function removeOffline(id: string) {
  await loadIndex();
  cancelled.add(id);
  if (queue.some((j) => j.id === id)) {
    queue = queue.filter((j) => j.id !== id);
    void saveQueue();
  }
  if (active?.id === id) await active.cancel().catch(() => undefined);
  const rec = state.list.find((r) => r.id === id);
  setProgress(id, null);
  setState({ list: state.list.filter((r) => r.id !== id) });
  if (rec) await FileSystem.deleteAsync(pathOf(rec), { idempotent: true }).catch(() => undefined);
  await FileSystem.deleteAsync(DIR + id + '.part', { idempotent: true }).catch(() => undefined);
  await saveIdx();
  // 同じ id の取得がまだ走っていれば終わるまで印を残し、次の保存に影響させない
  void (inflight.get(id) ?? Promise.resolve()).catch(() => undefined).finally(() => cancelled.delete(id));
}
export async function removeAllOffline() {
  for (const r of [...state.list]) await removeOffline(r.id);
}

// ログアウト：保存庫・索引・順番待ちをすべて消す
export async function clearOffline() {
  if (!ENABLED) return;
  loading = null;
  queue = [];
  if (active) await active.cancel().catch(() => undefined);
  setState({ list: [], progress: {} });
  await FileSystem.deleteAsync(DIR, { idempotent: true }).catch(() => undefined);
  await AsyncStorage.multiRemove([dk(K_IDX), dk(K_QUEUE)]).catch(() => undefined);
}

let refreshing = false;
// 保存分の版をまとめて確認し、変わったものだけ取り直す。wifiOnly のときは Wi-Fi 以外では取り直さない
export async function refreshAll({ wifiOnly = false }: { wifiOnly?: boolean } = {}) {
  if (!ENABLED || refreshing) return;
  await loadIndex();
  const net = await NetInfo.fetch();
  if (!net.isConnected || net.isInternetReachable === false) return;
  void pump(); // 中断分（利用者が頼んだ保存）は回線の種類によらず続ける
  if (!state.list.length || (wifiOnly && net.type !== 'wifi')) return;
  refreshing = true;
  try {
    for (const rec of [...state.list]) {
      try {
        const v = await getVersion(rec.id);
        if (v.version !== rec.version) {
          enqueue({ id: rec.id, name: rec.name, mimeType: rec.mimeType, size: v.size != null ? Number(v.size) : undefined, user: false });
        }
      } catch (e) {
        if (!hopeless(e)) break; // 通信できない。次の機会に
      }
    }
  } catch (e) {
    console.warn('refreshAll', e);
  } finally {
    refreshing = false;
  }
}

let started = false;
// 起動時・前面復帰・オフライン→オンラインで refreshAll（Wi-Fi のときだけ）
export function initOffline() {
  if (!ENABLED || started) return;
  started = true;
  void loadIndex().then(() => refreshAll({ wifiOnly: true }));
  AppState.addEventListener('change', (s) => {
    if (s === 'active') void refreshAll({ wifiOnly: true });
  });
  let was: boolean | null = null;
  NetInfo.addEventListener((s) => {
    const online = !!s.isConnected && s.isInternetReachable !== false;
    if (online !== state.online) setState({ online });
    if (online && was === false) void refreshAll({ wifiOnly: true });
    was = online;
  });
}

export const toggleOffline = (f: Pick<DFile, 'id' | 'name' | 'mimeType' | 'size'>, on: boolean) =>
  on ? removeOffline(f.id) : saveOffline(f);
