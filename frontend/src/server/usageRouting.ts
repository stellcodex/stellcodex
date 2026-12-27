import { ids, services, type Service } from "../lib/admin/connections";
import { periodCounters, type Entry, type Task } from "../lib/admin/routing";
import type { Store, Profile } from "./connectionVault";
import { connect, input } from "./ownerConnections";
import { learningScore, recordExperience } from "./stellMemory";

// Editable preferences take precedence over these starting suggestions.
const order: Record<Task, Service[]> = {
  general: ["openai", "gemini", "qwen", "anthropic", "mistral", "deepseek", "groq", "openrouter", "xai"],
  code: ["anthropic", "openai", "deepseek", "qwen", "gemini", "mistral", "openrouter", "groq", "xai"],
  analysis: ["openai", "deepseek", "gemini", "anthropic", "qwen", "mistral", "openrouter", "xai", "groq"],
  writing: ["anthropic", "openai", "mistral", "qwen"],
  social: ["openai", "anthropic", "xai", "gemini"],
  fast: ["groq", "gemini", "mistral", "qwen"],
};
export function entries(store: Store, now = Date.now()): Entry[] {
  return store.profiles.flatMap((p) =>
    ids
      .filter((s) => p.keys[s])
      .map((service) => ({
        profile: p.id,
        label: p.label,
        service,
        policy: p.rules?.[service] ?? {
          enabled: true,
          model: services[service][2],
          daily: 100,
          monthly: 2000,
          rate: 0,
          preferred: [],
        },
        meter: periodCounters(p.usage?.[service], now),
      })),
  );
}
export function eligible(e: Entry, now: number) {
  const { day, month, blockedUntil } = e.meter;
  return (
    !(e.meter.balance?.empty && now - e.meter.balance.at < 300000) &&
    !(blockedUntil > now) &&
    e.meter.quota?.remaining !== 0 &&
    (!e.policy.daily || day.requests < e.policy.daily) &&
    (!e.policy.monthly || month.requests < e.policy.monthly)
  );
}
export function rank(
  store: Store,
  task: Task,
  now = Date.now(),
  economy = false,
) {
  const weight = (e: Entry) =>
    e.policy.preferred.includes(task)
      ? -1
      : order[task].includes(e.service)
        ? order[task].indexOf(e.service)
        : 10;
  const load = (e: Entry) =>
    Math.max(
      e.meter.quota ? 1 - e.meter.quota.remaining / e.meter.quota.limit : 0,
      e.meter.day.requests / (e.policy.daily || Infinity),
      e.meter.month.requests / (e.policy.monthly || Infinity),
    );
  return entries(store, now)
    .filter((e) => e.policy.enabled && eligible(e, now))
    .sort(
      (a, b) =>
        (economy
          ? (a.policy.rate || Infinity) - (b.policy.rate || Infinity)
          : 0) ||
        Number(b.policy.preferred.includes(task))-Number(a.policy.preferred.includes(task)) ||
        (weight(a)-learningScore(store,task,a.service,now))-(weight(b)-learningScore(store,task,b.service,now)) ||
        load(a) - load(b) ||
        a.meter.day.requests - b.meter.day.requests ||
        a.meter.month.requests - b.meter.month.requests,
    );
}
export async function routeChat(
  store: Store,
  current: Profile,
  options: {
    task?: Task;
    economy?: boolean;
    balanceFallback?: boolean;
    service?: Service;
    model?: string;
    messages?: unknown[];
    system?: string;
    experienceTask?: Task;
  },
  commit: () => Promise<unknown>,
  request = fetch,
) {
  const now = Date.now();
  const choices = options.task
    ? rank(store, options.task, now, options.economy)
    : entries(store, now).filter(
        (e) =>
          e.profile === current.id &&
          e.service === options.service &&
          eligible(e, now),
      );
  const fallback = !options.task && options.service === "deepseek" &&
    options.balanceFallback && current.keys.deepseek;
  const deepBalance = current.usage?.deepseek?.balance;
  if (fallback && (choices.length || (deepBalance?.empty && now-deepBalance.at < 300000))) {
    const backups = rank(store, "general", now)
      .filter(e => e.profile === current.id && e.service !== "deepseek")
      .sort((a,b) => {
        const priority = (e: Entry) => e.policy.preferred.includes("general") ? 0 : e.service === "qwen" ? 1 : 2;
        return priority(a) - priority(b);
      });
    choices.push(...backups);
  }
  const attempts: string[] = [];
  const skipped = new Set<Service>();
  const deadline = Date.now() + 38000;
  for (const e of choices) {
    if (skipped.has(e.service)) continue;
    if (attempts.length >= 3 || Date.now() > deadline) break;
    const p = store.profiles.find((p) => p.id === e.profile)!;
    const model = options.task || e.service !== options.service ? e.policy.model : options.model;
    const payload = input.safeParse({
      action: "chat",
      service: e.service,
      key: p.keys[e.service],
      messages: options.messages,
      system: options.system,
      model,
    });
    if (!payload.success) return { error: "Model veya mesaj geçersiz." };
    const meter = e.meter;
    for (const c of [meter.day, meter.month]) c.requests++;
    (p.usage ??= {})[e.service] = meter;
    // Reserve the attempt under the vault ETag before sending any content.
    await commit();
    attempts.push(services[e.service][0] + " · " + e.label + " · " + model);
    const learn=(outcome:"reply"|"rejected"|"uncertain")=>options.experienceTask?recordExperience(store,options.experienceTask,e.service,outcome):undefined;
    let result: Awaited<ReturnType<typeof connect>>;
    try {
      result = await connect(
        payload.data,
        request,
        Math.max(1, deadline - Date.now()),
      );
    } catch {
      if(learn("uncertain")) await commit().catch(()=>undefined);
      return {
        error: "Yanıt alınamadı. Çift ücret riskine karşı istek tekrarlanmadı.",
        attempts,
      };
    }
    if (result.reply) {
      const experienceId=learn("reply");
      if (result.quota) meter.quota = result.quota;
      if (result.tokens !== undefined || result.quota || experienceId) {
        for (const c of [meter.day, meter.month]) {
          if (result.tokens === undefined) continue;
          c.tokens += result.tokens;
          c.measured++;
          if (e.policy.rate) {
            c.cost += (result.tokens * e.policy.rate) / 1e6;
            c.priced++;
          }
        }
        try {
          await commit();
        } catch {
          return {
            reply: result.reply,
            attempts,
            notice:
              "Yanıt alındı ancak kullanım veya öğrenme kaydı doğrulanamadı. Tekrar göndermeyin.",
          };
        }
      }
      return { reply: result.reply, attempts, experienceId };
    }
    const learned=learn([401,402,403,404,429,503].includes(result.status)?"rejected":"uncertain");
    // A definite authentication or model-not-found response is not a completed request.
    // Automatic mode may choose a different permitted provider, never rotate keys on the same provider.
    if (options.task && [401, 403, 404].includes(result.status)) {
      skipped.add(e.service);
      meter.blockedUntil = Math.max(meter.blockedUntil ?? 0, Date.now() + (result.waitMs ?? 60000));
      await commit();
      continue;
    }
    if (![402, 429, 503].includes(result.status)) {
      if(learned) await commit().catch(()=>undefined);
      return { error: result.error, attempts };
    }
    if (e.service === "deepseek" && result.status === 402) {
      meter.balance = { at: Date.now(), empty: true, text: "DeepSeek bakiye yetersiz (402)" };
      await commit();
      if (options.task || fallback) continue;
      return { error: result.error, attempts };
    }
    // Respect provider-wide throttling. Never rotate keys to evade a rejection.
    skipped.add(e.service);
    const until = Date.now() + result.waitMs;
    for (const account of store.profiles) {
      if (!account.keys[e.service]) continue;
      const m = periodCounters(account.usage?.[e.service]);
      m.blockedUntil = Math.max(until, m.blockedUntil || 0);
      (account.usage ??= {})[e.service] = m;
    }
    await commit();
    if (!options.task && !(fallback && e.service !== "deepseek")) return { error: result.error, attempts };
  }
  return {
    error: attempts.length
      ? "Uygun yedek kalmadı. Sağlayıcı durumunu kontrol edin."
      : "Uygun hesap yok. Otomatik seçimi, sınırları ve bekleme süresini kontrol edin.",
    attempts,
  };
}
