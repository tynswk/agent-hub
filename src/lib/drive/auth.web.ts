// Web 版の Drive ログイン。expo-secure-store と openAuthSessionAsync（ディープリンクで戻る）は Web で成り立たないため差し替える。
// 方針：agent-hub-host が同じオリジンの /drive/ で配信している drive-viewer（Web 版）とトークンの保存先（localStorage の
// refresh_token / access_token / access_exp）を共有する。ログイン自体は /drive/ のページで行い（Google コンソールの
// リダイレクト URI と Worker の許可オリジンは登録済みのものをそのまま使う）、こちらは保存済みトークンを読んで更新だけする。
// 別オリジン（localhost 等）では Worker に弾かれるので、本番ホストと同一オリジンで配信したときだけ動く。
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createStore } from '@/lib/kakeibo';
import { dk } from './cache';

export const DRIVE_MOCK = process.env.EXPO_PUBLIC_DRIVE_MOCK === '1';
const WORKER = 'https://drive-viewer-auth.tynswk.workers.dev';
const VIEWER_PATH = '/drive/';
const K_REFRESH = 'refresh_token';
const K_ACCESS = 'access_token';
const K_EXP = 'access_exp';
const CACHE_PREFIXES = ['dv_r:', 'dv_k:', 'dv_dirs', 'dv_root', 'dv_paths', 'dv_bodies'];

export const authStore = createStore({ status: 'loading' as 'loading' | 'out' | 'in' });

const ls = {
  get(k: string) {
    try {
      return globalThis.localStorage?.getItem(k) ?? '';
    } catch {
      return '';
    }
  },
  set(k: string, v: string) {
    try {
      globalThis.localStorage?.setItem(k, v);
    } catch {
      // 保存できない環境
    }
  },
  del(k: string) {
    try {
      globalThis.localStorage?.removeItem(k);
    } catch {
      // 保存できない環境
    }
  },
};

let access = '';
let accessExp = 0;

export async function initAuth() {
  if (DRIVE_MOCK) {
    access = 'mock-token';
    accessExp = Date.now() + 3600e3;
    authStore.set({ status: 'in' });
    return;
  }
  access = ls.get(K_ACCESS);
  accessExp = Number(ls.get(K_EXP) || 0);
  authStore.set({ status: ls.get(K_REFRESH) ? 'in' : 'out' });
}

export const isAuthed = () => authStore.get().status === 'in';

function saveAccess(token: string, expiresIn: number) {
  access = token;
  accessExp = Date.now() + (expiresIn - 60) * 1000;
  ls.set(K_ACCESS, access);
  ls.set(K_EXP, String(accessExp));
}

// ログインは同一オリジンの drive-viewer に任せる。戻ってきたら initAuth で拾う。
export async function login(): Promise<boolean> {
  if (DRIVE_MOCK) {
    authStore.set({ status: 'in' });
    return true;
  }
  globalThis.location?.assign(VIEWER_PATH);
  return false;
}

let refreshing: Promise<string> | null = null;
function refresh(): Promise<string> {
  refreshing ??= (async () => {
    if (DRIVE_MOCK) {
      access = 'mock-token-' + Date.now();
      accessExp = Date.now() + 3600e3;
      return access;
    }
    const rt = ls.get(K_REFRESH);
    if (!rt) throw new Error('未ログイン');
    // Web は Origin ヘッダで識別される（X-Client は付けない）
    const r = await fetch(WORKER + '/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: rt }),
    });
    const d = (await r.json()) as { access_token?: string; expires_in?: number };
    if (!d.access_token) throw new Error('更新失敗');
    saveAccess(d.access_token, d.expires_in ?? 3600);
    return access;
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

export async function accessToken(minLeft = 0): Promise<string> {
  if (access && Date.now() + minLeft < accessExp) return access;
  return refresh();
}
export const forceRefresh = () => refresh();
export const tokenLeftMs = () => accessExp - Date.now();

export async function logout() {
  access = '';
  accessExp = 0;
  // drive-viewer と共有しているので、こちらでログアウトすると /drive/ もログアウトになる
  for (const k of [K_REFRESH, K_ACCESS, K_EXP]) ls.del(k);
  const keys = await AsyncStorage.getAllKeys();
  await AsyncStorage.multiRemove(keys.filter((k) => CACHE_PREFIXES.some((p) => k.startsWith(dk(p)))));
  authStore.set({ status: 'out' });
}
