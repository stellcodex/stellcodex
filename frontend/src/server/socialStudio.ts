import { z } from "zod";
import { ids } from "../lib/admin/connections";
import { model } from "./ownerConnections";
import { rank, routeChat } from "./usageRouting";
import type { Profile, Store } from "./connectionVault";

export const studioInput = z
  .object({
    id: z.string().uuid(),
    approved: z.literal(true),
    issued: z.number().int(),
    service: z.enum(ids),
    model,
    prompt: z.string().trim().min(1).max(12000),
  })
  .strict();

export async function compose(
  store: Store,
  p: Profile,
  raw: unknown,
  write: () => Promise<void>,
  request = fetch,
) {
  const parsed = studioInput.safeParse(raw);
  if (!parsed.success) return { error: "Bu istek için açık onay gerekli." };
  const input = parsed.data,
    now = Date.now();
  if (input.issued < now - 300000 || input.issued > now + 30000)
    return { error: "Onay süresi geçti. Sistem saatini kontrol edin." };
  const recent = (p.studioCalls ?? []).filter((r) => r.expires >= now);
  if (recent.some((r) => r.id === input.id) || recent.length >= 20)
    return { error: "İstek tekrarlandı veya beş dakikalık sınıra ulaşıldı." };
  const route = rank(store, "social", now).find(
    (e) =>
      e.profile === p.id &&
      e.service === input.service &&
      e.policy.model === input.model,
  );
  if (!route)
    return { error: "Model, izin veya kota değişti. Hesabı kontrol edin." };
  p.studioCalls = [...recent, { id: input.id, expires: input.issued + 300000 }];
  // routeChat persists the reservation before a single provider call. No tools or fallback.
  return routeChat(
    store,
    p,
    {
      service: input.service,
      model: input.model,
      messages: [{ role: "user", content: input.prompt }],
    },
    write,
    request,
  );
}
