import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { fetch } from 'expo/fetch';
import { kindOf } from '@/lib/drive/util';
import { getHubAuthHeaders, notifyHubUnauthorized } from '@/lib/hubAuth';

export const TEXT_LIMIT = 1024 * 1024;
export const TEXT_LIMIT_MESSAGE = '1 MBを超えるテキストはプレビューできません';

export function previewKind(name: string) {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (/^(png|jpe?g|gif|webp|bmp|tiff?|heic|heif|avif|ico)$/.test(ext)) return 'image';
  if (/^(mp4|m4v|mov|webm|mkv|avi|mpeg|mpg|3gp)$/.test(ext)) return 'video';
  if (/^(m4a|mp3|aac|wav|aiff?|flac|ogg|opus|caf|weba)$/.test(ext)) return 'audio';
  if (/^(cjs|jsx|mts|cts|jsonc|psm1|psd1|cmd|rb|swift|kt|cs|hpp|cc|cxx|ipynb|rst|properties)$/.test(ext)
    || /^(makefile|dockerfile|readme|license)$/i.test(name)) return 'code';
  return kindOf({ name, mimeType: '' });
}

// Windowsの名前を端末のURLやパスとして解釈させず、共有時の拡張子を保つ。
export function cacheName(name: string) {
  const clean = Array.from(name, (ch) => {
    const code = ch.codePointAt(0)!;
    return code < 32 || /[\\/%?#:<>|"*\u007f\u202a-\u202e\u2066-\u2069]/u.test(ch) ? '_' : ch;
  }).join('').trim().replace(/[. ]+$/g, '') || 'file';
  if (new TextEncoder().encode(clean).byteLength <= 255) return clean;
  const suffix = /\.[a-z\d]{1,12}$/i.exec(clean)?.[0] ?? '';
  const stem = suffix ? clean.slice(0, -suffix.length) : clean;
  // 1文字最大4バイト。端末側のファイル名の上限（255バイト）に収める。
  return (Array.from(stem).slice(0, 58).join('') || 'file') + suffix;
}

// 一回の取得に専用ディレクトリを割り当て、同名・同時取得を分離する。
export async function temporaryFile(url: string, name: string, signal: AbortSignal) {
  const directory = new Directory(Paths.cache, 'pc-' + randomUUID());
  directory.create();
  const dispose = () => { if (directory.exists) directory.delete(); };
  try {
    const file = await File.downloadFileAsync(url, new File(directory, cacheName(name)), {
      signal,
      headers: getHubAuthHeaders(),
    });
    return { file, dispose };
  } catch (e) {
    dispose();
    throw e;
  }
}

export async function readPcText(url: string, signal: AbortSignal) {
  // 一覧取得後の書き換えもあるため、Range と実際に受け取ったバイト数の両方を確認する。
  const response = await fetch(url, {
    headers: { Range: `bytes=0-${TEXT_LIMIT}`, ...getHubAuthHeaders() },
    credentials: 'same-origin',
    signal,
  });
  if (response.status === 416 && response.headers.get('content-range') === 'bytes */0') return '';
  if (response.status === 401) notifyHubUnauthorized();
  if (!response.ok) throw new Error(`ファイルを読み込めませんでした（HTTP ${response.status}）`);
  const total = response.headers.get('content-range')?.split('/')[1];
  if (Number(total) > TEXT_LIMIT || Number(response.headers.get('content-length')) > TEXT_LIMIT) {
    await response.body?.cancel();
    throw new Error(TEXT_LIMIT_MESSAGE);
  }
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > TEXT_LIMIT) {
        await reader.cancel();
        throw new Error(TEXT_LIMIT_MESSAGE);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}
