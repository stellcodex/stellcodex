import { useState } from "react";
import { publish, type Doc } from "./studioGit";

export function StudioPublish({
  docs,
  sha,
}: {
  docs: Record<string, Doc>;
  sha: string;
}) {
  const [busy, wait] = useState(false);
  const [result, report] = useState("");
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        if (
          !confirm(
            "Listelenen dosyalar herkese açık stellcodex/stellcodex deposunda yeni dala gönderilsin mi?",
          )
        )
          return;
        e.currentTarget.reset();
        wait(true);
        report("");
        try {
          report(
            await publish(
              String(data.get("token")).trim(),
              sha,
              docs,
              String(data.get("title")).trim(),
            ),
          );
        } catch (err) {
          report(err instanceof Error ? err.message : "GitHub hatası");
        } finally {
          wait(false);
        }
      }}
    >
      <p>Herkese açık depo · stellcodex/stellcodex → main</p>
      <pre className="max-h-32 overflow-auto">
        {Object.keys(docs).join("\n")}
      </pre>
      <p>
        Önce farkları inceleyin. Yalnızca bu depoya Contents ve Pull requests
        yazma yetkisi olan kısa ömürlü GitHub anahtarı kullanın. Anahtar
        doğrudan GitHub’a gider ve uygulamada saklanmaz.
      </p>
      <input
        name="title"
        required
        maxLength={120}
        placeholder="Commit ve PR başlığı"
        className="block w-full rounded bg-slate-800 p-2"
      />
      <input
        name="token"
        type="password"
        autoComplete="off"
        required
        placeholder="GitHub fine-grained token"
        className="block w-full rounded bg-slate-800 p-2"
      />
      <button
        className="rounded bg-blue-700 p-2 disabled:opacity-50"
        disabled={busy || !sha || !Object.keys(docs).length}
      >
        {busy ? "Gönderiliyor…" : "Commit gönder ve taslak PR aç"}
      </button>
      {!sha && <p>Önce GitHub ana dalını açın.</p>}
      {result.startsWith("https://github.com/") ? (
        <a className="block underline" href={result}>
          {result}
        </a>
      ) : (
        <p role="status">{result}</p>
      )}
    </form>
  );
}
