// 思考の日本語表示。翻訳はこの端末の中の見えない画面（public/translate）が行い、ここは状態と受け渡しだけを持つ
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createStore } from '@/lib/kakeibo';

export const TRANSLATE_CHANNEL = 'hub-translate';
export const TRANSLATE_PATH = '/app/translate/index.html';
const KEY = 'chat.translate';

// none=モデルなし / download=取得中 / saved=端末に保存済み / loading=読み込み中
type EngineState = 'none' | 'download' | 'saved' | 'loading' | 'ready' | 'error';
type ToEngine =
  | { type: 'check' }
  | { type: 'load' }
  | { type: 'clear' }
  | { type: 'remove' }
  | { type: 'run'; id: number; text: string };

export const translation = createStore({ on: false, state: 'none' as EngineState, loaded: 0, total: 573126848 });
export const canTranslate = (s: { on: boolean; state: EngineState }) =>
  s.on && (s.state === 'saved' || s.state === 'loading' || s.state === 'ready');

void AsyncStorage.getItem(KEY)
  .then((v) => {
    if (v === '1') translation.set({ on: true });
  })
  .catch(() => undefined);

let poster: ((m: object) => void) | null = null;
let onResult: (id: number, text: string | null, partial: boolean) => void = () => undefined;
let removing = false;
const waiting = new Set<number>();
const send = (m: ToEngine) => poster?.({ channel: TRANSLATE_CHANNEL, v: 1, ...m });

export function setTranslationResult(fn: typeof onResult) {
  onResult = fn;
}
export function runTranslation(items: { id: number; text: string }[]) {
  for (const it of items) {
    waiting.add(it.id);
    send({ type: 'run', ...it });
  }
}
// チャットの画面が読み直された。前の画面の頼みは捨てる
export function dropTranslations() {
  waiting.clear();
  send({ type: 'clear' });
}
function giveUp() {
  waiting.forEach((id) => onResult(id, null, false));
  waiting.clear();
}

// ---- 見えない画面の側から
export function attachEngine(post: ((m: object) => void) | null) {
  poster = post;
  if (!post) giveUp();
}
export function engineFailed() {
  giveUp();
  translation.set({ state: 'error' });
  retryLater();
}
// 失敗したら時間を置いてやり直す。続けて失敗するときは、アプリに戻ってくるまで待つ
const RETRY_MS = 15000;
const MAX_FAILS = 3;
let fails = 0;
let retry: ReturnType<typeof setTimeout> | undefined;
let restart: () => void = () => send({ type: 'check' });
export function setEngineRestart(fn: () => void) {
  restart = fn;
}
function retryLater() {
  fails += 1;
  clearTimeout(retry);
  if (fails <= MAX_FAILS) retry = setTimeout(() => restart(), RETRY_MS);
}
export function engineResume() {
  fails = 0;
  if (!translation.get().on || translation.get().state !== 'error') return;
  clearTimeout(retry);
  restart();
}
export function onEngineMessage(raw: unknown) {
  let m = raw as Record<string, unknown> | null;
  if (typeof raw === 'string') {
    try {
      m = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
  }
  if (!m || typeof m !== 'object' || m.channel !== TRANSLATE_CHANNEL || m.v !== 1) return;
  if (m.type === 'ready') return send({ type: 'check' });
  if (m.type === 'partial' && typeof m.id === 'number' && typeof m.text === 'string') {
    if (waiting.has(m.id)) onResult(m.id, m.text, true);
    return;
  }
  if (m.type === 'result' && typeof m.id === 'number') {
    if (typeof m.text === 'string') fails = 0;
    if (waiting.delete(m.id)) onResult(m.id, typeof m.text === 'string' ? m.text : null, false);
    return;
  }
  if (m.type !== 'state') return;
  const state = m.state as EngineState;
  translation.set({ state, loaded: typeof m.loaded === 'number' ? m.loaded : 0 });
  if (state === 'error') {
    giveUp();
    retryLater();
  }
  if (state === 'none') {
    if (removing) {
      removing = false;
      translation.set({ on: false });
    } else send({ type: 'load' }); // オンのまま中断した取得は続きから
  }
}

// ---- 設定から
export function setTranslationOn(on: boolean) {
  void AsyncStorage.setItem(KEY, on ? '1' : '0').catch(() => undefined);
  if (on) return translation.set({ on: true, state: 'none', loaded: 0 });
  giveUp();
  if (!poster) return translation.set({ on: false });
  removing = true;
  send({ type: 'remove' });
}
