import { z } from "zod";
import { ids } from "../lib/admin/connections";
const bases = {
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta",
  deepseek: "https://api.deepseek.com",
  mistral: "https://api.mistral.ai/v1",
  groq: "https://api.groq.com/openai/v1",
  openrouter: "https://openrouter.ai/api/v1",
  qwen: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
  xai: "https://api.x.ai/v1",
};
const model = z
  .string()
  .max(180)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]*$/)
  .refine((x) => !x.includes(".."));
const auth = z.object({
  service: z.enum(ids),
  key: z
    .string()
    .min(8)
    .max(1024)
    .regex(/^[!-~]+$/),
});
export const input = z.discriminatedUnion("action", [
  auth.extend({ action: z.literal("models") }).strict(),
  auth
    .extend({
      action: z.literal("chat"),
      model,
      messages: z
        .array(
          z.object({
            role: z.enum(["user", "assistant"]),
            content: z.string().trim().min(1).max(32000),
          }),
        )
        .min(1)
        .max(11),
    })
    .strict(),
]);
export async function connect(data: z.infer<typeof input>, request = fetch) {
  const { service, key } = data;
  const claude = service === "anthropic",
    google = service === "gemini";
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (claude) {
    headers["x-api-key"] = key;
    headers["anthropic-version"] = "2023-06-01";
  } else if (google) headers["x-goog-api-key"] = key;
  else headers.Authorization = "Bearer " + key;
  let path = "/models",
    body: string | undefined;
  if (data.action === "chat") {
    const { messages, model } = data;
    path = claude
      ? "/messages"
      : google
        ? "/models/" + encodeURIComponent(model) + ":generateContent"
        : "/chat/completions";
    body = JSON.stringify(
      google
        ? {
            contents: messages.map((m) => ({
              role: m.role === "assistant" ? "model" : "user",
              parts: [{ text: m.content }],
            })),
            generationConfig: { maxOutputTokens: 4096 },
          }
        : {
            model,
            messages,
            ...(service === "openai"
              ? { max_completion_tokens: 4096 }
              : { max_tokens: 4096 }),
          },
    );
  } else if (service === "openrouter") path = "/key";
  else if (google) path += "?pageSize=1000";
  const response = await request(bases[service] + path, {
    headers,
    body,
    method: body ? "POST" : "GET",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(55000),
  });
  if (!response.ok)
    return {
      error:
        response.status === 401 || response.status === 403
          ? "Anahtar veya erişim izni reddedildi."
          : response.status === 429
            ? "Kota veya hız sınırı aşıldı."
            : response.status === 402
              ? "Bakiye yetersiz."
              : "Sağlayıcı isteği reddetti (" +
                response.status +
                "). Modeli ve yetkileri kontrol edin.",
    };
  const result = await response.json();
  if (data.action === "models") {
    if (service === "openrouter" && result.data) return { models: [] };
    const rows = google ? result.models : result.data;
    if (!Array.isArray(rows)) return { error: "Model listesi alınamadı." };
    const models: string[] = rows
      .filter(
        (r) =>
          !google || r.supportedGenerationMethods?.includes("generateContent"),
      )
      .map((r) => (google ? r.name?.replace(/^models\//, "") : r.id))
      .filter((id) => model.safeParse(id).success && !id.includes(key))
      .slice(0, 500);
    return { models };
  }
  const reply = claude
    ? result.content?.map((p) => p.text).join("")
    : google
      ? result.candidates?.[0]?.content?.parts
          ?.filter((p) => !p.thought)
          .map((p) => p.text)
          .join("")
      : result.choices?.[0]?.message?.content;
  return typeof reply === "string" && reply.trim()
    ? { reply: reply.replaceAll(key, "[gizli]").slice(0, 32000) }
    : { error: "Metin yanıtı alınamadı. Bir sohbet modeli seçin." };
}
