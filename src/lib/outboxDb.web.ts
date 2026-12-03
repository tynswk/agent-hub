// Web 版の控え保存先。expo-sqlite の Web 実装（wa-sqlite + OPFS）は wasm 配信と COOP/COEP ヘッダが要るため使わず、
// localStorage に JSON で置く。量は送信待ちの数件なので十分。API は outboxDb.ts と同じ。
import type { ManualRow, ReceiptRow } from './outboxDb';
export type { ManualRow, ReceiptRow } from './outboxDb';

const K = 'ah_outbox_v1';
type Box = { receipts: ReceiptRow[]; jobs: string[]; manual: ManualRow[] };

function read(): Box {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(K) ?? 'null') as Box | null;
    if (v) return { receipts: v.receipts ?? [], jobs: v.jobs ?? [], manual: v.manual ?? [] };
  } catch {
    // 壊れていれば空から
  }
  return { receipts: [], jobs: [], manual: [] };
}
function write(b: Box) {
  try {
    globalThis.localStorage?.setItem(K, JSON.stringify(b));
  } catch {
    // 保存できない環境（プライベートモード等）はメモリ上の状態だけで動く
  }
}
function edit(f: (b: Box) => void) {
  const b = read();
  f(b);
  write(b);
}

export async function putReceipt(rec: ReceiptRow) {
  edit((b) => {
    b.receipts = [...b.receipts.filter((r) => r.key !== rec.key), rec].sort((x, y) => x.ts - y.ts);
  });
}
export async function delReceipt(key: string) {
  edit((b) => {
    b.receipts = b.receipts.filter((r) => r.key !== key);
  });
}
export async function addJob(id: string) {
  edit((b) => {
    if (!b.jobs.includes(id)) b.jobs.push(id);
  });
}
export async function delJob(id: string) {
  edit((b) => {
    b.jobs = b.jobs.filter((j) => j !== id);
  });
}
export async function putManual(rec: ManualRow) {
  edit((b) => {
    b.manual = [...b.manual.filter((m) => m.payload.mid !== rec.payload.mid), rec];
  });
}
export async function delManual(mid: string) {
  edit((b) => {
    b.manual = b.manual.filter((m) => m.payload.mid !== mid);
  });
}
export async function loadAll(): Promise<Box> {
  return read();
}
