import { z } from "zod";
const amount = z
  .union([
    z.number(),
    z
      .string()
      .regex(/^-?\d+(\.\d+)?$/)
      .transform(Number),
  ])
  .pipe(z.number().finite());
export async function providerBalance(
  service: "deepseek" | "openrouter",
  key: string,
  request = fetch,
) {
  const deep = service === "deepseek";
  const response = await request(
    deep
      ? "https://api.deepseek.com/user/balance"
      : "https://openrouter.ai/api/v1/key",
    {
      headers: { Authorization: "Bearer " + key },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(7000),
    },
  );
  if (!response.ok) throw Error("balance");
  const body = await response.json();
  const at = Date.now();
  if (deep) {
    const data = z
      .object({
        is_available: z.boolean(),
        balance_infos: z
          .array(
            z.object({
              currency: z.enum(["USD", "CNY"]),
              total_balance: amount,
            }),
          )
          .min(1),
      })
      .parse(body);
    return {
      at,
      empty: !data.is_available,
      text:
        "Hesap bakiyesi · " +
        data.balance_infos
          .map((x) => x.total_balance + " " + x.currency)
          .join(" / "),
    };
  }
  const data = z
    .object({
      data: z.object({
        limit_remaining: amount.nullable(),
        usage: amount,
        usage_daily: amount.optional(),
        usage_monthly: amount.optional(),
      }),
    })
    .parse(body).data;
  let credits = " · Hesap kredisi için yetki yok veya veri alınamadı";
  try {
    const r = await request("https://openrouter.ai/api/v1/credits", {
      headers: { Authorization: "Bearer " + key },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(4000),
    });
    if (r.ok) {
      const v = z
        .object({ total_credits: amount, total_usage: amount })
        .parse((await r.json()).data);
      credits =
        " · Hesapta kalan " +
        Number((v.total_credits - v.total_usage).toFixed(6)) +
        " USD";
    }
  } catch {}
  return {
    at,
    empty: data.limit_remaining !== null && data.limit_remaining <= 0,
    text:
      "Anahtar kullanımı · " +
      data.usage +
      " USD · " +
      (data.limit_remaining === null
        ? "Anahtar limiti yok"
        : "Kalan limit " + data.limit_remaining + " USD") +
      (data.usage_daily === undefined
        ? ""
        : " · Bugün " + data.usage_daily + " USD") +
      (data.usage_monthly === undefined
        ? ""
        : " · Bu ay " + data.usage_monthly + " USD") +
      credits,
  };
}
