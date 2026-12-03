// 端末側の控えの保存先（ネイティブ：expo-sqlite）。Web は outboxDb.web.ts（localStorage）に差し替わる。
import * as SQLite from 'expo-sqlite';
import type { ManualPayload } from '@/lib/kakeibo';

export type ReceiptRow = { key: string; uri: string; ts: number };
export type ManualRow = { payload: ManualPayload; needsCategory: boolean };

let dbp: Promise<SQLite.SQLiteDatabase> | null = null;
function db() {
  if (!dbp) {
    dbp = (async () => {
      const d = await SQLite.openDatabaseAsync('kakeibo-outbox.db');
      await d.execAsync(`
        CREATE TABLE IF NOT EXISTS receipts (key TEXT PRIMARY KEY, uri TEXT NOT NULL, ts INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY);
        CREATE TABLE IF NOT EXISTS manual (mid TEXT PRIMARY KEY, payload TEXT NOT NULL, needs_category INTEGER NOT NULL DEFAULT 0);
      `);
      return d;
    })();
  }
  return dbp;
}

export async function putReceipt(rec: ReceiptRow) {
  const d = await db();
  await d.runAsync('INSERT OR REPLACE INTO receipts (key, uri, ts) VALUES (?, ?, ?)', [rec.key, rec.uri, rec.ts]);
}
export async function delReceipt(key: string) {
  const d = await db();
  await d.runAsync('DELETE FROM receipts WHERE key = ?', [key]);
}
export async function addJob(id: string) {
  const d = await db();
  await d.runAsync('INSERT OR IGNORE INTO jobs (id) VALUES (?)', [id]);
}
export async function delJob(id: string) {
  const d = await db();
  await d.runAsync('DELETE FROM jobs WHERE id = ?', [id]);
}
export async function putManual(rec: ManualRow) {
  const d = await db();
  await d.runAsync('INSERT OR REPLACE INTO manual (mid, payload, needs_category) VALUES (?, ?, ?)', [
    rec.payload.mid,
    JSON.stringify(rec.payload),
    rec.needsCategory ? 1 : 0,
  ]);
}
export async function delManual(mid: string) {
  const d = await db();
  await d.runAsync('DELETE FROM manual WHERE mid = ?', [mid]);
}
export async function loadAll(): Promise<{ receipts: ReceiptRow[]; jobs: string[]; manual: ManualRow[] }> {
  const d = await db();
  const receipts = await d.getAllAsync<ReceiptRow>('SELECT key, uri, ts FROM receipts ORDER BY ts');
  const jobs = (await d.getAllAsync<{ id: string }>('SELECT id FROM jobs')).map((r) => r.id);
  const manual = (
    await d.getAllAsync<{ payload: string; needs_category: number }>('SELECT payload, needs_category FROM manual')
  ).map((r) => ({
    payload: JSON.parse(r.payload) as ManualPayload,
    needsCategory: !!r.needs_category,
  }));
  return { receipts, jobs, manual };
}
