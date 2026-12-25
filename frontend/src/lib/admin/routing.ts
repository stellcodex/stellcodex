import type { Service } from "./connections";
export const tasks = {
  general: "Genel sohbet",
  code: "Kodlama",
  analysis: "Analiz",
  writing: "Yazı ve düzenleme",
  social: "Sosyal medya taslağı",
  fast: "Hızlı yanıt",
};
export type Task = keyof typeof tasks;
export type Policy = {
  enabled: boolean;
  preferred: Task[];
  model: string;
  daily: number;
  monthly: number;
  rate: number;
};
type Counter = {
  period: string;
  requests: number;
  tokens: number;
  cost: number;
  measured: number;
  priced: number;
};
export type Meter = {
  balance?: { at: number; empty: boolean; text: string };
  quota?: { remaining: number; limit: number; reset: number };
  day: Counter;
  month: Counter;
  blockedUntil?: number;
};
export type Entry = {
  profile: string;
  label: string;
  service: Service;
  policy: Policy;
  meter: Meter;
};
export function periodCounters(m: Meter | undefined, now = Date.now()): Meter {
  const iso = new Date(now).toISOString();
  const counter = (old: Counter | undefined, period: string) =>
    old?.period === period
      ? { ...old }
      : { period, requests: 0, tokens: 0, cost: 0, measured: 0, priced: 0 };
  return {
    balance: m?.balance,
    day: counter(m?.day, iso.slice(0, 10)),
    month: counter(m?.month, iso.slice(0, 7)),
    blockedUntil: m?.blockedUntil ?? 0,
    quota: m?.quota?.reset > now ? m.quota : undefined,
  };
}

export function detectTask(message: string): Task {
  const text = message.toLocaleLowerCase("tr").replaceAll("ı", "i");
  if (
    /instagram|linkedin|tiktok|facebook|tweet|sosyal medya|hashtag|reels|youtube/.test(
      text,
    )
  )
    return "social";
  if (
    /\bkod|yazilim|debug|programlama|python|javascript|typescript|sql\b|\bapi\b|stack trace|\bcode\b|refactor|\x60\x60\x60/.test(
      text,
    )
  )
    return "code";
  if (
    /analiz|karşilaştir|incele|hesapla|analy[sz]|compare|değerlendir/.test(text)
  )
    return "analysis";
  if (
    /düzenle|metin|yazi|makale|çevir|e-posta|email|rewrite|translate|write|taslak/.test(
      text,
    )
  )
    return "writing";
  if (/hizli|kisaca|kisa cevap|tek cümle|quick|brief/.test(text)) return "fast";
  return "general";
}
