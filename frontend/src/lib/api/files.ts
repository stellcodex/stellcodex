import type { RawFileDetail, RawFileManifest, RawFileStatus, RawFileSummary, RawFileVersion } from "@/lib/contracts/files";

import { ApiError, apiFetch, apiJson, getApiBase } from "./fetch";
import { getAuthHeaders } from "./session";

export interface UploadProgressEvent {
  progress: number;
  fileId?: string;
  transferred?: boolean;
}

export const UPLOAD_PROCESSING_UNAVAILABLE = "processing_unavailable";
export const CAD_CONVERSION_FAILED = "cad_conversion_failed";

export class UploadProcessingError extends Error {
  constructor(message: string, readonly fileId: string) {
    super(message);
    this.name = "UploadProcessingError";
  }
}

function processingError(detail: unknown): UploadProcessingError | null {
  if (!detail || typeof detail !== "object") return null;
  const value = detail as { code?: unknown; message?: unknown; file_id?: unknown };
  if (value.code !== UPLOAD_PROCESSING_UNAVAILABLE || typeof value.file_id !== "string" || !value.file_id.trim()) {
    return null;
  }
  return new UploadProcessingError(
    typeof value.message === "string" && value.message.trim()
      ? value.message
      : "File saved, but processing could not start.",
    value.file_id.trim(),
  );
}

export async function listFiles() {
  const payload = await apiJson<{ items: RawFileSummary[] }>("/files", {
    headers: await getAuthHeaders(),
  });
  return payload.items ?? [];
}

export async function listRecentFiles(limit = 8) {
  const payload = await apiJson<{ items: RawFileSummary[] }>(`/files?recent=1&limit=${limit}`, {
    headers: await getAuthHeaders(),
  });
  return payload.items ?? [];
}

export async function getFile(fileId: string, signal?: AbortSignal) {
  return apiJson<RawFileDetail>(`/files/${encodeURIComponent(fileId)}`, {
    signal,
    headers: await getAuthHeaders(),
  });
}

export async function listFileVersions(fileId: string) {
  return apiJson<RawFileVersion[]>(`/files/${encodeURIComponent(fileId)}/versions`, {
    headers: await getAuthHeaders(),
  });
}

export async function getFileStatus(fileId: string) {
  return apiJson<RawFileStatus>(`/files/${encodeURIComponent(fileId)}/status`, {
    headers: await getAuthHeaders(),
  });
}

export async function getFileManifest(fileId: string) {
  return apiJson<RawFileManifest>(`/files/${encodeURIComponent(fileId)}/manifest`, {
    headers: await getAuthHeaders(),
  });
}

const textWrappedStep = /\.(?:step|stp)\.txt$/i;

export async function resolveStepUploadFilename(file: File) {
  if (!textWrappedStep.test(file.name)) return file.name;
  const header = await file.slice(0, 256).text();
  if (!/^\s*ISO-10303-21;/i.test(header)) {
    throw new Error("This file is named like a STEP download but has no STEP header. Export or select the original STEP file.");
  }
  return file.name.slice(0, -4);
}

export async function uploadFile(
  file: File,
  options?: {
    projectId?: string;
    onProgress?: (event: UploadProgressEvent) => void;
  },
) {
  const formData = new FormData();
  if (textWrappedStep.test(file.name)) {
    formData.append("upload", file, await resolveStepUploadFilename(file));
  } else {
    formData.append("upload", file);
  }
  if (options?.projectId) formData.append("projectId", options.projectId);

  return new Promise<{ file_id: string }>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", `${getApiBase()}/files/upload`);
    request.withCredentials = true;
    request.responseType = "json";
    request.timeout = 60_000;
    request.upload.addEventListener("progress", (event) => {
      if (!event.lengthComputable || event.total <= 0) return;
      options?.onProgress?.({
        progress: Math.min(99, Math.floor((event.loaded / event.total) * 100)),
        transferred: event.loaded >= event.total,
      });
    });
    request.onerror = () => reject(new Error("Yükleme bağlantısı kesildi. Tekrar göndermeden önce dosya listesini kontrol et."));
    request.ontimeout = () => reject(new Error("Sunucu 60 saniyede yanıt vermedi. Tekrar göndermeden önce dosya listesini kontrol et."));
    request.onload = () => {
      const payload = (request.response || {}) as { file_id?: unknown; detail?: unknown };
      if (request.status < 200 || request.status >= 300) {
        const storageUnavailable = payload.detail && typeof payload.detail === "object"
          && "code" in payload.detail && payload.detail.code === "upload_storage_unavailable";
        const renderedError = request.status === 413 ? "Dosya bu yükleme yolunun boyut sınırını aşıyor."
          : storageUnavailable ? "Dosyanın depoya kaydedildiği doğrulanamadı. Yeniden yüklemeyi dene."
          : request.status === 503 && payload.detail === "rule_configs is empty"
            ? "CAD kuralları henüz yapılandırılmadı. Dosya kaydedilmedi. Yöneticinize bildirin."
          : request.status === 503 ? "Yükleme hizmeti şu anda kullanılamıyor."
          : typeof payload.detail === "string" ? payload.detail : "Sunucu dosyayı kabul etmedi.";
        reject(processingError(payload.detail) ?? new Error(renderedError));
        return;
      }
      const fileId = typeof payload.file_id === "string" ? payload.file_id.trim() : null;
      if (!fileId) {
        reject(new Error("The upload response did not include a file_id."));
        return;
      }
      options?.onProgress?.({ progress: 100, fileId });
      resolve({ file_id: fileId });
    };
    request.send(formData);
  });
}

export async function uploadFileVersion(fileId: string, file: File) {
  const formData = new FormData();
  if (textWrappedStep.test(file.name)) {
    formData.append("upload", file, await resolveStepUploadFilename(file));
  } else {
    formData.append("upload", file);
  }

  try {
    return await apiJson<RawFileSummary>(`/files/${encodeURIComponent(fileId)}/new-version`, {
      method: "POST",
      body: formData,
      headers: await getAuthHeaders(),
    });
  } catch (error) {
    throw (error instanceof ApiError && processingError(error.detail)) || error;
  }
}

export async function retryUploadProcessing(fileId: string) {
  try {
    const result = await apiJson<RawFileSummary>(`/files/${encodeURIComponent(fileId)}/complete`, {
      method: "POST",
      body: "{}",
      headers: await getAuthHeaders({ headers: { "Content-Type": "application/json" } }),
    });
    if (result?.file_id !== fileId) throw new Error("İşlem yanıtında dosya kimliği doğrulanamadı.");
    return result;
  } catch (error) {
    throw (error instanceof ApiError && processingError(error.detail)) || error;
  }
}

export async function fetchBlobUrl(path: string) {
  const response = await apiFetch(path, {
    headers: await getAuthHeaders(),
  });
  if (!response.ok) throw new Error(`Blob request failed (${response.status})`);
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}
