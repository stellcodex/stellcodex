// Automatic routing must never replace an inaccessible vault with a different engine.
export function conversationRoute(
  mode: string,
  vaultReady: boolean,
  hasAutomatic: boolean,
  hasChosen: boolean,
  archived: boolean,
): "automatic" | "manual" | "stell" | "locked" | "unavailable" {
  if (mode === "stell") return archived ? "unavailable" : "stell";
  if (!vaultReady) return "locked";
  if (mode === "auto") return hasAutomatic ? "automatic" : "unavailable";
  return hasChosen ? "manual" : "unavailable";
}

export async function requestConversationVault<T>(
  session: { call: (body: Record<string, unknown>) => Promise<T> } | null | undefined,
  body: object,
  rememberedCall: (body: object) => Promise<T>,
): Promise<T> {
  if (session === null) throw Error("Önce API ve bağlantılar bölümünde kasayı açın.");
  return session ? session.call({ ...body }) : rememberedCall(body);
}
