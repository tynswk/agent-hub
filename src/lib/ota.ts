import * as Updates from 'expo-updates';
import { AppState } from 'react-native';
import { wirelessBusy } from '@/lib/wireless/busy';

let checking = false;

async function checkAndApply(): Promise<void> {
  if (__DEV__ || !Updates.isEnabled || checking || wirelessBusy()) return;
  checking = true;
  try {
    const res = await Updates.checkForUpdateAsync();
    if (res.isAvailable) {
      const fetched = await Updates.fetchUpdateAsync();
      // 取得中に BLE の作業が始まっていたら、切り替えは次の起動・復帰に回す
      if (fetched.isNew && !wirelessBusy()) {
        await Updates.reloadAsync();
      }
    }
  } catch {
    // オフライン・Tailscale 未接続時は黙って次回に回す
  } finally {
    checking = false;
  }
}

/**
 * 起動直後・フォアグラウンド復帰時に OTA 更新を確認し、新しい版があれば自動で切り替える。
 */
export function startOtaWatcher(): () => void {
  if (__DEV__ || !Updates.isEnabled) return () => {};
  void checkAndApply();
  let prev = AppState.currentState;
  const sub = AppState.addEventListener('change', (next) => {
    if (prev !== 'active' && next === 'active') {
      void checkAndApply();
    }
    prev = next;
  });
  return () => sub.remove();
}
