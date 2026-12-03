// レシート画像の控え（Web）：canvas で長辺 2400px の JPEG にし、data URL として控え（localStorage）に入れる。
// expo-file-system は Web に実装がないため。控えは送信待ちの数枚なので localStorage の容量で足りる。
export async function saveReceiptImage(srcUri: string, w: number, h: number, _key: string): Promise<string> {
  const img = new Image();
  img.src = srcUri;
  await img.decode();
  const sw = w || img.naturalWidth;
  const sh = h || img.naturalHeight;
  const k = Math.min(1, 2400 / Math.max(sw, sh));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(sw * k);
  canvas.height = Math.round(sh * k);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas を使えません');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  if (srcUri.startsWith('blob:')) URL.revokeObjectURL(srcUri);
  return canvas.toDataURL('image/jpeg', 0.85);
}

export function deleteReceiptImage(_uri: string) {
  // data URL は控えの JSON に入っているだけなので、控えから外せば消える
}
