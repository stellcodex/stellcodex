import type {
  RawAdminAuditEntry,
  RawAdminFailedJob,
  RawAdminFilesEntry,
  RawAdminHealth,
  RawAdminQueueEntry,
  RawAdminUsersEntry,
} from "@/lib/contracts/admin";

import { apiJson } from "./fetch";
import { getAuthHeaders } from "./session";

export async function getAdminHealth() {
  return apiJson<RawAdminHealth>("/admin/health", {
    headers: await getAuthHeaders(),
  });
}

export async function getAdminQueues() {
  const payload = await apiJson<{ queues: RawAdminQueueEntry[] }>("/admin/queues", {
    headers: await getAuthHeaders(),
  });
  return payload.queues;
}

export async function getAdminFailedJobs() {
  const payload = await apiJson<{ items: RawAdminFailedJob[] }>("/admin/queues/failed", {
    headers: await getAuthHeaders(),
  });
  return payload.items;
}

export async function getAdminAudit() {
  const payload = await apiJson<{ items: RawAdminAuditEntry[] }>("/admin/audit", {
    headers: await getAuthHeaders(),
  });
  return payload.items;
}

export async function getAdminUsers() {
  const payload = await apiJson<{ items: RawAdminUsersEntry[] }>("/admin/users", {
    headers: await getAuthHeaders(),
  });
  return payload.items;
}

export async function getAdminFiles() {
  const payload = await apiJson<{ items: RawAdminFilesEntry[] }>("/admin/files", {
    headers: await getAuthHeaders(),
  });
  return payload.items;
}

export interface OwnerApproval {
  id: string;
  filename: string | null;
  state_label: string;
  risk_flags: string[];
}

export async function getOwnerApprovals() {
  const payload = await apiJson<{ items: OwnerApproval[] }>("/admin/approvals", { headers: await getAuthHeaders() });
  return payload.items;
}

export async function decideOwnerApproval(id: string, action: "approve" | "reject", reason: string) {
  return apiJson<unknown>(`/admin/approvals/${encodeURIComponent(id)}:${action}`, {
    method: "POST",
    headers: await getAuthHeaders({ headers: { "Content-Type": "application/json" } }),
    body: JSON.stringify({ reason: reason.trim() }),
  });
}

export async function sendOwnerStellMessage(message: string, sessionId?: string) {
  const clean = message.trim();
  if (!clean || clean.length > 8000) throw new Error("Mesaj 1–8000 karakter olmalıdır.");
  const result = await apiJson<{ reply: string; session_id: string }>("/stell-ai/owner-chat", {
    method: "POST",
    headers: await getAuthHeaders({ headers: { "Content-Type": "application/json" } }),
    body: JSON.stringify({ message: clean, session_id: sessionId }),
  });
  if (typeof result?.reply !== "string" || !result.reply.trim() || typeof result.session_id !== "string" || !result.session_id.trim()) {
    throw new Error("Stell AI geçerli bir sohbet yanıtı döndürmedi.");
  }
  return result;
}

export async function runStudioCommand(command: string, files: Record<string,string>,sha=""):Promise<{output:string;code:number}> {
  const response = await fetch("/studio-command", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({command,files,sha}),
  });
  if (!response.ok) throw Error(response.status===503?"Vercel Sandbox başlatılamadı.":"Terminal hatası: "+response.status);
  return response.json();
}

export function getServerResources(signal: AbortSignal) {
  return getAuthHeaders().then(headers => apiJson<{
    cpu: number | null
    cores: number | null
    memory: [number, number] | null
    disk: [number, number] | null
    uptime: number | null
  }>("/admin/resources", {headers, signal, cache: "no-store"}))
}
