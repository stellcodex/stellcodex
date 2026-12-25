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
    day: counter(m?.day, iso.slice(0, 10)),
    month: counter(m?.month, iso.slice(0, 7)),
    blockedUntil: m?.blockedUntil ?? 0,
    quota: m?.quota?.reset > now ? m.quota : undefined,
  };
}
