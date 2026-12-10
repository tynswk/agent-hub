import { router } from 'expo-router';
import { Dimensions } from 'react-native';
import { type DFile, reg } from '@/lib/drive/api';
import { openMedia } from '@/lib/drive/media';
import { type PreviewSel, selectPreview } from '@/lib/drive/preview';
import { layoutClassOf } from '@/lib/layout';
import { tabBoot } from '@/tabState';

// medium・wide ではファイルタブの右ペインに出す。ほかのタブから呼ばれたときはファイルタブへ移る
function showInPane(sel: PreviewSel) {
  selectPreview(sel);
  if (tabBoot.current !== 'drive') router.navigate('/drive' as '/');
}
const paneMode = () => layoutClassOf(Dimensions.get('window').width) !== 'compact';

// ビューアを開く。compact は全画面のシート、それ以外は右ペイン。
// 一覧の行から来たものは reg に載せておき、ビューアが id で引く。forceRoute：必ず全画面で開く
export function openViewer(f: DFile, forceRoute = false) {
  reg.set(f.id, f);
  if (!forceRoute && paneMode()) return showInPane({ kind: 'drive', id: f.id });
  router.push({ pathname: '/viewer' as '/', params: { id: f.id } });
}

// 自宅PCのファイル
export type PcFileArgs = { root: string; path: string; name: string; size?: number; t?: number };
export function openPcFile(f: PcFileArgs, forceRoute = false) {
  if (!forceRoute && paneMode()) return showInPane({ kind: 'pc', ...f });
  router.push({
    pathname: '/pc-viewer',
    params: { root: f.root, path: f.path, name: f.name, size: String(f.size ?? ''), t: String(f.t ?? '') },
  });
}

// 一覧・リンクからのタップ。音声は全画面を開かずミニバーで再生する（展開は openViewer）
export function openFile(f: DFile, forceRoute = false) {
  if (f.mimeType.startsWith('audio/')) {
    reg.set(f.id, f);
    void openMedia(f);
    return;
  }
  openViewer(f, forceRoute);
}
