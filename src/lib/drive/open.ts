import { router } from 'expo-router';
import { type DFile, reg } from '@/lib/drive/api';
import { openMedia } from '@/lib/drive/media';

// ビューアを開く（全画面のシート）。一覧の行から来たものは reg に載せておき、ビューアが id で引く
export function openViewer(f: DFile) {
  reg.set(f.id, f);
  router.push({ pathname: '/viewer' as '/', params: { id: f.id } });
}

// 一覧・リンクからのタップ。音声は全画面を開かずミニバーで再生する（展開は openViewer）
export function openFile(f: DFile) {
  if (f.mimeType.startsWith('audio/')) {
    reg.set(f.id, f);
    void openMedia(f);
    return;
  }
  openViewer(f);
}
