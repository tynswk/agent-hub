// 思考を日本語にする翻訳エンジン（docs/SPEC.md「思考の日本語表示」）。見えない画面として動き、訳すのも保存もこの端末の中だけ。
// 受け取る: check / load / run{id,text} / clear / remove　　送る: state{state,loaded,total,error} / partial{id,text}（1文そろうたび、そこまでの全文）/ result{id,text}
import { Wllama } from './wllama/index.js';

// 版を固定する（main は中身が変わりうる）
const MODEL =
  'https://huggingface.co/pfnet/plamo-3-translate-0.8b-GGUF/resolve/437115d67f543bcf630eac1cdc0735f8cdee4b2e/plamo-3-translate-0.8b-Q4_K_M.gguf';
const TOTAL = 573126848;
const IDLE_MS = 3 * 60 * 1000; // 使わなければメモリから外す
const KEEP = 2000; // 訳文の保存数
// 固有名詞の訳し間違いを防ぐ
const GLOSSARY = [
  ['Tokyo Institute of Technology', '東京工業大学'],
  ['Tokyo Tech', '東工大'],
  ['Institute of Science Tokyo', '東京科学大学'],
  ['Science Tokyo', '東京科学大学'],
  ['acknowledge', '了解したと伝える'],
];
const native = window.ReactNativeWebView;
const url = (p) => new URL(p, import.meta.url).href;

let engine = null; // 読み込み済みの Wllama
let loading = null;
let state = 'none'; // none（モデルなし）/ download / saved / loading / ready / error
let idle = 0;
let queue = [];
let busy = false;

function send(type, body) {
  const msg = { channel: 'hub-translate', v: 1, type, ...body };
  if (native) native.postMessage(JSON.stringify(msg));
  else window.parent.postMessage(msg, location.origin);
}
function setState(s, extra) {
  state = s;
  send('state', { state: s, total: TOTAL, ...extra });
}

// ---- 訳文の保存（同じ文は二度訳さない）
const db = new Promise((ok) => {
  const r = indexedDB.open('hub-translate', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('ja', { keyPath: 'k' }).createIndex('t', 't');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => ok(null);
});
async function store(mode, fn) {
  const d = await db;
  if (!d) return undefined;
  return new Promise((ok) => {
    const tx = d.transaction('ja', mode);
    const r = fn(tx.objectStore('ja'));
    tx.oncomplete = () => ok(r && r.result);
    tx.onerror = tx.onabort = () => ok(undefined);
  });
}
const recall = async (k) => (await store('readonly', (s) => s.get(k)))?.v;
async function remember(k, v) {
  await store('readwrite', (s) => s.put({ k, v, t: Date.now() }));
  const n = await store('readonly', (s) => s.count());
  if (n > KEEP) {
    await store('readwrite', (s) => {
      let left = n - KEEP;
      s.index('t').openCursor().onsuccess = (e) => {
        const c = e.target.result;
        if (c && left-- > 0) (c.delete(), c.continue());
      };
    });
  }
}

// ---- モデル
const make = () => {
  const w = new Wllama({ default: url('./wllama/wllama.wasm') }, { suppressNativeLog: true, allowOffline: true });
  w.setCompat({ wasm: url('./wllama/compat.wasm') });
  return w;
};
async function saved() {
  const m = await make().modelManager.getModels();
  return m.find((x) => x.url === MODEL) || null;
}
// CPU だけだと1本のスレッドでしか動かず、短い段落に20秒近くかかる。GPU が使えるときは必ず使う
const wantsGpu = () => !!navigator.gpu;
async function open(gpu) {
  const w = make();
  try {
    await w.loadModelFromUrl(MODEL, {
      n_ctx: 4096,
      n_gpu_layers: gpu ? 99 : 0,
      progressCallback: ({ loaded, total }) => {
        if (state === 'download') setState('download', { loaded, total });
      },
    });
    return w;
  } catch (e) {
    await w.exit().catch(() => undefined);
    throw e;
  }
}
function load() {
  if (engine) return Promise.resolve(engine);
  if (loading) return loading;
  loading = (async () => {
    setState((await saved()) ? 'loading' : 'download', { loaded: 0 });
    try {
      engine = wantsGpu() ? await open(true).catch(() => open(false)) : await open(false);
      navigator.storage?.persist?.().catch(() => undefined);
      setState('ready');
      rest();
      return engine;
    } catch (e) {
      setState('error', { error: String((e && e.message) || e).slice(0, 200) });
      throw e;
    } finally {
      loading = null;
    }
  })();
  return loading;
}
async function unload() {
  clearTimeout(idle);
  const w = engine;
  engine = null;
  if (w) await w.exit().catch(() => undefined);
}
function rest() {
  clearTimeout(idle);
  idle = setTimeout(async () => {
    if (busy) return rest();
    await unload();
    setState('saved');
  }, IDLE_MS);
}

// ---- 翻訳
const clean = (s) => s.replace(/<\|/g, '< |'); // 制御記号として読まれないように
function prompt(text) {
  const g = GLOSSARY.filter(([en]) => new RegExp(`\\b${en}\\b`).test(text));
  return (
    '<|plamo:tag|>dataset<|plamo:msg|>translation' +
    (g.length ? '<|plamo:tag|>glossary' + g.map(([en, ja]) => `<|plamo:index|>${en}<|plamo:item|>${ja}`).join('') : '') +
    `<|plamo:tag|>input<|plamo:msg|>${clean(text)}` +
    '<|plamo:tag|>output<|plamo:key|>lang<|plamo:val|>ja<|plamo:key|>form<|plamo:val|>plain<|plamo:msg|>'
  );
}
// 訳文のうち、文として終わっているところまで
const whole = (s) => (/^[\s\S]*(?:[。！？][」』）)]*|\n)/.exec(s) || [''])[0].trim();
async function translate(text, onPart) {
  const hit = await recall(text);
  if (hit) return hit;
  const w = await load();
  rest();
  const chunks = await w.createCompletion({
    stream: true,
    prompt: prompt(text),
    temperature: 0,
    max_tokens: Math.min(1500, 80 + text.length),
    stop: ['<|plamo:tag|>', '<|plamo:bos|>'],
  });
  let out = '';
  let end = null;
  let shown = '';
  for await (const chunk of chunks) {
    const c = chunk.choices[0];
    if (!c) continue;
    out += c.text || '';
    end = c.finish_reason || end;
    const part = whole(out);
    if (part.length > shown.length) onPart((shown = part));
  }
  const ja = out.trim();
  if (!ja || end === 'length') return null; // 途中で切れた訳は出さない
  await remember(text, ja);
  return ja;
}
async function pump() {
  if (busy) return;
  busy = true;
  try {
    while (queue.length) {
      const { id, text } = queue.shift();
      const ja = await translate(text, (part) => send('partial', { id, text: part })).catch(() => null);
      send('result', { id, text: ja });
    }
  } finally {
    busy = false;
  }
}

async function receive(m) {
  if (!m || m.channel !== 'hub-translate' || m.v !== 1) return;
  if (m.type === 'check') setState(engine ? 'ready' : (await saved()) ? 'saved' : 'none');
  else if (m.type === 'load') load().catch(() => undefined);
  else if (m.type === 'run' && typeof m.text === 'string') {
    queue.push({ id: m.id, text: m.text });
    pump();
  } else if (m.type === 'clear') queue = [];
  else if (m.type === 'remove') {
    queue = [];
    await unload();
    const f = await saved();
    if (f) await f.remove();
    setState('none');
  }
}
window.HubTranslate = { receive };
if (!native) {
  window.addEventListener('message', (e) => {
    if (e.origin === location.origin && e.source === window.parent) receive(e.data);
  });
}
send('ready', {});
