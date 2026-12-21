// 自宅PCの書き込み（Host の /api/files/*）。作成・アップロード・改名・移動・ごみ箱。完全削除はない
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import { API_BASE, ApiError, apiPost } from '@/lib/api';
import { getHubAuthHeaders, notifyHubUnauthorized } from '@/lib/hubAuth';
import { queryClient } from '@/lib/queryClient';

export type PcDest = { path: string; name: string };
export type PcUploadSource = { uri: string; blob?: Blob };

export const pcMkdir = (root: string, path: string, name: string) =>
  apiPost<PcDest>('/api/files/mkdir', { root, path, name });
export const pcCreate = (root: string, path: string, name: string) =>
  apiPost<PcDest>('/api/files/create', { root, path, name });
export const pcRename = (root: string, path: string, name: string) =>
  apiPost<PcDest>('/api/files/rename', { root, path, name });
export const pcMove = (root: string, path: string, toRoot: string, toPath: string) =>
  apiPost<PcDest>('/api/files/move', { root, path, toRoot, toPath });
export const pcTrash = (root: string, path: string) => apiPost<{ ok: boolean }>('/api/files/trash', { root, path });

// 本体は生のバイト列の PUT。途中の割合は onProgress（0〜1）
export async function pcUpload(
  root: string,
  path: string,
  src: PcUploadSource,
  name: string,
  onProgress?: (ratio: number) => void,
): Promise<PcDest & { size: number }> {
  const q = new URLSearchParams({ root, path, name }).toString();
  const url = `${API_BASE}/api/files/upload?${q}`;
  let status = 0;
  let body = '';
  if (Platform.OS === 'web' || src.blob) {
    const blob = src.blob ?? (await (await fetch(src.uri)).blob());
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', url);
      xhr.withCredentials = true;
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.upload.onprogress = (e) => e.lengthComputable && e.total > 0 && onProgress?.(e.loaded / e.total);
      xhr.onload = () => {
        status = xhr.status;
        body = xhr.responseText;
        resolve();
      };
      xhr.onerror = xhr.onabort = () => reject(new ApiError('送信が中断しました', 0));
      xhr.send(blob);
    });
  } else {
    const task = FileSystem.createUploadTask(
      url,
      src.uri,
      {
        httpMethod: 'PUT',
        uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
        headers: { ...getHubAuthHeaders(), 'Content-Type': 'application/octet-stream' },
      },
      (p) => p.totalBytesExpectedToSend > 0 && onProgress?.(p.totalBytesSent / p.totalBytesExpectedToSend),
    );
    const res = await task.uploadAsync();
    if (!res) throw new ApiError('送信が中断しました', 0);
    status = res.status;
    body = res.body;
  }
  if (status < 200 || status >= 300) {
    if (status === 401) notifyHubUnauthorized();
    throw new ApiError(`HTTP ${status}`, status);
  }
  return JSON.parse(body) as PcDest & { size: number };
}

// その場所の子一覧を取り直す
export const refreshPcFolder = (root: string, path: string) =>
  queryClient.invalidateQueries({ queryKey: ['pcFiles', 'list', root, path] });
