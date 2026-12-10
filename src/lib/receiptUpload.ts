// レシート画像の送信（ネイティブ）：iOS のバックグラウンドセッションで送り、アプリを閉じても OS が送信を続ける。
import * as FileSystem from 'expo-file-system/legacy';
import { getHubAuthHeaders } from '@/lib/hubAuth';

export type UploadResult = { status: number; body: string };

export async function sendReceiptFile(
  url: string,
  fileUri: string,
  jobKey: string,
  onProgress?: (ratio: number) => void,
): Promise<UploadResult | null> {
  const task = FileSystem.createUploadTask(
    url,
    fileUri,
    {
      httpMethod: 'POST',
      uploadType: FileSystem.FileSystemUploadType.MULTIPART,
      sessionType: FileSystem.FileSystemSessionType.BACKGROUND,
      fieldName: 'file',
      mimeType: 'image/jpeg',
      headers: getHubAuthHeaders(),
      parameters: { job_key: jobKey },
    },
    (p) => {
      if (p.totalBytesExpectedToSend > 0) onProgress?.(p.totalBytesSent / p.totalBytesExpectedToSend);
    },
  );
  const res = await task.uploadAsync();
  return res ? { status: res.status, body: res.body } : null;
}
