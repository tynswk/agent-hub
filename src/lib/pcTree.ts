import AsyncStorage from '@react-native-async-storage/async-storage';
import { toast } from '@/components/Toast';
import { apiGet } from '@/lib/api';
import { createStore } from '@/lib/kakeibo';

export type PcFolder = { root: string; path: string };
export type PcPin = PcFolder & { name: string };
export type PcEntry = { name: string; path: string; dir: boolean; size: number; t: number };
export type PcSearchEntry = PcEntry & { root: string; rootName: string };
export type PcSearchResult = { entries: PcSearchEntry[]; truncated: boolean };
export const pcKey = ({ root, path }: PcFolder) => JSON.stringify([root, path]);
export const fileLocation = createStore({ place: 'google' as 'google' | 'pc' | 'offline' });
export const pcTree = createStore({ open: [] as PcFolder[], pins: [] as PcPin[], target: null as PcFolder | null });

export async function searchPcFiles(
  q: string,
  scope?: { root: string; path?: string } | null,
  signal?: AbortSignal,
): Promise<PcSearchResult> {
  const params = new URLSearchParams({ q });
  if (scope?.root) {
    params.set('root', scope.root);
    if (scope.path) params.set('path', scope.path);
  }
  return apiGet<PcSearchResult>(`/api/files/search?${params.toString()}`, { signal });
}

export const rootsQuery = {
  queryKey: ['pcFiles', 'roots'],
  queryFn: async () => (await apiGet<{ roots: { id: string; name: string }[] }>('/api/files/roots')).roots,
  retry: false,
  networkMode: 'always' as const,
};

export function childrenQuery({ root, path }: PcFolder) {
  return {
    queryKey: ['pcFiles', 'list', root, path],
    queryFn: async () => {
      const params = `root=${encodeURIComponent(root)}&path=${encodeURIComponent(path)}`;
      return (await apiGet<{ entries: PcEntry[] }>(`/api/files/list?${params}`)).entries;
    },
    retry: false,
    networkMode: 'always' as const,
  };
}

export function togglePcFolder(folder: PcFolder) {
  const { open } = pcTree.get();
  const key = pcKey(folder);
  if (open.some((f) => pcKey(f) === key)) {
    pcTree.set({ open: open.filter((f) => f.root !== folder.root ||
      (folder.path !== '' && f.path !== folder.path && !f.path.startsWith(folder.path + '/'))) });
  } else {
    pcTree.set({ open: [...open, folder] });
  }
}

const PINS_KEY = 'agenthub.pcFolderPins';
let init: Promise<void> | undefined;
let write = Promise.resolve();

export function initPcPins() {
  return init ??= AsyncStorage.getItem(PINS_KEY).then((raw) => {
    const values: unknown = raw && JSON.parse(raw);
    if (Array.isArray(values)) pcTree.set({ pins: values.filter((p) =>
      p && typeof p.root === 'string' && typeof p.path === 'string' && typeof p.name === 'string') });
  }).catch(() => toast('ピン留めを読み込めませんでした'));
}

export async function togglePcPin(pin: PcPin) {
  await initPcPins();
  const { pins } = pcTree.get();
  const key = pcKey(pin);
  const exists = pins.some((p) => pcKey(p) === key);
  const next = exists ? pins.filter((p) => pcKey(p) !== key) : [...pins, pin];
  pcTree.set({ pins: next });
  write = write.then(() => AsyncStorage.setItem(PINS_KEY, JSON.stringify(next)))
    .catch(() => toast('ピン留めを保存できませんでした'));
}
