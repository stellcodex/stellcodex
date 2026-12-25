import { send } from "@vercel/queue";
import { put, del } from "@vercel/blob";
import { authorize } from "./socialRuntime";
export const registry = "social-clock/v1/";
export async function queue(id: string, at: number, unique: string) {
  const delaySeconds = Math.min(
    432000,
    Math.max(1, Math.ceil((at - Date.now()) / 1000)),
  );
  await send(
    "stell-social",
    { id, ticket: authorize(id) },
    {
      delaySeconds,
      retentionSeconds: 604800,
      idempotencyKey: id + "-" + unique,
    },
  );
}
export async function register(id: string) {
  await put(registry + id, "1", {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
  });
  await queue(id, Date.now() + 10000, "boot-" + Math.floor(Date.now() / 30000));
}
export async function unregister(id: string) {
  await del(registry + id);
}
