// Share only in memory, with a single-use key. Never cache account or file responses.
const inbox = new Map();
self.addEventListener("install", (event) =>
  event.waitUntil(self.skipWaiting()),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);
self.addEventListener("fetch", (event) => {
  const req = event.request,
    url = new URL(req.url);
  if (
    url.origin !== self.location.origin ||
    url.pathname !== "/receive-files" ||
    req.method !== "POST" ||
    req.mode !== "navigate"
  )
    return;
  let release;
  const done = new Promise((resolve) => {
    release = resolve;
  });
  event.waitUntil(done);
  event.respondWith(
    (async () => {
      const key = crypto.randomUUID();
      try {
        const files = (await req.formData())
          .getAll("files")
          .filter((x) => x instanceof File);
        if (!files.length || files.reduce((s, f) => s + f.size, 0) > 52428800)
          throw Error();
        const timer = setTimeout(() => {
          inbox.delete(key);
          release();
        }, 90000);
        inbox.set(key, {
          files,
          finish: () => {
            clearTimeout(timer);
            inbox.delete(key);
            release();
          },
        });
        return Response.redirect(new URL("/projects#receive=" + key, url), 303);
      } catch {
        release();
        return Response.redirect(new URL("/projects#receive=error", url), 303);
      }
    })(),
  );
});
self.addEventListener("message", (event) => {
  if (
    event.origin !== self.location.origin ||
    !event.ports[0] ||
    event.data?.type !== "drive-receive"
  )
    return;
  const record = inbox.get(event.data.key);
  event.ports[0].postMessage(record?.files || []);
  record?.finish();
});
