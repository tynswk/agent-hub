import { router } from 'expo-router';
import { useEffect, useMemo, useRef } from 'react';
import { type DFile, reg } from '@/lib/drive/api';
import { media, openMedia, setPlayerCard } from '@/lib/drive/media';
import { type PreviewSel, selectPreview } from '@/lib/drive/preview';
import { type LayoutClass, useLayoutClass, useWindowId } from '@/lib/layout';
import { tabBoot } from '@/tabState';

// medium・wide ではファイルタブの右ペインに出す。ほかのタブから呼ばれたときはファイルタブへ移る
function showInPane(win: Win, sel: PreviewSel) {
  selectPreview(win.id, sel);
  if (tabBoot.current !== 'drive') router.navigate('/drive' as '/');
}

// どのウインドウから開くか。id：右ペインの持ち主、cls：そのウインドウの幅の区分
export type Win = { id: string; cls: LayoutClass };
const paneMode = (win: Win) => win.cls !== 'compact';

// 呼んだウインドウを束縛した開く関数（右ペインはウインドウごと・compact かどうかも各ウインドウの幅で決まる）
export function useFileOpeners() {
  const cls = useLayoutClass();
  const id = useWindowId();
  const ref = useRef<Win>({ id, cls });
  useEffect(() => {
    ref.current = { id, cls };
  }, [id, cls]);
  // 参照を安定させる（effect の依存配列に入れても作り直されない）
  return useMemo(
    () => ({
      openFile: (f: DFile, forceRoute = false) => openFile(ref.current, f, forceRoute),
      openViewer: (f: DFile, forceRoute = false) => openViewer(ref.current, f, forceRoute),
      openPcFile: (f: PcFileArgs, forceRoute = false) => openPcFile(ref.current, f, forceRoute),
    }),
    [],
  );
}

// ビューアを開く。compact は全画面のシート、それ以外は右ペイン。
// 一覧の行から来たものは reg に載せておき、ビューアが id で引く。forceRoute：必ず全画面で開く
function openViewer(win: Win, f: DFile, forceRoute = false) {
  reg.set(f.id, f);
  // 音声・動画は画面が開くのを待たずに読み込みを始める（開く動きと並べて進める）
  if (f.mimeType.startsWith('audio/') || f.mimeType.startsWith('video/')) void openMedia(f);
  if (!forceRoute && paneMode(win)) return showInPane(win, { kind: 'drive', id: f.id });
  router.push({ pathname: '/viewer' as '/', params: { id: f.id } });
}

// 自宅PCのファイル
export type PcFileArgs = { root: string; path: string; name: string; size?: number; t?: number };
function openPcFile(win: Win, f: PcFileArgs, forceRoute = false) {
  if (!forceRoute && paneMode(win)) return showInPane(win, { kind: 'pc', ...f });
  router.push({
    pathname: '/pc-viewer',
    params: { root: f.root, path: f.path, name: f.name, size: String(f.size ?? ''), t: String(f.t ?? '') },
  });
}

// 一覧・リンクからのタップ。音声はミニバーで開始、動画は同じカードをそのまま展開する（スマホ全画面／2ペイン右画面）
function openFile(win: Win, f: DFile, forceRoute = false) {
  if (f.mimeType.startsWith('audio/')) {
    reg.set(f.id, f);
    void openMedia(f);
    return;
  }
  if (f.mimeType.startsWith('video/')) {
    reg.set(f.id, f);
    void openMedia(f);
    setPlayerCard(win.id, true);
    return;
  }
  // 2ペインで動画カードが開いているときに別ファイルを開いたら、カードを畳んで右ペインを譲る
  if (media.get().file?.mimeType.startsWith('video/')) setPlayerCard(win.id, false);
  openViewer(win, f, forceRoute);
}
