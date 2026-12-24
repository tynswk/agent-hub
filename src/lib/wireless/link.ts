import { BleLink } from '../../../modules/ble-link/src';
import type { Link } from './dfu';

export function toBase64(d: Uint8Array): string {
  let s = '';
  for (let i = 0; i < d.length; i += 0x2000) s += String.fromCharCode(...d.subarray(i, i + 0x2000));
  return btoa(s);
}

export function fromBase64(s: string): Uint8Array {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

const native = BleLink;

// ネイティブモジュールが無い環境（Web・旧版の IPA）では null
export const bleLink: (Link & { keepAwake: (on: boolean) => Promise<void> }) | null = native && {
  find: (names, services, timeoutMs, settleMs) => native.find(names, services, timeoutMs, settleMs),
  connect: (id, timeoutMs) => native.connect(id, timeoutMs),
  subscribe: (id, char) => native.subscribe(id, char),
  write: (id, char, data) => native.write(id, char, toBase64(data)),
  stream: (id, char, data, chunk) => native.stream(id, char, toBase64(data), chunk),
  disconnect: (id) => native.disconnect(id),
  keepAwake: (on) => native.keepAwake(on),
  onNotify: (fn) => {
    const s = native.addListener('onNotify', (e) => fn(e.id, e.char, fromBase64(e.data)));
    return () => s.remove();
  },
  onDisconnect: (fn) => {
    const s = native.addListener('onDisconnect', (e) => fn(e.id, e.message));
    return () => s.remove();
  },
  sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
};
