// node --test src/lib/wireless/__tests__/dfu.test.mjs
// 偽の機体（アプリ＋ブートローダー）に対して、更新と UART の手順を確かめる。
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import { checkFirmware, crc16, runUart, updateFirmware } from '../dfu.ts';

const enc = (s) => Uint8Array.from(Buffer.from(s, 'latin1'));

function firmware(target, tag, size = 10_000) {
  const bin = new Uint8Array(size).map((_, i) => (i * 7) & 0xff);
  bin.set(enc(`WL-${target}-TEST\0OTA-RECOVERY-v1\0${tag}\0`), 500);
  const crc = crc16(bin);
  return { target, tag, bin, init: Uint8Array.from([0x52, 0, 255, 255, 255, 255, 255, 255, 1, 0, 0x23, 1, crc & 255, crc >> 8]) };
}

class Fake {
  constructor(devices, opt = {}) {
    this.devices = devices.map((d) => ({ mode: 'app', tag: 's1', active: false, ...d }));
    this.opt = { maxWrite: 182, ...opt };
    this.sent = [];
  }
  sleep = async () => {};
  onNotify = (f) => ((this.nf = f), () => {});
  onDisconnect = (f) => ((this.df = f), () => {});
  name = (d) => (d.mode === 'boot' ? 'AdaDFU' : `WL-${d.t}-TEST`);
  id = (d) => `${d.t}-${d.mode}`;
  dev = (id) => this.devices.find((d) => this.id(d) === id);
  find = async (names) =>
    this.devices.filter((d) => names.includes(this.name(d))).map((d) => ({ id: this.id(d), name: this.name(d), rssi: -50 }));
  connect = async (id) => {
    const d = this.dev(id);
    assert.ok(d, `いない機体 ${id}`);
    const chars =
      d.mode === 'boot'
        ? ['00001531-1212-efde-1523-785feabcd123', '00001532-1212-efde-1523-785feabcd123']
        : ['6e400002-b5a3-f393-e0a9-e50e24dcca9e', '6e400003-b5a3-f393-e0a9-e50e24dcca9e'];
    return { chars, maxWrite: this.opt.maxWrite };
  };
  disconnect = async () => {};
  notify = (id, char, bytes) => setImmediate(() => this.nf(id, char, Uint8Array.from(bytes)));
  subscribe = async (id, char) => {
    const d = this.dev(id);
    if (d.mode === 'app') this.notify(id, char, enc(`[${d.tag}] ${d.t === 'RX' ? 'dock=ON' : 'PWR=NA'}\n`));
  };
  write = async (id, char, data) => {
    const d = this.dev(id);
    const cp = '00001531-1212-efde-1523-785feabcd123';
    if (d.mode === 'app') {
      const s = Buffer.from(data).toString('latin1');
      this.sent.push(s);
      if (s === 'dfu') {
        d.mode = 'boot';
        this.df(id, 'reset');
        throw new Error('disconnected');
      }
      if (s === 'mode?\n') this.notify(id, char, enc('MODE normal\n'));
      if (s === 'wake rx\n') setImmediate(() => this.df(id, 'reset'));
      return;
    }
    if (char !== cp) {
      d.size = new DataView(data.buffer, data.byteOffset).getUint32(8, true);
      d.got = [];
      this.notify(id, cp, [0x10, 1, d.active ? 2 : 1]);
      return;
    }
    if (data[0] === 2 && data[1] === 0) d.phase = 'init';
    if (data[0] === 2 && data[1] === 1) this.notify(id, cp, [0x10, 2, 1]);
    if (data[0] === 8) d.prn = data[1];
    if (data[0] === 3) Object.assign(d, { phase: 'data', n: 0 });
    if (data[0] === 4) {
      const ok = crc16(Uint8Array.from(d.got)) === (d.init.at(-2) | (d.init.at(-1) << 8));
      this.notify(id, cp, [0x10, 4, ok ? 1 : 5]);
    }
    if (data[0] === 5) {
      d.mode = 'app';
      d.tag = this.opt.bootsAs ?? /OTA-RECOVERY-v1\0(\w+)\0/.exec(Buffer.from(d.got).toString('latin1'))[1];
    }
    if (data[0] === 6) d.active = false;
  };
  stream = async (id, _char, data, chunk) => {
    const d = this.dev(id);
    const cp = '00001531-1212-efde-1523-785feabcd123';
    if (d.phase === 'init') return void (d.init = data);
    assert.equal(chunk % 4, 0);
    for (let i = 0; i < data.length; i += chunk) {
      d.got.push(...data.subarray(i, i + chunk));
      if (this.opt.dropAt && d.got.length > this.opt.dropAt) return this.df(id, '圏外');
      if (++d.n % d.prn === 0) {
        const b = Buffer.alloc(5, 0x11);
        b.writeUInt32LE(d.got.length, 1);
        this.notify(id, cp, b);
      }
    }
    if (d.got.length === d.size) this.notify(id, cp, [0x10, 3, 1]);
  };
}

const quiet = { log() {} };
const opt = { waitMs: 1000 };

test('更新して新しい版の起動まで確かめる', async () => {
  // 長さは、最後の区切りがちょうど 8 個で終わる場合と端数の両方、1回の量は iPhone と PC の両方
  for (const maxWrite of [20, 182, 244, 512])
    for (const size of [10_000, 180 * 8 * 5, 244 * 8 * 3, 180 * 8 * 5 + 4]) {
      const f = new Fake([{ t: 'RX' }, { t: 'TX' }], { maxWrite });
      const steps = [];
      const r = { log() {}, progress: (n) => steps.push(n) };
      assert.deepEqual(await updateFirmware(f, firmware('RX', 's2', size), opt, r), { tag: 's2' });
      assert.equal(steps.at(-1), 1);
      assert.equal(f.devices[1].tag, 's1');
    }
});

test('前の転送が残っていたら1回だけやり直す', async () => {
  const f = new Fake([{ t: 'TX', active: true }]);
  assert.equal((await updateFirmware(f, firmware('TX', 's2'), opt, quiet)).tag, 's2');
});

test('更新モードの機体：黙って書かない・復旧なら書く・2台なら止める', async () => {
  const one = new Fake([{ t: 'RX', mode: 'boot' }]);
  await assert.rejects(updateFirmware(one, firmware('RX', 's2'), opt, quiet), /すでにあります/);
  assert.equal((await updateFirmware(one, firmware('RX', 's2'), { ...opt, recover: true }, quiet)).tag, 's2');
  const two = new Fake([{ t: 'RX', mode: 'boot' }, { t: 'TX', mode: 'boot' }]);
  await assert.rejects(updateFirmware(two, firmware('RX', 's2'), { ...opt, recover: true }, quiet), /2台/);
});

test('失敗を成功と報告しない', async () => {
  await assert.rejects(updateFirmware(new Fake([]), firmware('RX', 's2'), opt, quiet), /見つかりません/);
  await assert.rejects(updateFirmware(new Fake([{ t: 'RX' }], { dropAt: 5000 }), firmware('RX', 's2'), opt, quiet), /切断/);
  await assert.rejects(updateFirmware(new Fake([{ t: 'RX' }], { bootsAs: 's1' }), firmware('RX', 's2'), opt, quiet), /別の版/);
});

test('取り違えと破損を送る前に止める', () => {
  const fw = firmware('RX', 's2');
  assert.throws(() => checkFirmware({ ...fw, target: 'TX' }), /TX 用/);
  assert.throws(() => checkFirmware({ ...fw, tag: 's9' }), /版名/);
  const bin = fw.bin.slice();
  bin[3] ^= 1;
  assert.throws(() => checkFirmware({ ...fw, bin }), /CRC/);
  assert.equal(crc16(enc('123456789')), 0x29b1);
});

test('UART：応答を集め、再起動で切れてもそこまでを返す', async () => {
  const o = { target: 'TX', waitMs: 1000, seconds: 0 };
  const a = await runUart(new Fake([{ t: 'TX' }]), { ...o, commands: ['mode?'] }, quiet);
  assert.deepEqual(a, { lines: ['[s1] PWR=NA', 'MODE normal'], disconnected: false });
  const b = await runUart(new Fake([{ t: 'TX' }]), { ...o, commands: ['wake rx'] }, quiet);
  assert.equal(b.disconnected, true);
  await assert.rejects(runUart(new Fake([{ t: 'TX' }]), { ...o, commands: ['dfu'] }, quiet), /更新の手順/);
});
