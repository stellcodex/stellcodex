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
export const model = z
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
      system: z.string().min(1).max(6000).optional(),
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
// Only use a provider window when its reset time and request counts are explicit.
export function requestWindow(headers: Headers, now = Date.now()) {
  const prefix = headers.has("anthropic-ratelimit-requests-limit")
    ? "anthropic-ratelimit-requests-"
    : "x-ratelimit-";
  const read = (part: string) =>
    headers.get(prefix + part + (prefix === "x-ratelimit-" ? "-requests" : ""));
  const remaining = Number(read("remaining") ?? NaN),
    limit = Number(read("limit") ?? NaN);
  const raw = read("reset") ?? "";
  if (
    !Number.isSafeInteger(remaining) ||
    remaining < 0 ||
    !Number.isSafeInteger(limit) ||
    limit <= 0 ||
    remaining > limit
  )
    return;
  const factors = { ms: 1, s: 1000, m: 60000, h: 3600000, d: 86400000 };
  let reset = NaN;
  if (/^(?:[0-9]+(?:\.[0-9]+)?(?:ms|s|m|h|d))+$/.test(raw)) {
    reset = now;
    for (const [, n, unit] of raw.matchAll(
      /([0-9]+(?:\.[0-9]+)?)(ms|s|m|h|d)/g,
    ))
      reset += Number(n) * factors[unit];
  } else if (/^\d{4}-\d{2}-\d{2}T/.test(raw)) reset = Date.parse(raw);
  if (reset > now && reset <= now + 31 * 86400000)
    return { limit, remaining, reset };
}
export async function connect(
  data: z.infer<typeof input>,
  request = fetch,
  timeout = 55000,
  listUserModels = false,
): Promise<{
  reply?: string;
  models?: string[];
  error?: string;
  status?: number;
  tokens?: number;
  quota?: ReturnType<typeof requestWindow>;
  waitMs?: number;
}> {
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
  const responses =
    data.action === "chat" && service === "openai" && /codex/i.test(data.model);
  let path = "/models",
    body: string | undefined;
  if (data.action === "chat") {
    const { messages, model, system } = data;
    path = responses
      ? "/responses"
      : claude
        ? "/messages"
        : google
          ? "/models/" + encodeURIComponent(model) + ":generateContent"
          : "/chat/completions";
    body = JSON.stringify(
      responses
        ? { model, input: messages, ...(system?{instructions:system}:{}), store: false, max_output_tokens: 8192 }
        : google
          ? {
              ...(system?{system_instruction:{parts:[{text:system}]}}:{}),
              contents: messages.map((m) => ({
                role: m.role === "assistant" ? "model" : "user",
                parts: [{ text: m.content }],
              })),
              generationConfig: { maxOutputTokens: 4096 },
            }
          : {
              model,
              messages: system && !claude ? [{role:"system",content:system},...messages] : messages,
              ...(system&&claude?{system}:{}),
              ...(service === "openai"
                ? { max_completion_tokens: 4096 }
                : { max_tokens: 4096 }),
            },
    );
  } else if (service === "openrouter")
    path = listUserModels ? "/models/user" : "/key";
  else if (google) path += "?pageSize=1000";
  const response = await request(bases[service] + path, {
    headers,
    body,
    method: body ? "POST" : "GET",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) {
    const retry = response.headers.get("retry-after");
    const duration =
      retry && /^\d+$/.test(retry)
        ? Number(retry) * 1000
        : Date.parse(retry || "") - Date.now();
    return {
      status: response.status,
      waitMs: Math.max(
        response.status === 402 ? 3600000 : 60000,
        Number.isFinite(duration) ? duration : 0,
      ),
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
  }
  const result = await response.json();
  if (data.action === "models") {
    if (service === "openrouter" && !listUserModels && result.data)
      return { models: [] };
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
  const reply = responses
    ? result.status === "completed" && Array.isArray(result.output)
      ? result.output
          .filter((item: any) => item.type === "message")
          .flatMap((item: any) => item.content ?? [])
          .filter((p: any) => p.type === "output_text")
          .map((p: any) => p.text)
          .join("\n")
      : undefined
    : claude
      ? result.content?.map((p) => p.text).join("")
      : google
        ? result.candidates?.[0]?.content?.parts
            ?.filter((p) => !p.thought)
            .map((p) => p.text)
            .join("")
        : result.choices?.[0]?.message?.content;
  const tokens =
    result.usage?.total_tokens ??
    result.usageMetadata?.totalTokenCount ??
    result.usage?.input_tokens + result.usage?.output_tokens;
  const quota = requestWindow(response.headers);
  return typeof reply === "string" && reply.trim()
    ? {
        ...(quota ? { quota } : {}),
        ...(Number.isSafeInteger(tokens) && tokens >= 0 ? { tokens } : {}),
        reply: reply.replaceAll(key, "[gizli]").slice(0, 32000),
      }
    : { error: "Metin yanıtı alınamadı. Bir sohbet modeli seçin." };
}
