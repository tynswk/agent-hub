// レシート画像の控え（ネイティブ）：長辺 2400px の JPEG にして documentDirectory/receipts/ に置く。
import * as FileSystem from 'expo-file-system/legacy';
import * as ImageManipulator from 'expo-image-manipulator';

const RECEIPT_DIR = (FileSystem.documentDirectory ?? '') + 'receipts/';

export async function saveReceiptImage(srcUri: string, w: number, h: number, key: string): Promise<string> {
  const long = Math.max(w, h);
  const ctx = ImageManipulator.ImageManipulator.manipulate(srcUri);
  if (long > 2400) {
    const k = 2400 / long;
    ctx.resize(w >= h ? { width: Math.round(w * k) } : { height: Math.round(h * k) });
  }
  const img = await ctx.renderAsync();
  const out = await img.saveAsync({
    format: ImageManipulator.SaveFormat.JPEG,
    compress: 0.85,
  });
  await FileSystem.makeDirectoryAsync(RECEIPT_DIR, {
    intermediates: true,
  }).catch(() => {});
  const dest = `${RECEIPT_DIR}${key}.jpg`;
  await FileSystem.copyAsync({ from: out.uri, to: dest });
  return dest;
}

export function deleteReceiptImage(uri: string) {
  FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
}
