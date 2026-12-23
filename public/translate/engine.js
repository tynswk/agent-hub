// 思考を日本語にする翻訳エンジン（docs/SPEC.md「思考の日本語表示」）。見えない画面として動き、訳すのも保存もこの端末の中だけ。
// 受け取る: check / load / run{id,text} / clear / remove　　送る: state{state,loaded,total,error} / partial{id,text}（1文そろうたび、そこまでの全文）/ result{id,text}
import { Wllama } from './wllama/index.js';

// 版を固定する（main は中身が変わりうる）
const MODEL =
  'https://huggingface.co/pfnet/plamo-3-translate-0.8b-GGUF/resolve/437115d67f543bcf630eac1cdc0735f8cdee4b2e/plamo-3-translate-0.8b-Q4_K_M.gguf';
const TOTAL = 573126848;
// 使わなければメモリから外すまでの時間。見ている間は長く、裏に回っている間は短く
const IDLE_MS = 15 * 60 * 1000;
const HIDDEN_MS = 3 * 60 * 1000;
const STALL = { gpu: 15, cpu: 120, load: 90 }; // 秒。この間なにも進まなければ、止まったとみなして作り直す
const PIECE = 700; // 長い段落はこの文字数を目安に文の切れ目で分けて訳す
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
let onGpu = false;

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
// 画面が裏に回って止まっていた時間は数えない（時計ではなく、動いていた秒数で測る）
function watch(seconds, onStall) {
  let quiet = 0;
  const t = setInterval(() => {
    if (++quiet < seconds) return;
    clearInterval(t);
    onStall();
  }, 1000);
  return { alive: () => (quiet = 0), stop: () => clearInterval(t) };
}
async function open(gpu) {
  const w = make();
  onGpu = gpu;
  const dog = watch(STALL.load, () => void w.exit().catch(() => undefined));
  try {
    await w.loadModelFromUrl(MODEL, {
      n_ctx: 2048,
      n_gpu_layers: gpu ? 99 : 0,
      progressCallback: ({ loaded, total }) => {
        dog.alive();
        if (state === 'download') setState('download', { loaded, total });
      },
    });
    return w;
  } catch (e) {
    await w.exit().catch(() => undefined);
    throw e;
  } finally {
    dog.stop();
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
  }, document.hidden ? HIDDEN_MS : IDLE_MS);
}
document.addEventListener('visibilitychange', () => {
  if (engine) rest();
});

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
function pieces(text) {
  const list = window.Intl?.Segmenter
    ? Array.from(new Intl.Segmenter('en', { granularity: 'sentence' }).segment(text), (x) => x.segment)
    : text.split(/(?<=\n)/);
  const out = [''];
  for (const s of list.flatMap((x) => x.match(/[\s\S]{1,1400}/g) || [])) {
    if (out[out.length - 1] && out[out.length - 1].length + s.length > PIECE) out.push('');
    out[out.length - 1] += s;
  }
  return out.filter((x) => x.trim());
}
async function piece(text, onPart) {
  const w = await load();
  rest();
  const dog = watch(onGpu ? STALL.gpu : STALL.cpu, () => void unload());
  let out = '';
  let end = null;
  let shown = '';
  try {
    const chunks = await w.createCompletion({
      stream: true,
      prompt: prompt(text.trim()),
      temperature: 0,
      max_tokens: Math.min(900, 80 + text.length),
      stop: ['<|plamo:tag|>', '<|plamo:bos|>'],
    });
    for await (const chunk of chunks) {
      dog.alive();
      const c = chunk.choices[0];
      if (!c) continue;
      out += c.text || '';
      end = c.finish_reason || end;
      const part = whole(out);
      if (part.length > shown.length) onPart((shown = part));
    }
  } finally {
    dog.stop();
  }
  return end === 'length' ? '' : out.trim(); // 途中で切れた訳は出さない
}
async function translate(text, onPart) {
  const hit = await recall(text);
  if (hit) return hit;
  let done = '';
  for (const p of pieces(text)) {
    const part = (s) => onPart(done + s);
    // 止まった・壊れたときは、エンジンを作り直して1回だけやり直す
    const ja = await piece(p, part).catch(async () => {
      await unload();
      return piece(p, part);
    });
    if (!ja) return null;
    done += ja + (/\n\s*$/.test(p) ? '\n' : '');
  }
  const ja = done.trim();
  if (ja) await remember(text, ja);
  return ja || null;
}
async function pump() {
  if (busy) return;
  busy = true;
  try {
    while (queue.length) {
      const { id, text } = queue.shift();
      const ja = await translate(text, (part) => send('partial', { id, text: part })).catch(() => null);
      if (!ja && engine) await unload(); // 次の段落に不調を持ち越さない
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
