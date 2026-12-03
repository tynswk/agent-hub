// レシート画像の送信（Web）：控えの data URL を Blob に戻し、FormData（field `file`、`job_key`）で POST する。
// 進捗を取るため fetch ではなく XMLHttpRequest の upload.onprogress を使う。同一オリジンなので Cookie・本人ヘッダはそのまま通る。
export type UploadResult = { status: number; body: string };

export async function sendReceiptFile(
  url: string,
  fileUri: string,
  jobKey: string,
  onProgress?: (ratio: number) => void,
): Promise<UploadResult | null> {
  const blob = await (await fetch(fileUri)).blob();
  const form = new FormData();
  form.append('job_key', jobKey);
  form.append('file', blob, `${jobKey}.jpg`);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => resolve({ status: xhr.status, body: xhr.responseText });
    xhr.onerror = () => reject(new Error('送信できませんでした'));
    xhr.onabort = () => resolve(null);
    xhr.send(form);
  });
}
