// Host に置かれた BLE の作業を取りに行って実行する（Host の ADR-0018）。画面は持たない。
// アイコン長押しの「ワイヤレス復旧」は通信なしで、保存済みのファームを書き込む。
import * as FileSystem from 'expo-file-system/legacy';
import { Alert, AppState, Platform } from 'react-native';
import { toast } from '@/components/Toast';
import { API_BASE, ApiError, apiPost } from '@/lib/api';
import { getHubAuthHeaders } from '@/lib/hubAuth';
import { setWirelessBusy, wirelessBusy } from './busy';
import { BOOT_NAME, checkFirmware, MACHINES, runUart, updateFirmware, type Firmware, type Report, type Target } from './dfu';
import { bleLink, fromBase64 } from './link';

const POLL_MS = 5000;
const SESSION = Math.random().toString(36).slice(2) + Date.now().toString(36);
const DEVICE = Platform.OS === 'ios' && Platform.isPad ? 'ipad' : 'iphone';

type Packed = { target: Target; tag: string; bin: string; init: string };
type Job = { id: string; op: 'scan' | 'uart' | 'dfu' | 'store'; payload: Record<string, unknown> };

const unpack = (p: Packed): Firmware => ({
  target: p.target,
  tag: p.tag,
  bin: fromBase64(p.bin),
  init: fromBase64(p.init),
});

const savedPath = (t: Target) => `${FileSystem.documentDirectory}wireless/${t}.json`;

async function loadSaved(t: Target): Promise<Packed | null> {
  try {
    return JSON.parse(await FileSystem.readAsStringAsync(savedPath(t))) as Packed;
  } catch {
    return null;
  }
}

async function save(p: Packed): Promise<void> {
  checkFirmware(unpack(p));
  await FileSystem.makeDirectoryAsync(`${FileSystem.documentDirectory}wireless/`, { intermediates: true }).catch(() => {});
  await FileSystem.writeAsStringAsync(savedPath(p.target), JSON.stringify(p));
}

async function exclusive<T>(work: () => Promise<T>): Promise<T> {
  setWirelessBusy(true);
  await bleLink!.keepAwake(true);
  try {
    return await work();
  } finally {
    await bleLink!.keepAwake(false).catch(() => {});
    setWirelessBusy(false);
  }
}

async function execute(job: Job, r: Report): Promise<unknown> {
  const link = bleLink!;
  const p = job.payload;
  switch (job.op) {
    case 'scan': {
      const ms = Number(p.waitMs) || 8000;
      return { found: await link.find([...MACHINES, BOOT_NAME], [], ms, ms) };
    }
    case 'uart':
      return runUart(
        link,
        {
          target: p.target as Target,
          commands: p.commands as string[],
          waitMs: Number(p.waitMs) || 60_000,
          seconds: Number(p.seconds) || 0,
        },
        r,
      );
    case 'dfu':
      return updateFirmware(
        link,
        unpack(p as unknown as Packed),
        { waitMs: Number(p.waitMs) || 120_000, recover: p.recover === true },
        r,
      );
    case 'store':
      await save(p as unknown as Packed);
      return { saved: p.tag };
  }
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

async function run(job: Job): Promise<void> {
  const url = `/api/ble/jobs/${job.id}/events`;
  let logs: string[] = [`${DEVICE} で開始`];
  let progress: number | undefined;
  let sending = false;
  // 途中経過は届かなくてもよい。落とした行は次の回に載せる
  const flush = async () => {
    if (sending || (!logs.length && progress === undefined)) return;
    sending = true;
    const [l, pr] = [logs, progress];
    logs = [];
    progress = undefined;
    try {
      await apiPost(url, { session: SESSION, logs: l, progress: pr });
    } catch {
      logs = [...l, ...logs];
      progress ??= pr;
    } finally {
      sending = false;
    }
  };
  const timer = setInterval(() => void flush(), 1000);
  void flush();
  let end: { status: 'done' | 'failed'; result: unknown };
  try {
    const result = await exclusive(() =>
      execute(job, { log: (s) => logs.push(s), progress: (n) => (progress = Math.round(n * 1000) / 1000) }),
    );
    end = { status: 'done', result };
  } catch (e) {
    end = { status: 'failed', result: { message: message(e) } };
  }
  clearInterval(timer);
  while (sending) await sleep(100);
  // 結果は届くまで送り直す。Host が作業を忘れていたら（再起動など）あきらめる
  for (let wait = 1000; ; wait = Math.min(wait * 2, 30_000)) {
    try {
      await apiPost(url, { session: SESSION, logs, progress, ...end });
      return;
    } catch (e) {
      if (e instanceof ApiError && [400, 404, 409].includes(e.status)) return;
      await sleep(wait);
    }
  }
}

async function claim(): Promise<Job | null> {
  // 仕事が無いとき（204）は本文が空なので、apiPost は使わない
  const res = await fetch(`${API_BASE}/api/ble/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getHubAuthHeaders() },
    body: JSON.stringify({ device: DEVICE, session: SESSION }),
  });
  return res.status === 200 ? ((await res.json()) as Job) : null;
}

let started = false;

export function startWirelessAgent(): void {
  if (!bleLink || started || process.env.EXPO_PUBLIC_MOCK_WRITES === '1') return;
  started = true;
  void (async () => {
    for (;;) {
      if (AppState.currentState === 'active' && !wirelessBusy()) {
        try {
          const job = await claim();
          if (job) {
            await run(job);
            continue;
          }
        } catch {
          // 圏外・Host 停止中は次の回に任せる
        }
      }
      await sleep(POLL_MS);
    }
  })();
}

async function recover(p: Packed): Promise<void> {
  try {
    let last = 0;
    await exclusive(() =>
      updateFirmware(
        bleLink!,
        unpack(p),
        { waitMs: 120_000, recover: true },
        {
          log: toast,
          progress: (n) => {
            if (Date.now() - last < 1000) return;
            last = Date.now();
            toast(`${p.target} ${Math.round(n * 100)}%`);
          },
        },
      ),
    );
    toast(`${p.target} を ${p.tag} に戻しました`);
  } catch (e) {
    Alert.alert('復旧できませんでした', message(e));
  }
}

export async function startRecovery(): Promise<void> {
  if (!bleLink || wirelessBusy()) return;
  const saved = (await Promise.all((['RX', 'TX'] as const).map(loadSaved))).filter((p) => p !== null);
  if (!saved.length) {
    Alert.alert('保存済みのファームがありません');
    return;
  }
  // 更新モードの機体は RX と TX を見分けられないので、直す1台だけに電源を入れてもらう
  Alert.alert('ワイヤレス復旧', '直す1台だけ電源を入れてください', [
    ...saved.map((p) => ({ text: `${p.target}（${p.tag}）`, onPress: () => void recover(p) })),
    { text: 'キャンセル', style: 'cancel' as const },
  ]);
}
