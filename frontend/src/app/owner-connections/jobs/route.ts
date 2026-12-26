import { handleCallback } from "@vercel/queue";
import { put } from "@vercel/blob";
import { authorize, ready } from "@/server/socialRuntime";
import { tick } from "@/server/socialWorker";
import { authorizedManagementJob, runManagement } from "@/server/stellManagement";
export const maxDuration = 60;
const callback = handleCallback<{ id: string; ticket: string; slot?:number }>(
  async (message) => {
    if(message?.id==="management"){
      if(authorizedManagementJob(message.slot,message.ticket))await runManagement(message.slot);
      return;
    }
    if (
      !ready() ||
      !message ||
      typeof message.id !== "string" ||
      !/^([a-f0-9]{64}|probe)$/.test(message.id) ||
      authorize(message.id) !== message.ticket
    )
      return;
    if (message.id === "probe") {
      await put("social-health/v1/latest", String(Date.now()), {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: true,
      });
      return;
    }
    await tick(message.id);
  },
  {
    retry: (_, m) =>
      m.deliveryCount >= 6
        ? { acknowledge: true }
        : { afterSeconds: Math.min(60, 5 * m.deliveryCount) },
  },
);

export async function POST(request: Request) {
  return callback(request);
}
