import { get, put, del } from "@vercel/blob";
import { randomUUID, createHash } from "node:crypto";
import { seal, unseal, type Thread } from "./connectionVault";
import type { Message } from "../lib/admin/connections";

// A vault revision publishes the page references only after the private upload succeeds.
export function archive(path: string, password: string) {
  const prefix =
    "owner-chats/v1/" + createHash("sha256").update(path).digest("hex") + "/";
  const file = (thread: Thread, id: string) =>
    prefix + thread.id + "/" + id + ".bin";
  async function read(thread: Thread, index: number): Promise<Message[]> {
    if (!thread.pages?.length) return thread.messages;
    const id = thread.pages[index];
    if (!id) throw Error("Page missing");
    const key = file(thread, id);
    const data = await get(key, {
      access: "private",
      useCache: false,
      abortSignal: AbortSignal.timeout(8000),
    });
    if (!data?.stream) throw Error("Archive unavailable");
    return unseal<Message[]>(
      key,
      password,
      await new Response(data.stream).text(),
    );
  }
  async function open(thread: Thread, before?: number) {
    const end = before ?? (thread.pages?.length || 1);
    let index = end - 1;
    let messages = await read(thread, index);
    // Load enough recent turns for routing even if a new page just started.
    while (before === undefined && index > 0 && messages.length < 10) {
      messages = [...(await read(thread, --index)), ...messages];
    }
    return { id: thread.id, version: thread.version, messages, before: index };
  }
  async function append(
    thread: Thread,
    pair: Message[],
    publish: (next: Thread) => Promise<void>,
  ) {
    const pages = [...(thread.pages ?? [])];
    let tail = await read(thread, pages.length - 1);
    let obsolete: string | undefined;
    if (pages.length && Buffer.byteLength(JSON.stringify(tail)) >= 192 * 1024)
      tail = [];
    else obsolete = pages.pop();
    const id = randomUUID(),
      key = file(thread, id);
    const messages = [...tail, ...pair];
    await put(key, await seal(key, password, messages), {
      access: "private",
      allowOverwrite: false,
      addRandomSuffix: false,
      contentType: "text/plain",
      abortSignal: AbortSignal.timeout(10000),
    });
    await publish({
      id: thread.id,
      title: thread.title ?? messages[0].content.slice(0, 65),
      version: thread.version + 1,
      pages: [...pages, id],
      messages: [],
    });
    if (obsolete) await del(file(thread, obsolete)).catch(() => {});
  }
  async function remove(thread: Thread) {
    const keys = (thread.pages ?? []).map((id) => file(thread, id));
    for (let i = 0; i < keys.length; i += 100)
      await del(keys.slice(i, i + 100));
  }
  return { open, append, remove };
}
