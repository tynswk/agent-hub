// Drive API（drive-viewer の drive.js の移植）。401 は一度だけ更新して再試行する。祖先フォルダのキャッシュ（ADR-0016）もここ。
import * as FileSystem from 'expo-file-system/legacy';
import { accessToken, forceRefresh } from '@/lib/drive/auth';
import { bodyPath, ensureDir, jget, jset, registerBody } from '@/lib/drive/cache';

const API = 'https://www.googleapis.com/drive/v3/';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/';
export const FOLDER = 'application/vnd.google-apps.folder';
const FIELDS = 'id,name,mimeType,modifiedTime,size,version,parents';
export const EXCLUDE = new Set(['.git', 'node_modules', '__pycache__']);
const TTL = 12 * 3600e3; // フォルダ情報の有効期間（移動・改名に追従するため）

export type DFile = {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  t: number;
  size?: number;
  version?: string;
  parents: string[];
  path?: string;
};
type Raw = Partial<Omit<DFile, 'size' | 'parents'>> & { id: string; name: string; size?: string; parents?: string[] };

export class DriveError extends Error {
  status: number;
  constructor(msg: string, status: number) {
    super(msg);
    this.status = status;
  }
}

/* ===== 低レベル ===== */
const doFetch = (url: string, init: RequestInit) => {
  if (process.env.EXPO_PUBLIC_DRIVE_MOCK === '1') return (require('@/lib/drive/mock') as typeof import('@/lib/drive/mock')).mockFetch(url, init);
  return fetch(url, init);
};

export async function call(url: string, init: RequestInit = {}): Promise<Response> {
  const go = (t: string) =>
    doFetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: 'Bearer ' + t } });
  let r = await go(await accessToken());
  if (r.status === 401) r = await go(await forceRefresh());
  return r;
}
function check(r: Response, what: string) {
  if (r.ok) return r;
  throw new DriveError(`Drive ${r.status} ${what}`, r.status);
}
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  return (await check(await call(API + path, init), path.split('?')[0])).json() as Promise<T>;
}

export function norm(raw: Raw): DFile {
  return {
    id: raw.id,
    name: raw.name,
    mimeType: raw.mimeType || '',
    modifiedTime: raw.modifiedTime ?? '',
    t: Date.parse(raw.modifiedTime ?? ''),
    size: raw.size != null ? Number(raw.size) : undefined,
    version: raw.version,
    parents: raw.parents || [],
  };
}

// 一覧の行から id で引けるように
export const reg = new Map<string, DFile>();

/* ===== フォルダのキャッシュ（id -> {name, parents, at}） ===== */
type Dir = { name: string; parents: string[]; at: number };
const dirs = new Map<string, Dir>();
let rootId = '';
let pathIds: Record<string, { id: string; at: number }> = {};
let loaded: Promise<void> | null = null;
export function loadCaches() {
  loaded ??= (async () => {
    const d = await jget<[string, Dir][]>('dv_dirs');
    d?.forEach(([k, v]) => dirs.set(k, v));
    rootId = (await jget<string>('dv_root')) ?? '';
    pathIds = (await jget<typeof pathIds>('dv_paths')) ?? {};
  })();
  return loaded;
}
export function resetCaches() {
  dirs.clear();
  rootId = '';
  pathIds = {};
  reg.clear();
  loaded = null;
}
let saveTimer: ReturnType<typeof setTimeout> | undefined;
function saveDirs() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void jset('dv_dirs', [...dirs]), 500);
}
const fresh = (e?: Dir) => !!e && Date.now() - e.at < TTL;
function setDir(id: string, name: string, parents: string[]) {
  dirs.set(id, { name, parents, at: Date.now() });
  saveDirs();
}

export async function getRootId() {
  await loadCaches();
  if (!rootId) {
    rootId = (await api<{ id: string }>('files/root?fields=id')).id;
    await jset('dv_root', rootId);
  }
  return rootId;
}

async function ensureDirs(ids: string[]) {
  const need = [...new Set(ids)].filter((id) => id && !fresh(dirs.get(id)));
  await Promise.all(
    need.map(async (id) => {
      try {
        const d = await api<{ name: string; parents?: string[] }>(`files/${id}?fields=id,name,parents`);
        setDir(id, d.name, d.parents || []);
      } catch (e) {
        const st = (e as DriveError).status;
        if (st === 403 || st === 404) setDir(id, '?', []);
        else throw e;
      }
    }),
  );
}
async function resolveAncestors(fs: DFile[]) {
  let frontier = fs.flatMap((f) => f.parents);
  for (let i = 0; i < 40 && frontier.length; i++) {
    await ensureDirs(frontier);
    frontier = frontier.flatMap((id) => (dirs.get(id)?.parents || []).slice(0, 1));
  }
}
function chainOf(f: DFile) {
  const out: string[] = [];
  let id: string | undefined = f.parents[0];
  while (id && out.length < 40) {
    out.push(id);
    id = dirs.get(id)?.parents[0];
  }
  return out;
}
// 祖先IDの列（親→上）から、範囲からの相対パスを作る
function relPath(chain: string[], scopeId: string | null) {
  const names: string[] = [];
  for (const id of chain) {
    if (id === scopeId || id === rootId) break;
    names.push(dirs.get(id)?.name || '?');
  }
  return names.reverse().join('/');
}
export async function fullPath(f: DFile) {
  await getRootId();
  await resolveAncestors([f]);
  const p = relPath(chainOf(f), null);
  return 'マイドライブ/' + (p ? p + '/' : '') + f.name;
}
// マイドライブからの相対パスの親フォルダ（md の相対リンクの基準）
export async function parentDirs(f: DFile) {
  const p = (await fullPath(f)).split('/');
  return p.slice(1, -1);
}
export async function ancestorIds(f: DFile): Promise<string[]> {
  await getRootId();
  await resolveAncestors([f]);
  return chainOf(f).filter((id) => id !== rootId);
}

/* ===== パス → フォルダID（ピン留め用） ===== */
const qName = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
export async function resolvePath(path: string): Promise<string | null> {
  await loadCaches();
  const hit = pathIds[path];
  if (hit && Date.now() - hit.at < TTL) return hit.id;
  let parent = await getRootId();
  for (const name of path.split('/')) {
    const q = `'${parent}' in parents and name='${qName(name)}' and mimeType='${FOLDER}' and trashed=false`;
    const d = await api<{ files: Raw[] }>('files?' + new URLSearchParams({ q, pageSize: '1', fields: 'files(id,name)' }));
    if (!d.files.length) return null;
    parent = d.files[0].id;
  }
  pathIds[path] = { id: parent, at: Date.now() };
  await jset('dv_paths', pathIds);
  return parent;
}

/* ===== パス → ファイル（md 内の相対リンク・ADR-0019） ===== */
// path はマイドライブからの相対。フォルダを指していたら、その中の README.md を返す
export async function findByPath(path: string): Promise<DFile | null> {
  const parts = path.split('/').filter(Boolean);
  const name = parts.pop();
  const dir = parts.length ? await resolvePath(parts.join('/')) : await getRootId();
  if (!dir || !name) return null;
  const q = `'${dir}' in parents and name='${qName(name)}' and trashed=false`;
  const d = await api<{ files: Raw[] }>('files?' + new URLSearchParams({ q, pageSize: '1', fields: `files(${FIELDS})` }));
  if (!d.files.length) return null;
  const f = norm(d.files[0]);
  if (f.mimeType !== FOLDER) return f;
  const r = await api<{ files: Raw[] }>(
    'files?' +
      new URLSearchParams({
        q: `'${f.id}' in parents and name='README.md' and trashed=false`,
        pageSize: '1',
        fields: `files(${FIELDS})`,
      }),
  );
  return r.files.length ? norm(r.files[0]) : null;
}

/* ===== 最近（ADR-0016） ===== */
// scopeId が null ならマイドライブ全体。範囲に絞り、除外を捨てた結果を返す
export async function listRecent(scopeId: string | null, { want = 40, maxPages = 5 } = {}): Promise<DFile[]> {
  await getRootId();
  const out: DFile[] = [];
  let tok: string | undefined;
  for (let p = 0; p < maxPages; p++) {
    const params: Record<string, string> = {
      q: `trashed=false and mimeType!='${FOLDER}'`,
      orderBy: 'modifiedTime desc',
      pageSize: '100',
      fields: `nextPageToken,files(${FIELDS})`,
    };
    if (tok) params.pageToken = tok;
    const d = await api<{ files: Raw[]; nextPageToken?: string }>('files?' + new URLSearchParams(params));
    const fs = d.files.map(norm);
    await resolveAncestors(fs);
    for (const f of fs) {
      const c = chainOf(f);
      if (scopeId && !c.includes(scopeId)) continue;
      if (c.some((id) => EXCLUDE.has(dirs.get(id)?.name ?? ''))) continue;
      f.path = relPath(c, scopeId);
      out.push(f);
    }
    tok = d.nextPageToken;
    if (out.length >= want || !tok) break;
  }
  return out;
}

/* ===== ツリー ===== */
const byName = (a: DFile, b: DFile) => a.name.localeCompare(b.name, 'ja');
export type Kids = { folders: DFile[]; files: DFile[] };
// フォルダ直下。フォルダが先（名前順）、ファイルは更新の新しい順。除外名のフォルダは出さない
export async function listChildren(folderId: string): Promise<Kids> {
  await loadCaches();
  const all: DFile[] = [];
  let tok: string | undefined;
  do {
    const params: Record<string, string> = {
      q: `'${folderId}' in parents and trashed=false`,
      pageSize: '1000',
      fields: `nextPageToken,files(${FIELDS})`,
    };
    if (tok) params.pageToken = tok;
    const d = await api<{ files: Raw[]; nextPageToken?: string }>('files?' + new URLSearchParams(params));
    all.push(...d.files.map(norm));
    tok = d.nextPageToken;
  } while (tok);
  const folders = all.filter((f) => f.mimeType === FOLDER && !EXCLUDE.has(f.name)).sort(byName);
  folders.forEach((f) => setDir(f.id, f.name, [folderId]));
  const files = all.filter((f) => f.mimeType !== FOLDER).sort((a, b) => b.t - a.t);
  files.forEach((f) => {
    f.parents = [folderId];
  });
  return { folders, files };
}

/* ===== 検索 ===== */
// Drive API v3 でファイル・フォルダを検索する。スペース区切り AND。fullText=true で本文も対象。
export async function searchDrive(
  query: string,
  scopeId: string | null,
  { fullText = false, signal, maxPages = 2 }: { fullText?: boolean; signal?: AbortSignal; maxPages?: number } = {},
): Promise<DFile[]> {
  const terms = query.trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  await getRootId();
  const conds = terms.map((term) => {
    const esc = qName(term);
    return fullText ? `(name contains '${esc}' or fullText contains '${esc}')` : `name contains '${esc}'`;
  });
  const q = `trashed=false and ${conds.join(' and ')}`;
  const out: DFile[] = [];
  let tok: string | undefined;
  for (let p = 0; p < maxPages; p++) {
    const params: Record<string, string> = {
      q,
      orderBy: 'modifiedTime desc',
      pageSize: '60',
      fields: `nextPageToken,files(${FIELDS})`,
    };
    if (tok) params.pageToken = tok;
    const d = await api<{ files: Raw[]; nextPageToken?: string }>('files?' + new URLSearchParams(params), { signal });
    if (signal?.aborted) return out;
    const fs = d.files.map(norm);
    await resolveAncestors(fs);
    if (signal?.aborted) return out;
    for (const f of fs) {
      const c = chainOf(f);
      if (scopeId && !c.includes(scopeId)) continue;
      if (c.some((id) => EXCLUDE.has(dirs.get(id)?.name ?? ''))) continue;
      if (f.mimeType === FOLDER && EXCLUDE.has(f.name)) continue;
      f.path = relPath(c, scopeId);
      out.push(f);
    }
    tok = d.nextPageToken;
    if (out.length >= 60 || !tok) break;
  }
  return out;
}

/* ===== ファイル ===== */
export async function getMeta(id: string) {
  return norm(await api<Raw>(`files/${id}?fields=${FIELDS}`));
}
export const getVersion = (id: string) =>
  api<{ version: string; modifiedTime: string; size?: string }>(`files/${id}?fields=version,modifiedTime,size`);
type Transfer = (received: number, total: number) => void;

// Keep the same authenticated endpoint and one refresh on 401. XHR exposes
// byte counts without passing partial text through React state.
export async function fetchText(id: string, progress?: Transfer) {
  if (progress && process.env.EXPO_PUBLIC_DRIVE_MOCK !== '1') {
    const request = (token: string) => new Promise<string>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', contentUrl(id));
      xhr.setRequestHeader('Authorization', 'Bearer ' + token);
      xhr.onprogress = (event) => progress(event.loaded, event.lengthComputable ? event.total : 0);
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.responseText);
        else reject(new DriveError('Drive ' + xhr.status + ' media', xhr.status));
      };
      xhr.onerror = xhr.onabort = () => reject(new Error('Drive transfer failed'));
      xhr.send();
    });
    try {
      return await request(await accessToken());
    } catch (err) {
      if (!(err instanceof DriveError) || err.status !== 401) throw err;
      return request(await forceRefresh());
    }
  }
  return (await check(await call(`${API}files/${id}?alt=media`), 'media')).text();
}
// 本文を上書きする。返り値は新しい version など
export async function saveText(id: string, text: string, mimeType?: string) {
  const r = await call(`${UPLOAD}files/${id}?uploadType=media&fields=version,modifiedTime,size`, {
    method: 'PATCH',
    headers: { 'Content-Type': mimeType || 'text/plain;charset=utf-8' },
    body: text,
  });
  return (await check(r, 'upload')).json() as Promise<{ version: string; modifiedTime: string; size?: string }>;
}

export const contentUrl = (id: string) => `${API}files/${id}?alt=media`;

// 画像・動画・音声の読み込み元（認証ヘッダ付き）。残り minLeft を切っていれば新しいトークンにする
export async function authHeaders(minLeft = 0) {
  return { Authorization: 'Bearer ' + (await accessToken(minLeft)) };
}

// PDF などをキャッシュのファイルへ落とす。返り値はローカルの file:// パス
export async function downloadToCache(f: DFile, ext: string, version: string, max?: number): Promise<string> {
  await ensureDir();
  const path = bodyPath(f.id, ext);
  if (process.env.EXPO_PUBLIC_DRIVE_MOCK === '1') {
    await FileSystem.writeAsStringAsync(path, (require('@/lib/drive/mock') as typeof import('@/lib/drive/mock')).mockPdf);
  } else {
    const run = async (t: string) =>
      FileSystem.downloadAsync(contentUrl(f.id), path, { headers: { Authorization: 'Bearer ' + t } });
    let r = await run(await accessToken());
    if (r.status === 401) r = await run(await forceRefresh());
    if (r.status < 200 || r.status >= 300) {
      await FileSystem.deleteAsync(path, { idempotent: true }).catch(() => undefined);
      throw new DriveError(`Drive ${r.status} media`, r.status);
    }
  }
  await registerBody(f.id, version, path, max);
  return path;
}

/* ===== 書き込み：作成・アップロード・改名・移動・ゴミ箱 ===== */
const MIME_BY_EXT: Record<string, string> = {
  md: 'text/markdown', markdown: 'text/markdown', txt: 'text/plain', csv: 'text/csv', json: 'application/json',
  html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', py: 'text/x-python',
  pdf: 'application/pdf', zip: 'application/zip',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', svg: 'image/svg+xml',
  mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/x-m4v', webm: 'video/webm',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', aac: 'audio/aac', flac: 'audio/flac',
};
// 拡張子から MIME を決める（不明なら octet-stream）
export function mimeFromName(name: string) {
  const i = name.lastIndexOf('.');
  return (i > 0 && MIME_BY_EXT[name.slice(i + 1).toLowerCase()]) || 'application/octet-stream';
}
const JSON_HEADERS = { 'Content-Type': 'application/json; charset=UTF-8' };

export async function createFolder(parentId: string, name: string) {
  const r = await call(`${API}files?fields=${FIELDS}`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ name, mimeType: FOLDER, parents: [parentId] }),
  });
  return norm(await (await check(r, 'create')).json());
}
// 空のファイルを作る。mimeType は拡張子から（.md は text/markdown、.txt は text/plain）
export async function createFile(parentId: string, name: string) {
  const r = await call(`${API}files?fields=${FIELDS}`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ name, mimeType: mimeFromName(name), parents: [parentId] }),
  });
  return norm(await (await check(r, 'create')).json());
}
async function patchFile(id: string, query: string, body: object, what: string) {
  const r = await call(`${API}files/${id}?${query}fields=${FIELDS}`, {
    method: 'PATCH',
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
  });
  return norm(await (await check(r, what)).json());
}
export const renameFile = (id: string, name: string) => patchFile(id, '', { name }, 'rename');
// from を省くと今の親を取り直して外す
export async function moveFile(id: string, from: string | undefined, to: string) {
  const removeParents = from ?? (await getMeta(id)).parents.join(',');
  const q = new URLSearchParams({ addParents: to, removeParents }).toString() + '&';
  return patchFile(id, q, {}, 'move');
}
export const trashFile = (id: string) => patchFile(id, '', { trashed: true }, 'trash');
export const untrashFile = (id: string) => patchFile(id, '', { trashed: false }, 'untrash');

export type UploadSource = { uri: string; blob?: Blob; size?: number };
const SMALL = 5 * 1048576;

const xhrPut = (url: string, blob: Blob, mime: string, progress: (r: number) => void) =>
  new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', mime);
    xhr.upload.onprogress = (e) => e.lengthComputable && e.total > 0 && progress(e.loaded / e.total);
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve(xhr.responseText)
        : reject(new DriveError('Drive ' + xhr.status + ' upload', xhr.status));
    xhr.onerror = xhr.onabort = () => reject(new Error('Drive upload failed'));
    xhr.send(blob);
  });

// 5MB 未満の Web は multipart、それ以外は resumable（セッションを開いて本体を PUT）。
// ネイティブは expo-file-system の PUT で進捗が取れる resumable に一本化している。
export async function uploadFile(
  parentId: string,
  src: UploadSource,
  name: string,
  mime: string,
  onProgress?: (ratio: number) => void,
): Promise<DFile> {
  const type = mime || mimeFromName(name);
  const meta = JSON.stringify({ name, parents: [parentId] });
  if (process.env.EXPO_PUBLIC_DRIVE_MOCK === '1') {
    for (let i = 1; i <= 5; i++) {
      await new Promise((r) => setTimeout(r, 120));
      onProgress?.(i / 5);
    }
    const r = await call(`${UPLOAD}files?uploadType=multipart&fields=${FIELDS}`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ name, parents: [parentId], mimeType: type, size: src.size ?? src.blob?.size ?? 0 }),
    });
    return norm(await (await check(r, 'upload')).json());
  }
  const web = !!src.blob;
  const size = src.blob?.size ?? src.size;
  if (web && size != null && size < SMALL) {
    const boundary = 'ahb' + Math.random().toString(36).slice(2);
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${type}\r\n\r\n`,
      src.blob!,
      `\r\n--${boundary}--`,
    ]);
    const r = await call(`${UPLOAD}files?uploadType=multipart&fields=${FIELDS}`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    });
    onProgress?.(1);
    return norm(await (await check(r, 'upload')).json());
  }
  const init = await check(
    await call(`${UPLOAD}files?uploadType=resumable&fields=${FIELDS}`, {
      method: 'POST',
      headers: {
        ...JSON_HEADERS,
        'X-Upload-Content-Type': type,
        ...(size != null ? { 'X-Upload-Content-Length': String(size) } : {}),
      },
      body: meta,
    }),
    'upload',
  );
  const session = init.headers.get('Location');
  if (!session) throw new DriveError('Drive upload session', 0);
  if (web) return norm(JSON.parse(await xhrPut(session, src.blob!, type, (r) => onProgress?.(r))));
  const task = FileSystem.createUploadTask(
    session,
    src.uri,
    {
      httpMethod: 'PUT',
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      headers: { 'Content-Type': type },
    },
    (p) => p.totalBytesExpectedToSend > 0 && onProgress?.(p.totalBytesSent / p.totalBytesExpectedToSend),
  );
  const res = await task.uploadAsync();
  if (!res || res.status < 200 || res.status >= 300) throw new DriveError('Drive upload', res?.status ?? 0);
  return norm(JSON.parse(res.body));
}
