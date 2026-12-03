// レシートの撮影・選択（Web）：<input type=file> で画像を受け取り、ネイティブと同じ stageReceipt に渡す。
// capture 属性付きならスマホではカメラが直接開く。クリックはユーザー操作の中で同期的に呼ぶ必要がある。
import { toast } from '@/components/Toast';
import { stageReceipt } from '@/lib/local';

function pick(fromLibrary: boolean): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    if (!fromLibrary) input.setAttribute('capture', 'environment');
    input.style.display = 'none';
    const done = (f: File | null) => {
      input.remove();
      resolve(f);
    };
    input.addEventListener('change', () => done(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => done(null));
    document.body.appendChild(input);
    input.click();
  });
}

export async function capture(fromLibrary: boolean) {
  try {
    const file = await pick(fromLibrary);
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    await img.decode();
    await stageReceipt(url, img.naturalWidth, img.naturalHeight);
  } catch {
    toast('レシートを端末に保存できませんでした');
  }
}
