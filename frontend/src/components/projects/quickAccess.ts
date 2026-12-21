// Browser preferences and labels keyed by opaque IDs. The drive index determines visibility.
function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("stellcodex-quick-access", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("items");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export async function quickAccess(key: string, value?: string[]) {
  const db = await database();
  try {
    const store = db
      .transaction("items", value ? "readwrite" : "readonly")
      .objectStore("items");
    const req = value ? store.put(value, key) : store.get(key);
    return await new Promise<string[]>((resolve, reject) => {
      req.onsuccess = () =>
        resolve(
          Array.isArray(req.result)
            ? req.result.filter((x) => typeof x === "string")
            : [],
        );
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}
