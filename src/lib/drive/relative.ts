import * as FS from 'expo-file-system/legacy';
import { Alert } from 'react-native';
import { type DFile, contentUrl, listChildren, getMeta } from './api';
import { accessToken, forceRefresh } from './auth';
import { bodyPath, ensureDir, registerBody, jget, jset } from './cache';
import { localBody } from './offline';

import { digestStringAsync, CryptoDigestAlgorithm } from 'expo-crypto';

// Preapproved local app builds can load their model data without asking on every switch.
// Any other HTML needs a grant per file; traversal out of its directory is rejected.
const trusted = new Set([
  '6bd9d746a2e63ae0bdaf1ca52f0a37ed2e870f958ef291befab6b5535d37113b',
  '1ee5ea48700497249394564b38f9928831cdcd14849eeabd3e658f77d76bbe96',
  'f0264ce1a35549a5194c745073478d363966c280de51c1364de25cd191dc3fd2',
]);

export function assetPath(raw: string) {
  const value = decodeURIComponent(raw);
  if (/[:\\\x00-\x1f\x7f]/.test(value) || value.startsWith('/')) throw Error('無効な相対パス');
  const parts = value.split('/').filter(s => s && s !== '.');
  if (!parts.length) throw Error('ファイル名が必要です');
  return parts;
}
function confirmRead(doc: DFile, path: string) {
  return new Promise<boolean>(resolve => Alert.alert('関連ファイルの読み込み', doc.name + ' から ' + path + ' を読み取りますか？', [
    { text: 'キャンセル', style: 'cancel', onPress: () => resolve(false) },
    { text: '読み込む', onPress: () => resolve(true) },
  ], { cancelable: false }));
}
type Resource = { uri: string; size: number; type: string; handle: number };
type Reply = (id: number, data: object) => void;
export function relativeSession(doc: DFile, html: string, reply: Reply) {
  const resources = new Map<number, Resource>();
  const byPath = new Map<string, Resource>();
  let disposed = false;
  let active: ReturnType<typeof FS.createDownloadResumable> | null = null;
  let digest: Promise<string> | undefined;
  let queue = Promise.resolve();
  async function open(raw: string, request: number) {
    const parts = assetPath(raw);
    const path = parts.join('/');
    const previous = byPath.get(path);
    if (previous && (await FS.getInfoAsync(previous.uri)).exists) return previous;
    const name = parts[parts.length - 1];
    const model = /^[a-z0-9_]+\.pt$/.test(name) && (path === name || path === '../runs/' + name);
    if (model) digest ??= digestStringAsync(CryptoDigestAlgorithm.SHA256, html);
    const approved = model && trusted.has(await digest!);
    if (!approved) {
      if (parts.includes('..') || parts.some(p => p.startsWith('.'))) throw Error('フォルダ外は読み取れません');
      if (!await confirmRead(doc, path) || disposed) throw Error('読み込みを中止しました');
    }
    const key = 'dv_relative:' + doc.id + ':' + path;
    const prior = approved ? await jget<DFile>(key) : undefined;
    let cached = prior ? await localBody(prior.id) : undefined;
    let target: DFile;
    if (prior && cached) {
      target = prior;
    } else {
      let parent = doc.parents?.[0] || (await getMeta(doc.id)).parents[0];
      if (!parent) throw Error('フォルダを確認できません');
      for (const component of parts.slice(0,-1)) {
        if (component === '..' && approved) {
          parent = (await getMeta(parent)).parents[0];
          if (!parent) throw Error('親フォルダがありません');
          continue;
        }
        const matches = (await listChildren(parent)).folders.filter(f => f.name === component);
        if (matches.length !== 1) throw Error('フォルダを特定できません');
        parent = matches[0].id;
      }
      const candidates = (await listChildren(parent)).files.filter(f => f.name === name);
      if (candidates.length !== 1 || candidates[0].mimeType.startsWith('application/vnd.google-apps.')) throw Error('ファイルを特定できません');
      target = candidates[0];
      if (approved) await jset(key,target);
      cached = await localBody(target.id);
    }
    let uri = cached?.path;
    if (!cached || (!approved && !cached.offline && target.version !== cached.version)) {
      await ensureDir();
      const tmp = bodyPath(target.id, 'asset-' + Date.now() + '-' + Math.random().toString(36).slice(2));
      const run = async (token: string) => {
        if (disposed) throw Error('中止');
        active = FS.createDownloadResumable(contentUrl(target.id), tmp, { headers:{Authorization:'Bearer ' + token} }, p => {
          if (!disposed) reply(request, {transferred:p.totalBytesWritten,size:p.totalBytesExpectedToWrite > 0 ? p.totalBytesExpectedToWrite : target.size});
        });
        try { return await active.downloadAsync(); } finally { active = null; }
      };
      try {
        let r = await run(await accessToken());
        if (r?.status === 401) {
          await FS.deleteAsync(tmp,{idempotent:true});
          r = await run(await forceRefresh());
        }
        if (disposed || !r || r.status !== 200) throw Error('Driveから取得できません');
        const stat = await FS.getInfoAsync(tmp);
        if (!stat.exists || (target.size != null && stat.size !== target.size)) throw Error('受信サイズが一致しません');
        uri = tmp;
        await registerBody(target.id, target.version || '', uri, Infinity);
      } catch (e) {
        await FS.deleteAsync(tmp,{idempotent:true}).catch(() => undefined);
        throw e;
      }
    }
    if (!uri || disposed) throw Error('ファイルがありません');
    const stat = await FS.getInfoAsync(uri);
    if (!stat.exists) throw Error('保存を確認できません');
    const resource = {uri,size:stat.size,type:target.mimeType,handle:resources.size+1};
    resources.set(resource.handle, resource);
    byPath.set(path,resource);
    return resource;
  }
  async function receive(data: string) {
    let msg;
    try { msg=JSON.parse(data); } catch { return; }
    if (disposed || msg?.channel !== 'relative-v1' || !Number.isSafeInteger(msg.id)) return;
    try {
      if (msg.op === 'open' && typeof msg.path === 'string') {
        const item = queue.then(async () => {
          if (disposed) throw Error('中止');
          return open(msg.path,msg.id);
        });
        queue = item.then(() => undefined, () => undefined);
        const {handle,size,type}=await item;
        if (!disposed) reply(msg.id,{handle,size,type});
      } else if (msg.op === 'read') {
        const item = resources.get(msg.handle);
        const {offset,count} = msg;
        if (!item || !Number.isSafeInteger(offset) || !Number.isSafeInteger(count) || offset < 0 || count <= 0 || count > 524288 || offset+count > item.size) throw Error('範囲が無効です');
        const base64 = await FS.readAsStringAsync(item.uri,{encoding:FS.EncodingType.Base64,position:offset,length:count});
        if (!disposed) reply(msg.id,{base64});
      }
    } catch {
      if (!disposed) reply(msg.id,{error:'関連ファイルを開けません。Driveの接続と保存場所を確認してください。'});
    }
  }
  return { receive, dispose() {disposed=true;void active?.cancelAsync().catch(()=>undefined);resources.clear();byPath.clear();} };
}
