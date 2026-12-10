import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { queryClient } from '@/lib/queryClient';

const STORAGE_KEY = 'hub_device_key';
const API_BASE = (process.env.EXPO_PUBLIC_API_BASE ?? '').replace(/\/$/, '');

export type HubAuthStatus = 'loading' | 'ready' | 'locked';

export type HubDevice = {
  id: string;
  name: string;
  local?: boolean;
};

export type HubAuthState = {
  status: HubAuthStatus;
  device: HubDevice | null;
};

let cachedKey: string | null = null;
let state: HubAuthState = { status: 'loading', device: null };
const listeners = new Set<() => void>();

function setState(next: HubAuthState) {
  if (
    state.status === next.status &&
    state.device?.id === next.device?.id &&
    state.device?.name === next.device?.name &&
    state.device?.local === next.device?.local
  ) {
    return;
  }
  state = next;
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function getSnapshot() {
  return state;
}

export function useHubAuth(): HubAuthState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function getHubAuthHeaders(): Record<string, string> {
  if (Platform.OS === 'web') return {};
  return cachedKey ? { Authorization: `Bearer ${cachedKey}` } : {};
}

export function notifyHubUnauthorized(): void {
  setState({ status: 'locked', device: null });
}

type MeResponse = {
  authenticated?: boolean;
  local?: boolean;
  device?: { id: string; name: string };
};

async function probeMe(headers?: Record<string, string>): Promise<{ status: number; data: MeResponse | null }> {
  const r = await fetch(`${API_BASE}/api/auth/me`, {
    headers,
    credentials: 'same-origin',
  });
  let data: MeResponse | null = null;
  try {
    data = (await r.json()) as MeResponse;
  } catch {
    // 非 JSON 応答（旧ホスト等）
  }
  return { status: r.status, data };
}

export async function initHubAuth(): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      const { status, data } = await probeMe();
      if (status === 401 || data?.authenticated === false) {
        setState({ status: 'locked', device: null });
      } else {
        setState({
          status: 'ready',
          device: data?.device ? { ...data.device, local: !!data.local } : null,
        });
      }
    } catch {
      setState({ status: 'ready', device: null });
    }
    return;
  }

  try {
    cachedKey = (await SecureStore.getItemAsync(STORAGE_KEY))?.trim() || null;
  } catch {
    cachedKey = null;
  }

  if (cachedKey) {
    // オフライン起動を止めないため、鍵が保存済みなら即表示して裏で有効性だけ確認する。
    setState({ status: 'ready', device: null });
    try {
      const { status, data } = await probeMe({ Authorization: `Bearer ${cachedKey}` });
      if (status === 401 || data?.authenticated === false) {
        setState({ status: 'locked', device: null });
      } else if (data?.device) {
        setState({ status: 'ready', device: { ...data.device, local: !!data.local } });
      }
    } catch {
      // オフライン・到達不能時は現状維持
    }
    return;
  }

  try {
    const { status, data } = await probeMe();
    if (status === 401 || data?.authenticated === false) {
      setState({ status: 'locked', device: null });
    } else {
      setState({
        status: 'ready',
        device: data?.device ? { ...data.device, local: !!data.local } : null,
      });
    }
  } catch {
    setState({ status: 'ready', device: null });
  }
}

export async function loginWithHubKey(rawKey: string): Promise<HubDevice> {
  const key = rawKey.trim();
  if (!key) {
    throw new Error('接続鍵を入力してください');
  }

  if (Platform.OS === 'web') {
    const r = await fetch(`${API_BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ key }),
    });
    let data: { ok?: boolean; message?: string; device?: { id: string; name: string } } = {};
    try {
      data = await r.json();
    } catch {
      // JSON でない
    }
    if (!r.ok || !data.ok || !data.device) {
      throw new Error(data.message || `ログインに失敗しました（HTTP ${r.status}）`);
    }
    const dev: HubDevice = { id: data.device.id, name: data.device.name, local: false };
    setState({ status: 'ready', device: dev });
    void queryClient.invalidateQueries();
    return dev;
  }

  const { status, data } = await probeMe({ Authorization: `Bearer ${key}` });
  if (status === 429) {
    throw new Error('試行回数が多すぎます。少し待ってから再試行してください');
  }
  if (status !== 200 || !data?.authenticated || !data.device) {
    throw new Error('鍵が正しくありません');
  }
  await SecureStore.setItemAsync(STORAGE_KEY, key);
  cachedKey = key;
  const dev: HubDevice = { id: data.device.id, name: data.device.name, local: !!data.local };
  setState({ status: 'ready', device: dev });
  void queryClient.invalidateQueries();
  return dev;
}

export async function logoutHub(): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      await fetch(`${API_BASE}/api/auth/logout`, {
        method: 'POST',
        credentials: 'same-origin',
      });
    } catch {
      // ネットワーク失敗時もローカル状態はロックへ戻す
    }
  } else {
    try {
      await SecureStore.deleteItemAsync(STORAGE_KEY);
    } catch {
      // 無視
    }
    cachedKey = null;
  }
  queryClient.clear();
  setState({ status: 'locked', device: null });
}
