// チャットタブ（Strata の hub モード）。仕様の正本は agent-hub-host-strata の adr/0010.md
import AsyncStorage from '@react-native-async-storage/async-storage';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { toast } from '@/components/Toast';
import { API_BASE, ApiError, apiGet, apiSend } from '@/lib/api';
import { createStore } from '@/lib/kakeibo';
import { queryClient } from '@/lib/queryClient';

// ---- 型

export type HubState = 'stopped' | 'starting' | 'unloaded' | 'loading' | 'ready' | 'busy';
export type HubStatus = {
  state: HubState;
  label: string;
  model?: string;
  // used は生成していない間 null
  context: { used: number | null; max: number } | null;
  tok_s?: number | null;
  error: string | null;
  // 古い Host では無い
  memory?: HubMemory;
};
// 単位は GiB。取れないものは null
export type HubMemory = {
  need: number | null;
  free: number;
  // モデルのうちRAMに置く部分の大きさと、実際に載っている量
  experts: number | null;
  loaded: number | null;
  // 載りきらず、残りをSSDから読みながら動いている
  partial: boolean;
  gpu_free: number | null;
  gpu_total: number | null;
};
// ヘッダの点の種類
export type DotKind = 'ready' | 'starting' | 'busy' | 'stopped' | 'error';

export type ChatSummary = { id: string; title: string; time: number | string; rev: number; count: number };

export type ThinkingLevel = 'none' | 'low' | 'medium' | 'high';
export type ApproveMode = 'manual' | 'review' | 'auto';
export type ChatSettings = {
  thinking: ThinkingLevel;
  // 思考中の温度。temperature は回答の温度
  think_temp: number;
  temperature: number;
  top_p: number;
  top_k: number;
  // 画面では文字列（空は未指定）。数でも読める
  max: number | string;
  seed: number | string;
  math: boolean;
  show: boolean;
  mcp: boolean;
  approveMode: ApproveMode;
};

export type HubFile = { name: string; text: string };
export type HubImage = { name: string; url: string };

// アプリ→画面
export type HubOut =
  | { type: 'send'; text: string; files: HubFile[]; images?: HubImage[] }
  | { type: 'stop' }
  | { type: 'new' }
  | { type: 'open'; id: string }
  | { type: 'settings'; patch: Partial<ChatSettings> }
  | { type: 'insets'; top: number; bottom: number }
  | { type: 'theme'; dark: boolean }
  | { type: 'resume' }
  | { type: 'context' }
  | { type: 'action'; id: string }
  // アプリが画像とファイルを開けることを画面に知らせる
  | { type: 'caps'; viewer: boolean; translate: boolean }
  // 思考の段落の訳。partial は1文そろうたびの途中経過（そこまでの全文）、訳せなかったときは null
  | { type: 'translated'; id: number; text: string | null; partial: boolean };

// 画面→アプリ
export type HubIn =
  | { type: 'ready'; settings: Partial<ChatSettings> | null; chatId: string }
  | { type: 'state'; busy: boolean; chatId: string; title: string; empty: boolean; approval: boolean; context: number | null; live: boolean }
  | { type: 'settings'; settings: Partial<ChatSettings> }
  | { type: 'draft'; text: string; files: HubFile[] }
  | { type: 'toast'; kind: string; title: string; text: string; action?: { id: string; label: string } }
  | { type: 'chats' }
  | { type: 'haptic'; kind: string }
  | { type: 'context'; chatId: string; parts: ContextParts | null }
  | { type: 'swipe' }
  | HubPicture
  | HubSentFile
  | { type: 'translate'; items: { id: number; text: string }[] }
  | HubDrag
  | { type: 'hscroll'; on: boolean };

// 押された画像。rect は画面（幅 view）の中での位置、w・h は元の大きさ、thumb は読み込みまで出す小さい写し
export type HubPicture = {
  type: 'image';
  url: string;
  name: string;
  w: number;
  h: number;
  thumb: string;
  rect: { x: number; y: number; w: number; h: number };
  view: number;
};
// AI が送ったファイル（自宅PCのドライブと、その中のパス）
export type HubSentFile = { type: 'file'; root: string; path: string; name: string; size: number };

// 画面の中での右へのドラッグ。x は動いた量（px）、vx は速さ（px/ms。v は版番号なので使えない）
export type HubDrag = { type: 'drag'; phase: 'start' | 'move' | 'end' | 'cancel'; x: number; vx: number };

// 文脈の内訳（トークン数）。合計との差がツール定義と書式
export type ContextParts = { user: number; answer: number; think: number; tool: number };

export const HUB_CHANNEL = 'hub-chat';
export const HUB_V = 1;
export const STRATA_PATH = '/strata/?hub=1';

const pcContent = (root: string, path: string) =>
  `${API_BASE}/api/files/content?root=${encodeURIComponent(root)}&path=${encodeURIComponent(path)}`;
const DATA_IMAGE = /^data:image\/(png|jpeg|webp|gif);base64,/;
// 画面が指せるのは、チャットの画像・自宅PCのファイル・埋め込みの画像だけ
function pictureUrl(url: string, file: Record<string, unknown> | null): string {
  if (file) return DRIVE.test(str(file.root)) && str(file.path) ? pcContent(str(file.root), str(file.path)) : '';
  if (/^tool-media\/[0-9a-f]{64}\.(png|jpg|webp)$/.test(url)) return `${API_BASE}/strata/${url}`;
  return DATA_IMAGE.test(url) ? url : '';
}
const DRIVE = /^drive-[A-Z]$/;

// ---- メッセージの封筒

export const hubEnvelope = (m: HubOut) => ({ channel: HUB_CHANNEL, v: HUB_V, ...m });

// JS の式に埋め込める JSON（U+2028/2029 は文字列リテラルを壊し、`<` は </script> を作りうるので逃がす）
export function safeJson(v: unknown): string {
  return JSON.stringify(v)
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
    .replace(/</g, '\\u003c');
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const files = (v: unknown): HubFile[] =>
  Array.isArray(v)
    ? v.flatMap((f) => {
        const o = obj(f);
        return o && typeof o.text === 'string' ? [{ name: str(o.name) || 'file', text: o.text }] : [];
      })
    : [];

// 自分の channel と v だけ受け付ける。文字列（iOS）でもオブジェクト（Web）でも可
export function parseHubIn(raw: unknown): HubIn | null {
  let v: unknown = raw;
  if (typeof raw === 'string') {
    try {
      v = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const m = obj(v);
  if (!m || m.channel !== HUB_CHANNEL || m.v !== HUB_V || typeof m.type !== 'string') return null;
  switch (m.type) {
    case 'ready':
      return { type: 'ready', settings: obj(m.settings) as Partial<ChatSettings> | null, chatId: str(m.chatId) };
    case 'state':
      return {
        type: 'state',
        busy: m.busy === true,
        chatId: str(m.chatId),
        title: str(m.title),
        empty: m.empty !== false,
        approval: !!m.approval,
        context: typeof m.context === 'number' && m.context >= 0 ? m.context : null,
        live: m.live === true,
      };
    case 'settings': {
      const s = obj(m.settings);
      return s ? { type: 'settings', settings: s as Partial<ChatSettings> } : null;
    }
    case 'draft':
      return { type: 'draft', text: str(m.text), files: files(m.files) };
    case 'toast': {
      const a = obj(m.action);
      return {
        type: 'toast',
        kind: str(m.kind),
        title: str(m.title),
        text: str(m.text),
        action: a && str(a.id) ? { id: str(a.id), label: str(a.label) || 'OK' } : undefined,
      };
    }
    case 'chats':
      return { type: 'chats' };
    case 'haptic':
      return { type: 'haptic', kind: str(m.kind) };
    case 'context': {
      const p = obj(m.parts);
      const n = (v: unknown) => (typeof v === 'number' && v > 0 ? v : 0);
      return {
        type: 'context',
        chatId: str(m.chatId),
        parts: p ? { user: n(p.user), answer: n(p.answer), think: n(p.think), tool: n(p.tool) } : null,
      };
    }
    case 'swipe':
      return { type: 'swipe' };
    case 'image': {
      const r = obj(m.rect);
      const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
      const url = pictureUrl(str(m.url), obj(m.file));
      if (!r || !url || !(n(m.w) > 0) || !(n(m.h) > 0)) return null;
      return {
        type: 'image',
        url,
        name: str(m.name) || 'image.jpg',
        w: n(m.w),
        h: n(m.h),
        thumb: DATA_IMAGE.test(str(m.thumb)) ? str(m.thumb) : '',
        rect: { x: n(r.x), y: n(r.y), w: n(r.w), h: n(r.h) },
        view: n(m.view),
      };
    }
    case 'translate':
      if (!Array.isArray(m.items)) return null;
      return {
        type: 'translate',
        items: m.items.flatMap((v) => {
          const it = obj(v);
          return it && typeof it.id === 'number' && typeof it.text === 'string' ? [{ id: it.id, text: it.text }] : [];
        }),
      };
    case 'file':
      if (!DRIVE.test(str(m.root)) || !str(m.path)) return null;
      return { type: 'file', root: str(m.root), path: str(m.path), name: str(m.name), size: typeof m.size === 'number' ? m.size : 0 };
    case 'drag': {
      const phase = str(m.phase);
      if (phase !== 'start' && phase !== 'move' && phase !== 'end' && phase !== 'cancel') return null;
      const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
      return { type: 'drag', phase, x: n(m.x), vx: n(m.vx) };
    }
    case 'hscroll':
      return { type: 'hscroll', on: m.on === true };
    default:
      return null;
  }
}

// ---- 状態

// 画面（WebView / iframe）から届いた状態
export const chatUi = createStore({
  ready: false,
  chatId: '',
  title: '',
  busy: false,
  empty: true,
  approval: false,
  // 開いている会話が使っている文脈（トークン）。数えた回答がまだ無いときは null
  context: 0 as number | null,
  // モデルがこの会話の回答を書いている（順番待ちや承認待ちの間は、別の利用者の生成かもしれないので false）
  live: false,
  settings: null as Partial<ChatSettings> | null,
});
// 文脈の内訳。done：数え終わった（parts が null なら数えられなかった）
export const ctxParts = createStore({ chatId: '', parts: null as ContextParts | null, done: false });
// 入力欄の内容（送信前）。画像は容量が大きいので端末保存の下書きには含めずメモリ上だけ持つ
export const composer = createStore({ text: '', files: [] as HubFile[], images: [] as HubImage[] });
// 生成中に溜めた送信キュー（区切りで先頭から順に送る）
export type QueuedMsg = { id: number; text: string; files: HubFile[]; images: HubImage[] };
export const sendQueue = createStore({ items: [] as QueuedMsg[] });
let nextQueueId = 1;
export function enqueueSend(text: string, files: HubFile[], images: HubImage[]) {
  const item: QueuedMsg = { id: nextQueueId++, text, files, images };
  sendQueue.set({ items: [...sendQueue.get().items, item] });
  composer.set({ text: '', files: [], images: [] });
}
export function removeQueued(id: number) {
  sendQueue.set({ items: sendQueue.get().items.filter((x) => x.id !== id) });
}
function flushQueueIfIdle() {
  if (chatUi.get().busy || chatWait.get().active || !chatUi.get().ready) return;
  const items = sendQueue.get().items;
  if (!items.length) return;
  const [first, ...rest] = items;
  sendQueue.set({ items: rest });
  void requestSend(first.text, first.files, first.images);
}
// 停止中の送信：起動と ready を待っている間 true
export const chatWait = createStore({ active: false });

// 画面への送り口。チャット画面が登録する（設定シート・履歴シートからも使う）
let poster: ((m: HubOut) => void) | null = null;
export function setChatPoster(p: ((m: HubOut) => void) | null) {
  poster = p;
}
export const postToChat = (m: HubOut) => poster?.(m);

export function resetChat() {
  waitToken++;
  waitPending = null;
  chatWait.set({ active: false });
  // 下書きは保存してから空にする（次に開いたとき ready で読み直す）
  if (saveTimer) clearTimeout(saveTimer);
  saveNow();
  draftKey = '';
  draftToken++;
  chatUi.set({ ready: false, chatId: '', title: '', busy: false, empty: true, approval: false, context: 0, live: false, settings: null });
  composer.set({ text: '', files: [], images: [] });
  sendQueue.set({ items: [] });
}

// 設定の変更。画面は patch を適用しても settings を返してこない（ready と一部の更新のみ）ので、手元の値にも同じ変更を重ねる
export function patchSettings(patch: Partial<ChatSettings>) {
  postToChat({ type: 'settings', patch });
  chatUi.set({ settings: { ...(chatUi.get().settings ?? {}), ...patch } });
}

export const openChat = (id: string) => postToChat({ type: 'open', id });
export const newChat = () => postToChat({ type: 'new' });

export function handleHubMessage(msg: HubIn) {
  switch (msg.type) {
    case 'ready':
      chatUi.set({ ready: true, chatId: msg.chatId, settings: msg.settings });
      void switchDraft(msg.chatId);
      break;
    case 'state': {
      const prev = chatUi.get();
      if (
        prev.busy !== msg.busy ||
        prev.chatId !== msg.chatId ||
        prev.title !== msg.title ||
        prev.empty !== msg.empty ||
        prev.approval !== msg.approval ||
        prev.context !== msg.context ||
        prev.live !== msg.live
      ) {
        chatUi.set({
          busy: msg.busy,
          chatId: msg.chatId,
          title: msg.title,
          empty: msg.empty,
          approval: msg.approval,
          context: msg.context,
          live: msg.live,
        });
      }
      if (prev.chatId !== msg.chatId) void switchDraft(msg.chatId);
      if (prev.busy && !msg.busy) setTimeout(flushQueueIfIdle, 150);
      break;
    }
    case 'settings':
      chatUi.set({ settings: { ...(chatUi.get().settings ?? {}), ...msg.settings } });
      break;
    case 'draft':
      restoreToComposer(msg.text, msg.files);
      break;
    case 'toast': {
      const body = [msg.title, msg.text].filter(Boolean).join('\n');
      if (!body) break;
      const a = msg.action;
      toast(body, a ? { label: a.label, onPress: () => postToChat({ type: 'action', id: a.id }) } : undefined);
      break;
    }
    case 'context':
      ctxParts.set({ chatId: msg.chatId, parts: msg.parts, done: true });
      break;
    case 'chats':
      void queryClient.invalidateQueries({ queryKey: ['chat', 'list'] });
      break;
    case 'haptic':
      if (Platform.OS === 'web') break;
      void Haptics.notificationAsync(
        msg.kind === 'error'
          ? Haptics.NotificationFeedbackType.Error
          : msg.kind === 'approval' || msg.kind === 'warning'
            ? Haptics.NotificationFeedbackType.Warning
            : Haptics.NotificationFeedbackType.Success,
      ).catch(() => undefined);
      break;
  }
}

// ---- 入力欄の下書き（会話ごとに端末へ）

const draftStoreKey = (id: string) => 'chat_draft:' + (id || 'new');
let draftKey = '';
let draftToken = 0;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let lastSendAt = 0;

function saveNow() {
  if (!draftKey) return;
  const { text, files: f } = composer.get();
  if (!text && !f.length) AsyncStorage.removeItem(draftKey).catch(() => undefined);
  else AsyncStorage.setItem(draftKey, JSON.stringify({ text, files: f })).catch(() => undefined);
}
composer.subscribe(() => {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 400);
});

async function switchDraft(chatId: string) {
  const key = draftStoreKey(chatId);
  if (key === draftKey) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveNow();
  const wasNew = draftKey === draftStoreKey('');
  draftKey = key;
  const token = ++draftToken;
  let d: { text: string; files: HubFile[] } | null = null;
  try {
    const raw = await AsyncStorage.getItem(key);
    if (raw) {
      const o = JSON.parse(raw) as { text?: unknown; files?: unknown };
      d = { text: str(o.text), files: files(o.files) };
    }
  } catch {
    d = null;
  }
  if (token !== draftToken) return;
  // 送信直後に新しい会話の id が決まったときは、その間に打った内容をそのまま引き継ぐ
  if (!d && wasNew && Date.now() - lastSendAt < 15_000) {
    saveNow();
    return;
  }
  composer.set({ text: d?.text ?? '', files: d?.files ?? [], images: [] });
}

// 入力欄へ内容を戻す（失敗・中止・画面からの draft）。いま入力中の内容は残す
export function restoreToComposer(text: string, f: HubFile[], imgs: HubImage[] = []) {
  const c = composer.get();
  if (c.text === text && !f.length && !imgs.length) return;
  composer.set({
    text: c.text && text ? text + '\n' + c.text : text || c.text,
    files: [...f, ...c.files],
    images: [...imgs, ...c.images],
  });
}

// ---- 状態の取得と起動・停止

export const STATUS_KEY = ['chat', 'status'] as const;
const fetchStatus = () => apiGet<HubStatus>('/strata/hub/status');

export const isUp = (s: HubState) => s === 'ready' || s === 'busy';
export const isStarting = (s: HubState) => s === 'starting' || s === 'loading';

// チャットタブが前面で AppState が active のときだけ取る。平常 10 秒、起動中・生成中は 2 秒
export function useHubStatus(enabled: boolean) {
  return useQuery({
    queryKey: STATUS_KEY,
    queryFn: fetchStatus,
    enabled,
    retry: 0,
    staleTime: 0,
    refetchInterval: (q) => {
      const s = q.state.data?.state;
      return (s && (isStarting(s) || s === 'busy')) || chatUi.get().busy || chatWait.get().active ? 2000 : 10_000;
    },
  });
}

export type HubJobsSummary = {
  running_jobs: number;
  active_schedules: number;
  next_schedule_in_s: number | null;
};

export function useHubJobs(enabled: boolean) {
  return useQuery({
    queryKey: ['chat', 'jobs'],
    queryFn: () => apiGet<HubJobsSummary>('/strata/hub/jobs'),
    enabled,
    retry: 0,
    staleTime: 0,
    refetchInterval: 10_000,
  });
}

// ヘッダの文脈メーター。待機中は会話ごとの値、生成中は Host の実測値。
// 中止などで数が確定しなかった回答は、最後の実測値を使い続ける（base＝その時点の会話の値。確定値が届いたら捨てる）
const CTX_MAX_KEY = 'chat_ctx_max';
const ctxLive = createStore({ chatId: '', base: 0 as number | null, used: 0 });
const ctxMax = createStore({ max: 0 });
AsyncStorage.getItem(CTX_MAX_KEY)
  .then((v) => {
    const n = Number(v);
    if (n > 0 && !ctxMax.get().max) ctxMax.set({ max: n });
  })
  .catch(() => undefined);

export function useContextMeter(st: HubStatus | undefined): { used: number | null; max: number } {
  const { live: writing, chatId, context } = chatUi.useStore();
  const live = ctxLive.useStore();
  const { max } = ctxMax.useStore();
  const stUsed = st?.context?.used ?? null;
  const stMax = st?.context?.max ?? 0;
  useEffect(() => {
    if (stMax <= 0 || stMax === ctxMax.get().max) return;
    ctxMax.set({ max: stMax });
    AsyncStorage.setItem(CTX_MAX_KEY, String(stMax)).catch(() => undefined);
  }, [stMax]);
  useEffect(() => {
    if (writing && stUsed != null) ctxLive.set({ chatId, base: context, used: stUsed });
  }, [writing, stUsed, chatId, context]);
  const used = live.used > 0 && live.chatId === chatId && live.base === context ? live.used : context;
  return { used, max: stMax || max };
}

export const contextRate = ({ used, max }: { used: number | null; max: number }) =>
  used == null || !max ? null : Math.min(1, used / max);

export function dotKind(st: HubStatus | undefined, failed: boolean): DotKind {
  if (!st) return failed ? 'error' : 'stopped';
  if ((st.state === 'stopped' || st.state === 'unloaded') && st.error) return 'error';
  if (st.state === 'ready') return 'ready';
  if (st.state === 'busy') return 'busy';
  if (isStarting(st.state)) return 'starting';
  return 'stopped';
}

function hubErrorText(e: unknown, fallback: string) {
  if (e instanceof ApiError) {
    if (e.status === 404) return 'Strata が設定されていません';
    if (e.status === 502) return 'Strata に届きません';
    return e.message;
  }
  return fallback;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const refreshStatus = () => queryClient.invalidateQueries({ queryKey: STATUS_KEY });

export async function startHub() {
  try {
    await apiSend('POST', '/strata/hub/start');
  } catch (e) {
    toast(hubErrorText(e, '起動できませんでした'));
  } finally {
    void refreshStatus();
  }
}

export async function stopHub(): Promise<boolean> {
  try {
    await apiSend('POST', '/strata/hub/stop');
    return true;
  } catch (e) {
    toast(e instanceof ApiError && e.status === 409 ? '生成中です' : hubErrorText(e, '停止できませんでした'));
    return false;
  } finally {
    void refreshStatus();
  }
}

// モデルを降ろして載せ直す（RAMに載る量は読み込むときの空きで決まるため）
export async function reloadHub() {
  if (await stopHub()) await startHub();
}

// ---- 送信（停止中は起動して ready になってから送る）

let waitToken = 0;
let waitPending: { text: string; files: HubFile[]; images: HubImage[] } | null = null;

const START_NO_SIGN_MS = 20_000;
const START_TOTAL_MS = 10 * 60_000;

export async function requestSend(text: string, f: HubFile[], imgs: HubImage[] = []) {
  lastSendAt = Date.now();
  composer.set({ text: '', files: [], images: [] });
  let st: HubStatus;
  try {
    st = await queryClient.fetchQuery({ queryKey: STATUS_KEY, queryFn: fetchStatus, staleTime: 1500 });
  } catch (e) {
    restoreToComposer(text, f, imgs);
    toast(hubErrorText(e, '状態を確認できませんでした'));
    return;
  }
  if (isUp(st.state)) {
    postToChat({ type: 'send', text, files: f, ...(imgs.length ? { images: imgs } : {}) });
    return;
  }

  const token = ++waitToken;
  waitPending = { text, files: f, images: imgs };
  chatWait.set({ active: true });
  const fail = (m: string) => {
    if (token !== waitToken) return;
    waitToken++;
    waitPending = null;
    chatWait.set({ active: false });
    restoreToComposer(text, f, imgs);
    toast(m);
  };

  const t0 = Date.now();
  let seen = isStarting(st.state);
  if (!seen) {
    try {
      await apiSend('POST', '/strata/hub/start');
    } catch (e) {
      fail(hubErrorText(e, '起動できませんでした'));
      return;
    }
  }
  while (token === waitToken) {
    await sleep(seen ? 2000 : 1000);
    if (token !== waitToken) return;
    let s: HubStatus;
    try {
      s = await queryClient.fetchQuery({ queryKey: STATUS_KEY, queryFn: fetchStatus, staleTime: 0 });
    } catch (e) {
      if (Date.now() - t0 > START_TOTAL_MS) fail(hubErrorText(e, '起動を確認できませんでした'));
      continue;
    }
    if (token !== waitToken) return;
    if (isUp(s.state)) {
      waitToken++;
      waitPending = null;
      chatWait.set({ active: false });
      postToChat({ type: 'send', text, files: f, ...(imgs.length ? { images: imgs } : {}) });
      return;
    }
    const elapsed = Date.now() - t0;
    if (isStarting(s.state)) seen = true;
    else if (seen) return fail(s.error || '起動に失敗しました');
    else if (s.error && s.error !== st.error) return fail(s.error);
    else if (elapsed > START_NO_SIGN_MS) return fail(s.error || '起動できませんでした');
    if (elapsed > START_TOTAL_MS) return fail('起動に時間がかかっています');
  }
}

// 待機中の中止。送信内容は入力欄へ戻す（モデルの起動は続く）
export function cancelWait() {
  const p = waitPending;
  waitToken++;
  waitPending = null;
  chatWait.set({ active: false });
  if (p) restoreToComposer(p.text, p.files, p.images);
}

// ---- 履歴

export function useChatList(q: string) {
  return useQuery({
    queryKey: ['chat', 'list', q],
    queryFn: () => apiGet<{ chats?: ChatSummary[] }>('/strata/hub/chats' + (q ? '?q=' + encodeURIComponent(q) : '')),
    select: (d) => d.chats ?? [],
    placeholderData: keepPreviousData,
    retry: 0,
  });
}

const reloadChats = () => queryClient.invalidateQueries({ queryKey: ['chat', 'list'] });

function patchListCache(f: (l: ChatSummary[]) => ChatSummary[]) {
  queryClient.setQueriesData<{ chats?: ChatSummary[] }>({ queryKey: ['chat', 'list'] }, (d) =>
    d ? { ...d, chats: f(d.chats ?? []) } : d,
  );
}

const chatUrl = (id: string) => `/strata/hub/chats/${encodeURIComponent(id)}`;

export async function renameChat(id: string, title: string) {
  patchListCache((l) => l.map((c) => (c.id === id ? { ...c, title } : c)));
  try {
    await apiSend('PATCH', chatUrl(id), { title });
    if (chatUi.get().chatId === id) chatUi.set({ title });
  } catch (e) {
    toast(hubErrorText(e, '名前を変更できませんでした'));
  } finally {
    void reloadChats();
  }
}

export async function restoreChat(id: string) {
  try {
    await apiSend('POST', chatUrl(id) + '/restore');
  } catch (e) {
    toast(hubErrorText(e, '元に戻せませんでした'));
  } finally {
    void reloadChats();
  }
}

export async function deleteChat(id: string) {
  patchListCache((l) => l.filter((c) => c.id !== id));
  try {
    await apiSend('DELETE', chatUrl(id));
    if (chatUi.get().chatId === id) postToChat({ type: 'new' });
    toast('削除しました', { label: '元に戻す', onPress: () => void restoreChat(id) });
  } catch (e) {
    toast(hubErrorText(e, '削除できませんでした'));
  } finally {
    void reloadChats();
  }
}

// 会話の時刻（ms。秒で来ても読めるように 1e11 未満は秒とみなす）
export function chatTimeMs(t: number | string): number {
  const n = typeof t === 'number' ? t : /^\d+(\.\d+)?$/.test(t) ? Number(t) : Date.parse(t);
  if (!Number.isFinite(n)) return 0;
  return n < 1e11 ? n * 1000 : n;
}

export type ChatGroup = '今日' | '昨日' | '7日以内' | 'それ以前';
export function chatGroup(ms: number, now = Date.now()): ChatGroup {
  const d0 = new Date(now);
  d0.setHours(0, 0, 0, 0);
  const back = d0.getTime() - ms; // 今日の 0 時より前にどれだけ遡るか
  if (back <= 0) return '今日';
  if (back <= 86400000) return '昨日';
  if (back <= 6 * 86400000) return '7日以内';
  return 'それ以前';
}

export function chatTimeLabel(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const p2 = (n: number) => String(n).padStart(2, '0');
  const same = new Date(now).toDateString() === d.toDateString();
  return same ? `${p2(d.getHours())}:${p2(d.getMinutes())}` : `${d.getMonth() + 1}/${d.getDate()}`;
}

export function useDebounced<T>(v: T, ms: number): T {
  const [d, setD] = useState(v);
  useEffect(() => {
    const id = setTimeout(() => setD(v), ms);
    return () => clearTimeout(id);
  }, [v, ms]);
  return d;
}
