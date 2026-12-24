// BLE の作業中は、アプリの自動更新（OTA）による再読み込みを待たせる
let busy = false;
export const wirelessBusy = () => busy;
export const setWirelessBusy = (on: boolean) => {
  busy = on;
};
