// 画面が見えている間の定期確認。Wi-Fi（と有線）は15秒、それ以外（モバイル回線など）は60秒ごと。
// 呼ぶ側は useFocusEffect の中で startPoll し、戻り値で止める（別タブ・上にビューア・裏に回った間は走らない）。
import NetInfo from '@react-native-community/netinfo';
import { AppState } from 'react-native';

const FAST = 15_000;
const SLOW = 60_000;

let fast = true;
let watching = false;
function watch() {
  if (watching) return;
  watching = true;
  NetInfo.addEventListener((s) => {
    fast = s.type === 'wifi' || s.type === 'ethernet';
  });
}

export function startPoll(fn: () => void | Promise<void>): () => void {
  watch();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let alive = true;
  const next = () => {
    if (!alive) return;
    timer = setTimeout(async () => {
      if (AppState.currentState === 'active') {
        try {
          await fn();
        } catch (e) {
          console.warn('poll', e);
        }
      }
      next();
    }, fast ? FAST : SLOW);
  };
  next();
  return () => {
    alive = false;
    clearTimeout(timer);
  };
}
