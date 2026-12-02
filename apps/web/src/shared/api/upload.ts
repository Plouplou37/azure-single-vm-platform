// Sends a file to the API as raw bytes (not JSON), with its progress: up to 50 MB, a progress bar
// is worth it. XMLHttpRequest because fetch does not report upload progress.
import type { ApiResult } from "./client";

export function uploadFile<T>(path: string, file: File, onProgress?: (fraction: number) => void): Promise<ApiResult<T>> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api${path}`);
    xhr.setRequestHeader("content-type", "application/octet-stream");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      let data: { error?: string } | null = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        // an answer that is not JSON: a proxy error page, for example
      }
      resolve(xhr.status >= 200 && xhr.status < 300 ? { ok: true, data: data as T } : { ok: false, error: String(data?.error ?? (xhr.status === 413 ? "file_too_large" : "unknown")) });
    };
    xhr.onerror = () => resolve({ ok: false, error: "network" });
    xhr.send(file);
  });
}
