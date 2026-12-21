import type { RawPublicShare, RawShare } from "@/lib/contracts/shares";
import type { PublicShareRecord, ShareRecord } from "@/lib/contracts/ui";

// The share API serializes naive UTC datetimes without an offset.
function expiry(value: string) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(value) ? value + "Z" : value;
}

function resolveShareStatus(expiresAt: string, revoked: boolean) {
  if (revoked) return "revoked" as const;
  return Date.parse(expiresAt) > Date.now() ? "active" as const : "expired" as const;
}

export function mapPublicShareTerminalState(statusCode: number) {
  if (statusCode === 410) return "expired" as const;
  if (statusCode === 403) return "revoked" as const;
  return "invalid" as const;
}

export function mapShareRecord(input: RawShare, baseUrl: string, fileId?: string, revoked = false): ShareRecord {
  return {
    shareId: input.id,
    token: input.token,
    permission: input.permission,
    expiresAt: expiry(input.expires_at),
    publicUrl: `${baseUrl}/s/${input.token}`,
    status: resolveShareStatus(expiry(input.expires_at), revoked),
    fileId,
  };
}

export function mapPublicShareRecord(input: RawPublicShare): PublicShareRecord {
  return {
    permission: input.permission,
    canView: input.can_view,
    canDownload: input.can_download,
    expiresAt: expiry(input.expires_at),
    contentType: input.content_type,
    originalFilename: input.original_filename,
    sizeBytes: input.size_bytes,
    gltfUrl: input.gltf_url ?? null,
    originalUrl: input.original_url ?? null,
  };
}
