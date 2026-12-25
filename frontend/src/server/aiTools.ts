import { z } from "zod";
import { eligible, entries } from "./usageRouting";
import type { Store } from "./connectionVault";
import { periodCounters } from "../lib/admin/routing";
export const toolSchema = z
  .object({
    mode: z.enum(["read", "web", "agent", "draw", "video", "poll", "download"]),
    prompt: z.string().trim().max(32000).default(""),
    file: z
      .string()
      .max(2850000)
      .regex(
        /^data:(application\/pdf|image\/(png|jpeg|webp));base64,[A-Za-z0-9+/]+=*$/,
      )
      .optional(),
    job: z
      .string()
      .regex(/^models\/veo-3.1-fast-generate-preview\/operations\/[\w-]+$/)
      .optional(),
    asset: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,128}$/)
      .optional(),
  })
  .strict();
type Tool = z.infer<typeof toolSchema>;
const base = "https://generativelanguage.googleapis.com/";
const veo = "veo-3.1-fast-generate-preview";
export async function executeTool(
  store: Store,
  target: string,
  t: Tool,
  commit: () => Promise<unknown>,
  request = fetch,
) {
  const video = ["video", "poll", "download"].includes(t.mode);
  const service = video ? "gemini" : "openai";
  const p = store.profiles.find((x) => x.id === target);
  const key = p?.keys[service];
  const e = entries(store).find(
    (x) => x.service === service && x.profile === target,
  );
  if (!p || !key || !e) return { error: "Bağlı hesap seçin." };
  const headers = video
    ? { "x-goog-api-key": key }
    : { Authorization: "Bearer " + key };
  const get = (url: string) =>
    request(url, {
      headers: headers as HeadersInit,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(35000),
    });
  if (t.mode === "download" && t.asset) {
    const r = await get(
      base + "v1beta/files/" + t.asset + ":download?alt=media",
    );
    if (!r.ok || !r.body)
      return { error: "Video indirilemedi veya süresi doldu." };
    return new Response(r.body, {
      headers: {
        "Content-Type": "video/mp4",
        "Cache-Control": "private, no-store",
        "Content-Disposition": "attachment; filename=stell.mp4",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  if (t.mode === "poll" && t.job) {
    const r = await get(base + "v1beta/" + t.job);
    if (!r.ok) return { error: "İş durumu alınamadı." };
    const data = await r.json();
    if (data.error) return { error: "Video üretimi başarısız." };
    if (!data.done)
      return { notice: "Video hazırlanıyor. Biraz sonra tekrar kontrol edin." };
    const uri =
      data.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri;
    const asset =
      typeof uri === "string" &&
      uri.match(
        /^https:\/\/generativelanguage\.googleapis\.com\/v1(?:beta)?\/files\/([\w-]+)(?::download)?(?:\?.*)?$/,
      )?.[1];
    return asset
      ? { asset }
      : { error: "Video bulunamadı. İçerik filtrelenmiş olabilir." };
  }
  if (!t.prompt || t.mode === "poll" || t.mode === "download")
    return { error: "Talimat veya işlem bilgisi eksik." };
  if (!eligible(e, Date.now()))
    return { error: "Hesap limitte veya beklemede." };
  const meter = periodCounters(e.meter);
  for (const c of [meter.day, meter.month]) c.requests++;
  (p.usage ??= {})[service] = meter;
  await commit();
  const attachment = t.file?.startsWith("data:application/pdf")
    ? { type: "input_file", filename: "document.pdf", file_data: t.file }
    : { type: "input_image", image_url: t.file };
  const body = video
    ? {
        instances: [{ prompt: t.prompt }],
        parameters: { sampleCount: 1, durationSeconds: 4 },
      }
    : {
        model: "gpt-4.1-mini",
        store: false,
        max_output_tokens: 4096,
        input: [
          {
            role: "user",
            content: [
              { type: "input_text", text: t.prompt },
              ...(t.file ? [attachment] : []),
            ],
          },
        ],
        tools:
          t.mode === "draw"
            ? [
                {
                  type: "image_generation",
                  quality: "low",
                  size: "1024x1024",
                  output_format: "jpeg",
                },
              ]
            : t.mode === "web"
              ? [{ type: "web_search" }]
              : t.mode === "agent"
                ? [
                    { type: "web_search" },
                    { type: "code_interpreter", container: { type: "auto" } },
                  ]
                : [],
        ...(t.mode === "draw" || t.mode === "web"
          ? { tool_choice: "required" }
          : {}),
      };
  const r = await request(
    video
      ? base + "v1beta/models/" + veo + ":predictLongRunning"
      : "https://api.openai.com/v1/responses",
    {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/json",
      } as HeadersInit,
      body: JSON.stringify(body),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(42000),
    },
  );
  if (!r.ok)
    return {
      error:
        "Sağlayıcı isteği reddetti (" +
        r.status +
        "). Model, kota ve erişim yetkisini kontrol edin.",
    };
  const data = await r.json();
  if (video)
    return toolSchema.safeParse({ mode: "poll", job: data.name }).success &&
      data.name
      ? { job: data.name }
      : { error: "Video iş kimliği alınamadı." };
  const output = Array.isArray(data.output) ? data.output : [];
  const parts = output.flatMap((x: any) => x.content ?? []);
  const reply = parts
    .map((x: any) => x.text || x.refusal)
    .filter(Boolean)
    .join("\n")
    .replaceAll(key, "[gizli]")
    .slice(0, 32000);
  const sources = parts
    .flatMap((x: any) => x.annotations ?? [])
    .map((x: any) => x.url)
    .filter(
      (u: unknown) =>
        typeof u === "string" && u.startsWith("https://") && !u.includes(key),
    )
    .slice(0, 15);
  const image = output.find(
    (x: any) => x.type === "image_generation_call",
  )?.result;
  const tokens = data.usage?.total_tokens;
  let notice = "";
  if (Number.isSafeInteger(tokens) && tokens >= 0) {
    for (const c of [meter.day, meter.month]) {
      c.measured++;
      c.tokens += tokens;
    }
    try {
      await commit();
    } catch {
      notice = "Token sayısı kaydedilemedi.";
    }
  }
  return reply || image
    ? { reply, image, sources, notice }
    : { error: "Kullanılabilir çıktı yok. Otomatik tekrar yapılmadı." };
}
