import { prepareStep } from "./step";
import type { RawFileDetail, RawFileManifest, RawFileStatus, RawFileSummary, RawFileVersion } from "@/lib/contracts/files";

import { apiFetch, apiJson, getApiBase } from "./fetch";
import { getAuthHeaders } from "./session";

export interface UploadProgressEvent {
  progress: number;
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

async function packStep(file: File) {
  if (typeof CompressionStream !== "undefined" && typeof file.stream === "function") {
    return new Response(file.stream().pipeThrough(new CompressionStream("gzip"))).blob();
  }
  // Older mobile browsers can compress in slices without reading the whole model.
  const { Gzip } = await import("fflate");
  const parts: ArrayBuffer[] = [];
  const gzip = new Gzip({ level: 3 }, (chunk) => {
    parts.push(new Uint8Array(chunk).buffer);
  });
  const size = 256 * 1024;
  for (let pos = 0; pos < file.size; pos += size) {
    const bytes = await file.slice(pos, pos + size).arrayBuffer();
    gzip.push(new Uint8Array(bytes), pos + size >= file.size);
  }
  return new Blob(parts, { type: "application/gzip" });
}

export async function uploadFile(
  file: File,
  options?: {
    projectId?: string;
    onProgress?: (event: UploadProgressEvent) => void;
  },
) {
  const formData = new FormData();
  const step = /\.ste?p$/i.test(file.name);
  if (!step && file.size > 20 * 1024 * 1024) throw new Error("Dosya sınırı 20 MiB.");
  if (step && file.size > 8 * 1024 * 1024) {
    if (file.size > 128 * 1024 * 1024) throw new Error("STEP dosyası en fazla 128 MiB olabilir.");
    const packed = await packStep(file);
    if (packed.size > 20 * 1024 * 1024) throw new Error("Sıkıştırılmış STEP 20 MiB sınırını aşıyor.");
    formData.append("upload", packed, file.name);
    formData.append("step_gzip", "true");
  } else {
    formData.append("upload", file);
  }

  if (/\.(ige?s|bre?p)$/i.test(file.name)) {
    const mesh = await prepareStep(file).catch(() => null);
    if (mesh) formData.append("step_mesh", mesh, "preview.stl");
  }
  if (options?.projectId) formData.append("projectId", options.projectId);

  return new Promise<{ file_id: string; viewerReady: boolean; processing?: boolean }>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", `${getApiBase()}/files/upload`);
    request.withCredentials = true;
    request.responseType = "json";
    request.timeout = 600_000;
    request.upload.addEventListener("progress", (event) => {
      if (!event.lengthComputable || event.total <= 0) return;
      options?.onProgress?.({
        progress: Math.min(step ? 95 : 100, Math.floor((event.loaded / event.total) * 100)),
      });
    });
    request.onerror = () => reject(new Error("Yükleme bağlantısı kesildi. Tekrar göndermeden önce dosya listesini kontrol et."));
    request.ontimeout = () => reject(new Error("Sunucu 10 dakikada yanıt vermedi. Tekrar göndermeden önce dosya listesini kontrol et."));
    request.onload = () => {
      const payload = (request.response || {}) as { file_id?: unknown; detail?: unknown; kind?: string; status?: string; gltf_url?: string };
      if (request.status < 200 || request.status >= 300) {
        const renderedError = request.status === 401 ? "Oturum süresi doldu. Tekrar giriş yapın."
          : request.status === 413 && typeof payload.detail === "string" ? payload.detail
          : request.status === 413 ? "Dosya bu yükleme yolunun boyut sınırını aşıyor."
          : request.status === 503 ? "Yükleme hizmeti şu anda kullanılamıyor."
          : typeof payload.detail === "string" ? payload.detail : "Sunucu dosyayı kabul etmedi.";
        reject(new Error(renderedError));
        return;
      }
      const fileId = typeof payload.file_id === "string" && payload.file_id.trim() ? payload.file_id : null;
      if (!fileId) {
        reject(new Error("The upload response did not include a file_id."));
        return;
      }
      if (step) options?.onProgress?.({ progress: 100 });
      resolve({ file_id: fileId, processing: step && payload.status === "queued", viewerReady: payload.kind === "3d" && payload.status === "ready" && Boolean(payload.gltf_url) });
    };
    request.send(formData);
  });
}

export async function uploadFileVersion(fileId: string, file: File) {
  const formData = new FormData();
  formData.append("upload", file);

  return apiJson<RawFileSummary>(`/files/${encodeURIComponent(fileId)}/new-version`, {
    method: "POST",
    body: formData,
    headers: await getAuthHeaders(),
  });
}

export async function fetchBlobUrl(path: string) {
  const response = await apiFetch(path, {
    headers: await getAuthHeaders(),
  });
  if (!response.ok) throw new Error(`Blob request failed (${response.status})`);
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}
