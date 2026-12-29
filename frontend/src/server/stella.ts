import { get, put } from "@vercel/blob";
import {
  randomUUID,
  createHash,
  createHmac,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";
import { labels, type Person, type Item, type Right } from "../lib/stella";
const root = "stella-channels/v1/";
const file = root + "permissions.json";
const person = z
  .object({
    id: z.string().uuid().or(z.literal("")),
    name: z.string().trim().min(1).max(80),
    phone: z.string().regex(/^(?:[1-9]\d{7,14})?$/),
    user: z.string().uuid().or(z.literal("")),
    rights: z.array(z.enum(Object.keys(labels) as [Right, ...Right[]])).max(8),
    consent: z.boolean(),
  })
  .strict();
export async function read(path: string) {
  const r = await get(path, { access: "private", useCache: false });
  if (!r) return null;
  if (!r.stream) throw Error();
  return { data: await new Response(r.stream).json(), version: r.blob.etag };
}
export async function policy() {
  const row = await read(file);
  return {
    people: row ? (z.array(person).parse(row.data) as Person[]) : [],
    version: row?.version ?? "",
  };
}
async function write(path: string, value: unknown, version: string) {
  await put(path, JSON.stringify(value), {
    access: "private",
    contentType: "application/json",
    addRandomSuffix: false,
    allowOverwrite: !!version,
    ...(version ? { ifMatch: version } : {}),
  });
}
export function update(people: Person[], input: unknown) {
  const p = person.parse(input) as Person;
  if (p.id && !people.some((v) => v.id === p.id)) throw Error();
  if (!p.id) p.id = randomUUID();
  if (
    (!p.user && p.rights.includes("web")) ||
    (!p.phone && p.rights.includes("whatsapp")) ||
    (p.rights.includes("outbound") &&
      (!p.consent || !p.rights.includes("whatsapp")))
  )
    throw Error();
  const others = people.filter((v) => v.id !== p.id);
  if (
    others.some(
      (v) => (p.phone && v.phone === p.phone) || (p.user && v.user === p.user),
    )
  )
    throw Error();
  const old = people.find((v) => v.id === p.id);
  if (
    old &&
    ((old.user && old.user !== p.user) || (old.phone && old.phone !== p.phone))
  )
    throw Error();
  return [...others, p];
}
export async function save(input: unknown, version: string) {
  const s = await policy();
  if (version !== s.version) throw Error();
  await write(file, update(s.people, input), version);
}
export async function history(id: string) {
  const row = await read(root + "history/" + id + ".json");
  return { messages: (row?.data ?? []) as Item[], version: row?.version ?? "" };
}
export async function append(
  p: Person,
  channel: string,
  text: string,
  reply: string,
) {
  const s = await history(p.id);
  await write(
    root + "history/" + p.id + ".json",
    [
      ...s.messages.slice(-99),
      { person: p.id, time: Date.now(), channel, text, reply },
    ],
    s.version,
  );
}
export function ready() {
  const e = process.env;
  return !!(
    e.WHATSAPP_TOKEN &&
    e.META_APP_SECRET &&
    e.WEBHOOK_VERIFY_TOKEN &&
    /^\d+$/.test(e.PHONE_NUMBER_ID || "") &&
    /^v\d+\.\d+$/.test(e.GRAPH_VERSION || "")
  );
}
export function signed(raw: Uint8Array, sig: string) {
  const key = process.env.META_APP_SECRET;
  if (!key || !/^sha256=[0-9a-f]{64}$/.test(sig)) return false;
  return timingSafeEqual(
    createHmac("sha256", key).update(raw).digest(),
    Buffer.from(sig.slice(7), "hex"),
  );
}
export async function claim(mid: string) {
  const path =
    root + "delivery/" + createHash("sha256").update(mid).digest("hex");
  if (await read(path)) return false;
  await write(path, { time: Date.now() }, "");
  return true;
}
export async function send(p: Person, version: string, reply?: string) {
  const e = process.env;
  if (
    !ready() ||
    !p.phone ||
    !p.rights.includes("whatsapp") ||
    (!reply &&
      (!p.consent || !p.rights.includes("outbound") || !e.APPROVED_TR_TEMPLATE))
  )
    throw Error();
  if ((await policy()).version !== version) throw Error();
  const payload = reply
    ? { type: "text", text: { body: reply } }
    : {
        type: "template",
        template: { name: e.APPROVED_TR_TEMPLATE, language: { code: "tr" } },
      };
  const r = await fetch(
    "https://graph.facebook.com/" +
      e.GRAPH_VERSION +
      "/" +
      e.PHONE_NUMBER_ID +
      "/messages",
    {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: "Bearer " + e.WHATSAPP_TOKEN,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: p.phone,
        ...payload,
      }),
    },
  );
  if (!r.ok || !(await r.json()).messages?.[0]?.id) throw Error();
}
