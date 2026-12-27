export const channels = [
  "instagram",
  "facebook",
  "linkedin",
  "x",
  "tiktok",
  "youtube",
] as const;
export const profileOnly = {
  pinterest: "Pinterest",
  business: "Google İşletme Profili",
} as const;
export const profileNetworks = [...channels, "pinterest", "business"] as const;
export type Channel = (typeof channels)[number];
export const channelNames: Record<Channel, string> = {
  facebook: "Facebook",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  x: "X",
  youtube: "YouTube",
  tiktok: "TikTok",
};
export type Draft = {
  campaign?: string;
  planned?: number;
  channel: Channel;
  text: string;
  media?: string;
  title?: string;
  visibility?: "private" | "public" | "unlisted";
};
export type Recovery = {
  id: string;
  at: number;
  draft: Draft;
  variants: Partial<Record<Channel, string>>;
};
export type Post = Draft & {
  id: string;
  created: number;
  versions?: (Draft & { at: number })[];
  completed?: number;
  status:
    | "blocked"
    | "draft"
    | "scheduled"
    | "sending"
    | "published"
    | "inbox"
    | "uploading"
    | "uncertain"
    | "uploaded";
  scheduledFor?: string;
  nativeSchedule?: boolean;
  destination?: string;
  approved?: number;
  revision?: string;
  approvalHash?: string;
  chunks?: string[];
  history?: {
    at: number;
    action: string;
    target?: string;
    planned?: number;
    hash?: string;
  }[];
  remote?: string;
  upload?: { url: string; size: number; offset: number };
};
export const maxText = {
  instagram: 2200,
  facebook: 5000,
  linkedin: 3000,
  x: 280,
  tiktok: 2200,
  youtube: 5000,
};
export const chunkSize = 2 * 1024 * 1024;

export type WorkerLog = {
  since: number;
  slots?: import("./socialHealth").RunSlot[];
  last?: number;
  success?: number;
  next?: number;
  events?: { at: number; task: string; ok: boolean; detail?: string }[];
};
export function recentProbe(value: number, now = Date.now()) {
  return (
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= now &&
    now - value <= 26 * 3600000
  );
}
