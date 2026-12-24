import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

export type NativeFound = { id: string; name: string; rssi: number; services: string[] };
type Sub = { remove: () => void };

export type BleLinkNative = {
  // names か services のどれかに合うものを探す（両方空なら全部）。最初の1台から settleMs 待って返す
  find(names: string[], services: string[], timeoutMs: number, settleMs: number): Promise<NativeFound[]>;
  connect(id: string, timeoutMs: number): Promise<{ chars: string[]; maxWrite: number }>;
  subscribe(id: string, char: string): Promise<void>;
  write(id: string, char: string, base64: string): Promise<void>;
  stream(id: string, char: string, base64: string, chunk: number): Promise<void>;
  disconnect(id: string): Promise<void>;
  keepAwake(on: boolean): Promise<void>;
  addListener(event: 'onNotify', fn: (e: { id: string; char: string; data: string }) => void): Sub;
  addListener(event: 'onDisconnect', fn: (e: { id: string; message: string }) => void): Sub;
};

// Web・Android・モジュールを含まない旧版の IPA では null
export const BleLink: BleLinkNative | null =
  Platform.OS === 'ios' ? requireOptionalNativeModule<BleLinkNative>('BleLink') : null;
