import { Octokit } from "@octokit/core";
export type Doc = { base: string | null; text: string; remote?: boolean };
export async function publish(
  token: string,
  sha: string,
  docs: Record<string, Doc>,
  title: string,
) {
  const client = new Octokit({
    auth: token,
    request: { redirect: "error", cache: "no-store", credentials: "omit" },
  });
  async function api(path: string, body?: Record<string, unknown>) {
    const route =
      (body ? "POST " : "GET ") + "/repos/stellcodex/stellcodex" + path;
    return (await client.request(route, body)).data;
  }
  const base = await api("/git/commits/" + sha);
  if ((await api("/git/ref/heads/main")).object.sha !== sha)
    throw Error(
      "main güncellendi. Yamayı kaydedip yeni sürümle karşılaştırın.",
    );
  const tree = await api("/git/trees/" + base.tree.sha + "?recursive=1");
  if (tree.truncated) throw Error("Depo listesi eksik.");
  const entries = Object.entries(docs).map(([path, doc]) => {
    const file = tree.tree.find((x: { path: string }) => x.path === path);
    if (
      (file && (!doc.remote || !["100644", "100755"].includes(file.mode))) ||
      /^\.github\/|(^|\/)\.env($|\.)|\.(pem|key)$/i.test(path)
    )
      throw Error("Yayın engellendi: " + path);
    return {
      path,
      mode: file?.mode ?? "100644",
      type: "blob",
      content: doc.text,
    };
  });
  const next = await api("/git/trees", {
    base_tree: base.tree.sha,
    tree: entries,
  });
  const commit = await api("/git/commits", {
    message: title,
    tree: next.sha,
    parents: [sha],
  });
  const branch = "studio/" + crypto.randomUUID();
  await api("/git/refs", { ref: "refs/heads/" + branch, sha: commit.sha });
  try {
    const pr = await api("/pulls", {
      head: branch,
      base: "main",
      title,
      draft: true,
    });
    return "https://github.com/stellcodex/stellcodex/pull/" + pr.number;
  } catch {
    throw Error("Commit gönderildi. PR açılamadı. Dal: " + branch);
  }
}
