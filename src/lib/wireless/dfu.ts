// ワイヤレスギター（nRF52840 2台）のファーム更新と UART。手順は PC 版 fw/tools/ota_dfu.py と同じ。
// BLE の実体は Link として受け取る（tests/ では偽の機体を渡す）。
export type Target = 'RX' | 'TX';
export type Found = { id: string; name: string; rssi: number };
export type Firmware = { target: Target; tag: string; bin: Uint8Array; init: Uint8Array };

export type Link = {
  find(names: string[], services: string[], timeoutMs: number, settleMs: number): Promise<Found[]>;
  connect(id: string, timeoutMs: number): Promise<{ chars: string[]; maxWrite: number }>;
  subscribe(id: string, char: string): Promise<void>;
  write(id: string, char: string, data: Uint8Array): Promise<void>;
  stream(id: string, char: string, data: Uint8Array, chunk: number): Promise<void>;
  disconnect(id: string): Promise<void>;
  onNotify(fn: (id: string, char: string, data: Uint8Array) => void): () => void;
  onDisconnect(fn: (id: string, message: string) => void): () => void;
  sleep(ms: number): Promise<void>;
};

export type Report = { log: (s: string) => void; progress?: (ratio: number) => void };

const NAMES: Record<Target, string> = { RX: 'WL-RX-TEST', TX: 'WL-TX-TEST' };
const HEAD: Record<Target, RegExp> = { RX: /^\[(\w+)\] dock=/, TX: /^\[(\w+)\] PWR=/ };
export const MACHINES = Object.values(NAMES);
export const BOOT_NAME = 'AdaDFU';
const CP = '00001531-1212-efde-1523-785feabcd123';
const PKT = '00001532-1212-efde-1523-785feabcd123';
const UART_RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
const UART_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
const PRN = 8;
const MARK = 'OTA-RECOVERY-v1';
const MAX_APP = 0xed000 - 0x27000;

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const text = (d: Uint8Array) => Array.from(d, (b) => String.fromCharCode(b)).join('');

function includes(hay: Uint8Array, needle: Uint8Array): boolean {
  for (let i = hay.indexOf(needle[0]); i >= 0; i = hay.indexOf(needle[0], i + 1)) {
    let k = 1;
    while (k < needle.length && hay[i + k] === needle[k]) k++;
    if (k === needle.length) return true;
  }
  return false;
}

export function crc16(data: Uint8Array): number {
  let crc = 0xffff;
  for (const b of data) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = ((crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff) >>> 0;
  }
  return crc;
}

// 起動コードまでの検査は PC の CLI が済ませている。ここでは取り違えと破損を止める。
export function checkFirmware(fw: Firmware): void {
  const { bin, init, target, tag } = fw;
  if (bin.length < 256 || bin.length > MAX_APP || bin.length % 4) throw new Error('ファームの長さが不正です');
  if (init.length < 2 || crc16(bin) !== (init[init.length - 2] | (init[init.length - 1] << 8)))
    throw new Error('ファームのCRCが合いません');
  if (!includes(bin, ascii(NAMES[target]))) throw new Error(`${target} 用のファームではありません`);
  if (!includes(bin, ascii(MARK))) throw new Error('復旧の仕組みが入っていないファームです');
  if (!/^\w+$/.test(tag) || !includes(bin, ascii(tag + '\0'))) throw new Error('版名がファームと合いません');
}

// 1台との接続。通知をためておき、順に取り出す。
class Conn {
  private queue: { char: string; data: Uint8Array }[] = [];
  private wake: (() => void) | null = null;
  private subs: (() => void)[];
  lost: string | null = null;
  maxWrite = 20;
  chars: string[] = [];

  private link: Link;
  readonly id: string;

  private constructor(link: Link, id: string) {
    this.link = link;
    this.id = id;
    this.subs = [
      link.onNotify((i, char, data) => {
        if (i !== id) return;
        this.queue.push({ char, data });
        this.wake?.();
      }),
      link.onDisconnect((i, message) => {
        if (i !== id) return;
        this.lost = message;
        this.wake?.();
      }),
    ];
  }

  static async open(link: Link, id: string, timeoutMs = 20_000): Promise<Conn> {
    const c = new Conn(link, id);
    try {
      const r = await link.connect(id, timeoutMs);
      c.maxWrite = r.maxWrite;
      c.chars = r.chars;
      return c;
    } catch (e) {
      await c.close();
      throw e;
    }
  }

  subscribe = (char: string) => this.link.subscribe(this.id, char);
  write = (char: string, data: Uint8Array | number[]) => this.link.write(this.id, char, Uint8Array.from(data));
  stream = (char: string, data: Uint8Array, chunk: number) => this.link.stream(this.id, char, data, chunk);

  // 次の通知。時間切れは null、切断は例外
  async next(timeoutMs: number): Promise<Uint8Array | null> {
    if (!this.queue.length && !this.lost) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await new Promise<void>((done) => {
        this.wake = done;
        timer = setTimeout(done, timeoutMs);
      });
      clearTimeout(timer);
      this.wake = null;
    }
    const n = this.queue.shift();
    if (n) return n.data;
    if (this.lost) throw new Error(`切断されました：${this.lost}`);
    return null;
  }

  async close(): Promise<void> {
    this.subs.forEach((f) => f());
    this.subs = [];
    await this.link.disconnect(this.id).catch(() => {});
  }
}

const findBoot = (link: Link, timeoutMs: number) => link.find([BOOT_NAME], [], timeoutMs, 3000);

async function findApp(link: Link, target: Target, waitMs: number): Promise<Found> {
  // RX の受付は電源投入後 3 秒だけなので、見つけたらすぐつなぐ（settle 0）
  const [hit] = await link.find([NAMES[target]], [], waitMs, 0);
  if (!hit) throw new Error(`${NAMES[target]} が見つかりません`);
  return hit;
}

class StillActive extends Error {}

async function transfer(link: Link, id: string, fw: Firmware, r: Report): Promise<void> {
  const c = await Conn.open(link, id);
  try {
    await link.sleep(1500);
    if (!c.chars.includes(CP) || !c.chars.includes(PKT)) throw new Error('更新の受け口がありません');
    await c.subscribe(CP);
    await link.sleep(500);
    // 本体は 4 バイト単位でしか受け取らない
    const chunk = Math.floor(Math.min(c.maxWrite, 244) / 4) * 4;
    r.log(`接続（1回 ${chunk} バイト）`);

    const expect = async (op: number, what: string, timeoutMs = 30_000) => {
      for (;;) {
        const d = await c.next(timeoutMs);
        if (!d) throw new Error(`${what}：応答がありません`);
        if (d[0] !== 0x10 || d[1] !== op) continue; // 途中経過の通知（0x11）は読み捨てる
        if (op === 1 && d[2] === 2) {
          await c.write(CP, [6]).catch(() => {}); // 前の転送が残っている。リセットしてやり直す
          await link.sleep(2000);
          throw new StillActive();
        }
        if (d[2] !== 1) throw new Error(`${what}：失敗（状態 ${d[2]}）`);
        return;
      }
    };

    const size = new Uint8Array(12);
    new DataView(size.buffer).setUint32(8, fw.bin.length, true);
    await c.write(CP, [1, 4]);
    await link.sleep(300);
    await c.write(PKT, size);
    await expect(1, '開始');
    await link.sleep(500);

    await c.write(CP, [2, 0]);
    await link.sleep(100);
    await c.stream(PKT, fw.init, 20);
    await link.sleep(200);
    await c.write(CP, [2, 1]);
    await expect(2, '情報の確認');

    await c.write(CP, [8, PRN, 0]);
    await c.write(CP, [3]);
    const step = chunk * PRN;
    for (let sent = 0; sent < fw.bin.length; ) {
      const part = fw.bin.subarray(sent, sent + step);
      await c.stream(PKT, part, chunk);
      sent += part.length;
      r.progress?.(sent / fw.bin.length);
      if (part.length < step || sent === fw.bin.length) break;
      const d = await c.next(10_000);
      if (!d) throw new Error(`転送：${sent} バイトで応答が止まりました`);
      const got = d.length === 5 && d[0] === 0x11 ? new DataView(d.buffer, d.byteOffset).getUint32(1, true) : -1;
      if (got !== sent) throw new Error(`転送：受信済みの量が合いません（${sent} / ${got}）`);
    }
    await expect(3, '転送');
    await link.sleep(2000);
    await c.write(CP, [4]);
    await expect(4, '検証');
    r.log('転送と検証が完了');
    await link.sleep(2000);
    await c.write(CP, [5]).catch(() => {}); // 直後に再起動して切れるのは正常
    await link.sleep(3000); // 先に切ると起動指示が反映されないことがある
  } finally {
    await c.close();
  }
}

// 起動中の版を UART の先頭行から読む
async function readTag(link: Link, target: Target, waitMs: number): Promise<{ tag: string; line: string }> {
  const { id } = await findApp(link, target, waitMs);
  const c = await Conn.open(link, id);
  try {
    await c.subscribe(UART_TX);
    let buf = '';
    const end = Date.now() + 12_000;
    while (Date.now() < end) {
      buf += text((await c.next(end - Date.now())) ?? new Uint8Array());
      for (const line of buf.split('\n').slice(0, -1)) {
        const m = HEAD[target].exec(line);
        if (m) return { tag: m[1], line };
      }
    }
    throw new Error('版の応答がありません');
  } finally {
    await c.close();
  }
}

export type DfuOptions = {
  waitMs: number; // 機体が現れるのを待つ時間
  recover?: boolean; // すでに更新モードの機体（AdaDFU）へ書いてよい。機種は見分けられない
};

export async function updateFirmware(link: Link, fw: Firmware, opt: DfuOptions, r: Report): Promise<{ tag: string }> {
  checkFirmware(fw);
  let boots = await findBoot(link, 3000);
  if (boots.length > 1) throw new Error('更新モードの機体が2台あります。片方の電源を切ってください');
  if (boots.length && !opt.recover)
    throw new Error('更新モードの機体がすでにあります。機種を確かめてから復旧として実行してください');
  if (!boots.length) {
    r.log(`${NAMES[fw.target]} を待っています`);
    const c = await Conn.open(link, (await findApp(link, fw.target, opt.waitMs)).id);
    try {
      if (!c.chars.includes(UART_RX)) throw new Error('UART がありません');
      r.log('更新モードへ切り替え');
      await c.write(UART_RX, ascii('dfu')).catch(() => {}); // 書いた直後のリセットで切れるのは正常
      await link.sleep(1000);
    } finally {
      await c.close();
    }
  }
  for (let attempt = 0; ; attempt++) {
    if (!boots.length) boots = await findBoot(link, 30_000);
    if (!boots.length) throw new Error('更新モードの機体が見つかりません');
    if (boots.length > 1) throw new Error('更新モードの機体が2台あります。片方の電源を切ってください');
    try {
      await transfer(link, boots[0].id, fw, r);
      break;
    } catch (e) {
      if (!(e instanceof StillActive) || attempt) {
        throw e instanceof StillActive ? new Error('前の転送が残っています。電源を入れ直してください') : e;
      }
      r.log('前の転送が残っていたため、リセットして再試行');
      await link.sleep(5000);
      boots = [];
    }
  }
  r.log('再起動を待っています');
  await link.sleep(3000);
  const { tag, line } = await readTag(link, fw.target, 25_000);
  if (tag !== fw.tag) throw new Error(`別の版が起動しています：${line}`);
  r.log(line);
  return { tag };
}

export type UartOptions = { target: Target; commands: string[]; waitMs: number; seconds: number };

// コマンドを順に送り、返ってきた行を集める。wake rx などの再起動で切れても、そこまでの行を返す。
export async function runUart(link: Link, o: UartOptions, r: Report): Promise<{ lines: string[]; disconnected: boolean }> {
  for (const cmd of o.commands)
    if (!/^[\x20-\x7e]{1,19}$/.test(cmd)) throw new Error(`送れないコマンドです：${cmd}`);
  if (o.commands.some((c) => c.includes('dfu'))) throw new Error('dfu は更新の手順からだけ送れます');
  r.log(`${NAMES[o.target]} を待っています`);
  const c = await Conn.open(link, (await findApp(link, o.target, o.waitMs)).id);
  let buf = '';
  let disconnected = false;
  try {
    if (!c.chars.includes(UART_RX) || !c.chars.includes(UART_TX)) throw new Error('UART がありません');
    r.log('接続');
    try {
      await c.subscribe(UART_TX);
      const read = async (ms: number) => {
        const end = Date.now() + ms;
        while (Date.now() < end) buf += text((await c.next(end - Date.now())) ?? new Uint8Array());
      };
      for (const cmd of o.commands) {
        await c.write(UART_RX, ascii(cmd + '\n'));
        await read(600);
      }
      await read(o.seconds * 1000);
    } catch (e) {
      if (!c.lost) throw e;
      disconnected = true;
    }
  } finally {
    await c.close();
  }
  return { lines: buf.split('\n').filter(Boolean), disconnected };
}
