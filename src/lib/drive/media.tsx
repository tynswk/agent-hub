'use no memo';
// 動画・音声。プレーヤーはアプリに1つだけ持ち、ビューアを閉じても再生を続ける（ミニプレーヤーが操作する）。
// トークン期限の残りが5分を切ったら、新しいトークンで再生元を作り直し、同じ位置・速度で続ける。
import { type VideoPlayer, type VideoSource, useVideoPlayer } from 'expo-video';
import { useEffect } from 'react';
import { toast } from '@/components/Toast';
import { type DFile, authHeaders, contentUrl, downloadToCache, getVersion } from '@/lib/drive/api';
import { forceRefresh, tokenLeftMs } from '@/lib/drive/auth';
import { AUDIO_MAX, jget, jset } from '@/lib/drive/cache';
import { extOf, localBody } from '@/lib/drive/offline';
import { createStore } from '@/lib/kakeibo';

// 再生中のファイルIDだけ（一覧の行が毎回再描画されないよう、時刻の更新とは分ける）
export const nowPlaying = createStore({ id: '' });

// ウィンドウごとの再生カード開閉状態（音声・動画共通）
export const playerCard = createStore({ ids: {} as Record<string, boolean> });
export const setPlayerCard = (winId: string, open: boolean) =>
  playerCard.set({ ids: { ...playerCard.get().ids, [winId]: open } });

export const REBUILD_LEFT_MS = 5 * 60e3;

export const media = createStore({
  file: null as DFile | null,
  player: null as VideoPlayer | null,
  playing: false,
  time: 0,
  duration: 0,
  rate: 1,
  viewerOpen: false,
  rebuilds: 0,
  loop: false,
  ab: null as Ab | null,
  abEdit: false,
});

export type Ab = { a: number; b: number };
export const AB_MIN = 0.5;

// 戻し・送りの秒数（端末に保存）
export const skipStore = createStore({ back: 10, fwd: 10 });
export function setSkip(dir: 'back' | 'fwd', sec: number) {
  skipStore.set({ [dir]: sec });
  void jset('dv_skip', skipStore.get());
}
async function loadSkip() {
  const v = await jget<{ back?: number; fwd?: number }>('dv_skip');
  if (v) skipStore.set({ back: v.back && v.back > 0 ? v.back : 10, fwd: v.fwd && v.fwd > 0 ? v.fwd : 10 });
}

async function sourceOf(f: DFile): Promise<VideoSource> {
  const metadata = { title: f.name };
  if (process.env.EXPO_PUBLIC_DRIVE_MOCK === '1') {
    const assetId = require('../../../assets/mock/sample.mp4') as number;
    return { assetId, metadata };
  }
  // 保存庫は常に、キャッシュは版が合うときだけ手元から鳴らす
  const local = await localBody(f.id);
  if (local && (local.offline || !f.version || local.version === f.version)) {
    srcLocal = true;
    return { uri: local.path, metadata };
  }
  srcLocal = false;
  return { uri: contentUrl(f.id), headers: await authHeaders(REBUILD_LEFT_MS), metadata };
}

// 再生元が手元のファイルか（手元ならトークン期限での作り直しは要らない）
let srcLocal = false;

// ストリーミングで鳴らし始めた音声を裏でキャッシュへ落とし、落ち終わったら手元へ切り替える（ADR-0028 §6）
async function cacheAndSwap(f: DFile) {
  if (srcLocal || !f.mimeType.startsWith('audio/')) return;
  if (f.size != null && f.size > AUDIO_MAX) return;
  try {
    const version = f.version ?? (await getVersion(f.id)).version;
    await downloadToCache(f, extOf(f), version, AUDIO_MAX);
    if (media.get().file?.id !== f.id || srcLocal) return;
    await rebuildSource(false);
  } catch (e) {
    console.warn('audio cache', e);
  }
}

function whenReady(p: VideoPlayer, ms = 8000) {
  return new Promise<void>((resolve) => {
    if (p.status === 'readyToPlay') return resolve();
    const sub = p.addListener('statusChange', ({ status }) => {
      if (status === 'readyToPlay' || status === 'error') done();
    });
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      sub.remove();
      resolve();
    }
  });
}

export async function openMedia(f: DFile) {
  const { player, file } = media.get();
  if (!player || file?.id === f.id) return;
  media.set({ file: f, time: 0, duration: 0, playing: false, rate: 1, loop: false, ab: null, abEdit: false });
  nowPlaying.set({ id: f.id });
  syncLoop();
  try {
    // 区間・ループの読み出しと再生元の用意（手元確認・トークン）は並べて進める
    const [ab, loop, src] = await Promise.all([
      jget<Ab>('dv_ab:' + f.id),
      jget<boolean>('dv_loop:' + f.id),
      sourceOf(f),
    ]);
    if (media.get().file?.id !== f.id) return;
    const okAb = ab && ab.b - ab.a >= AB_MIN ? ab : null;
    media.set({ ab: okAb, loop: !!loop });
    syncLoop();
    await player.replaceAsync(src);
    player.playbackRate = 1;
    player.play();
    void cacheAndSwap(f);
  } catch (e) {
    console.warn('media', e);
    toast('再生できませんでした');
  }
}
export function stopMedia() {
  const { player } = media.get();
  media.set({ file: null, playing: false, time: 0, duration: 0, loop: false, ab: null, abEdit: false });
  nowPlaying.set({ id: '' });
  syncLoop();
  if (!player) return;
  player.pause();
  void player.replaceAsync(null).catch(() => undefined);
}
export function togglePlay() {
  const p = media.get().player;
  if (!p) return;
  if (p.playing) p.pause();
  else p.play();
}
export function setRate(r: number) {
  const p = media.get().player;
  if (p) p.playbackRate = r;
  media.set({ rate: r });
}
export function seekTo(t: number) {
  const p = media.get().player;
  if (p) p.currentTime = Math.max(0, t);
  media.set({ time: t });
}
// 現在位置から sec 秒動かす（0〜duration に丸める）
export function skipBy(sec: number) {
  const { player, duration, time } = media.get();
  if (!player) return;
  const cur = player.currentTime || time;
  const max = duration > 0 ? duration : Infinity;
  seekTo(Math.max(0, Math.min(max, cur + sec)));
}

// ループの設定をプレーヤーへ反映する。区間ループ中だけ時刻通知を細かくする
export function syncLoop() {
  const { player, loop, ab } = media.get();
  if (!player) return;
  player.loop = loop && !ab;
  player.timeUpdateEventInterval = loop && ab ? 0.05 : 0.5;
}
export function setLoop(on: boolean) {
  const { file } = media.get();
  media.set({ loop: on });
  syncLoop();
  if (file) void jset('dv_loop:' + file.id, on);
}
// persist=false はドラッグ中（離したときに true で保存する）
export function setAb(ab: Ab | null, persist = true) {
  const { file } = media.get();
  media.set({ ab });
  syncLoop();
  if (persist && file) void jset('dv_ab:' + file.id, ab);
}
export function enterAbEdit() {
  const { ab, time, duration } = media.get();
  if (!ab) {
    let a = time;
    const b = duration > 0 ? Math.min(duration, a + 10) : a + 10;
    if (b - a < AB_MIN) a = Math.max(0, b - AB_MIN);
    setAb({ a, b });
  }
  setLoop(true);
  media.set({ abEdit: true });
}
export function exitAbEdit() {
  media.set({ abEdit: false });
}

let rebuilding = false;
// 再生元を作り直す（refresh=true なら新しいトークンで）。位置・速度・再生状態は引き継ぐ
export async function rebuildSource(refresh = true) {
  const { player, file } = media.get();
  if (!player || !file || rebuilding) return;
  rebuilding = true;
  try {
    const t = player.currentTime;
    const rate = player.playbackRate;
    const was = player.playing;
    if (refresh) await forceRefresh();
    await player.replaceAsync(await sourceOf(file));
    await whenReady(player);
    player.currentTime = t;
    player.playbackRate = rate;
    syncLoop();
    if (was) player.play();
    media.set({ rebuilds: media.get().rebuilds + 1 });
    console.log('[media] rebuilt at', t.toFixed(1), 'rate', rate);
  } catch (e) {
    console.warn('rebuild', e);
  } finally {
    rebuilding = false;
  }
}

// ルートに1つだけ置く
export function MediaHost() {
  const player = useVideoPlayer(null, (p) => {
    p.staysActiveInBackground = true;
    p.showNowPlayingNotification = true;
    p.timeUpdateEventInterval = 0.5;
    p.preservesPitch = true;
    // 止まりにくさより鳴り始めの速さを優先する（AVPlayer は既定で十分に溜めてから鳴らす）
    p.bufferOptions = { ...p.bufferOptions, waitsToMinimizeStalling: false, preferredForwardBufferDuration: 4 };
  });
  useEffect(() => {
    media.set({ player });
    const a = player.addListener('playingChange', ({ isPlaying }) => media.set({ playing: isPlaying }));
    const b = player.addListener('timeUpdate', ({ currentTime }) => {
      const { loop, ab } = media.get();
      if (loop && ab && currentTime >= ab.b) {
        player.currentTime = ab.a;
        media.set({ time: ab.a, duration: player.duration });
        return;
      }
      media.set({ time: currentTime, duration: player.duration });
    });
    const d = player.addListener('playToEnd', () => {
      const { loop, ab } = media.get();
      if (loop && ab) {
        player.currentTime = ab.a;
        player.play();
      }
    });
    void loadSkip();
    const c = player.addListener('statusChange', ({ status }) => {
      if (status === 'error') toast('再生できませんでした');
      if (status === 'readyToPlay') media.set({ duration: player.duration });
    });
    const timer = setInterval(() => {
      if (media.get().file && !srcLocal && tokenLeftMs() < REBUILD_LEFT_MS) void rebuildSource();
    }, 20_000);
    return () => {
      a.remove();
      b.remove();
      c.remove();
      d.remove();
      clearInterval(timer);
    };
  }, [player]);
  return null;
}
