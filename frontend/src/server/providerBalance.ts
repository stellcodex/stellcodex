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
      data: z.object({ limit_remaining: amount.nullable(), usage: amount }),
    })
    .parse(body).data;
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
      " (hesap bakiyesi ayrı)",
  };
}
