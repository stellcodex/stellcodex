"use client";
import { useState } from "react";
import type { VaultClient } from "./ConnectionVault";
import {
  sentiment,
  suggestion,
  type Entry,
  type Interaction,
} from "@/lib/admin/listening";
function isInteraction(row: Entry): row is Interaction {
  return "account" in row;
}
const button =
  "rounded-lg bg-blue-700 px-4 py-2 text-white font-semibold disabled:opacity-50";
const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2";
const feeds = {
  facebook: "Facebook",
  instagram: "Instagram",
  x: "X",
  youtube: "YouTube",
};
function Reply({
  row,
  send,
}: {
  row: Interaction;
  send: (action: object) => Promise<void>;
}) {
  const [text, edit] = useState(suggestion(row.text));
  return (
    <details className="my-2">
      <summary className="cursor-pointer text-blue-700">
        Yanıt taslağını incele
      </summary>
      <textarea
        aria-label="Yanıt"
        className={field}
        rows={3}
        value={text}
        maxLength={row.source === "x" ? 280 : 2000}
        onChange={(e) => edit(e.target.value)}
      />
      <button
        type="button"
        className={button}
        disabled={!text.trim()}
        onClick={() => {
          if (
            confirm(
              feeds[row.source] +
                " · " +
                row.author +
                "\n\n" +
                text +
                "\n\nBu yanıt herkese açık yayımlansın mı?",
            )
          )
            send({ kind: "reply", id: row.id, text, approved: true });
        }}
      >
        Onayla ve yanıtla
      </button>
    </details>
  );
}
export default function Listening({
  client,
  watch,
}: {
  client: VaultClient;
  watch: boolean;
}) {
  const { info } = client,
    m = info.monitor;
  const [term, change] = useState(m?.terms.join("\n") ?? ""),
    [sources, set] = useState<string[]>(m?.sources ?? []),
    [auto, toggle] = useState(!!m?.enabled),
    [note, show] = useState(""),
    [busy, wait] = useState(false),
    [page, pick] = useState(""),
    [feed, select] = useState("facebook"),
    [query, search] = useState(""),
    [folder, openFolder] = useState("inbox"),
    [mode, filter] = useState("all");
  const meta = feed === "facebook" || feed === "instagram";
  const match = (t: string) =>
    t.toLocaleLowerCase("tr").includes(query.trim().toLocaleLowerCase("tr"));
  const rows = (m?.rows ?? []).filter((row) =>
    match([row.author, row.text, row.topic].join(" ")),
  );
  const interactions = (info.interactions ?? [])
    .filter(
      (r) =>
        (folder === "archive" ? r.archived : !r.archived) &&
        (folder !== "unread" || !r.read) &&
        (folder !== "priority" || r.priority) &&
        (folder !== "pending" || (!r.answer && !r.private)) &&
        (mode === "all" || !!r.private === (mode === "dm")) &&
        match(r.author + " " + r.text),
    )
    .sort((a, b) => Number(!!b.priority) - Number(!!a.priority));
  async function send(listen: object) {
    wait(true);
    show("");
    try {
      const r = await client.call({ action: "listen", listen });
      show(r.notice || "Tamamlandı.");
    } catch (e) {
      show(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <fieldset
      disabled={busy}
      className="min-w-0 space-y-4 rounded-xl border bg-white p-4"
    >
      {watch ? (
        <>
          <h3 className="text-lg font-bold">Markalar, rakipler ve konular</h3>
          <label className="block">
            Her satıra bir marka, rakip veya arama ifadesi yazın. En fazla 8
            satır, satır başına 70 karakter.
            <textarea
              className={field}
              rows={4}
              value={term}
              onChange={(e) => change(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-4">
            {["x", "youtube"].map((n) => (
              <label key={n}>
                <input
                  type="checkbox"
                  checked={sources.includes(n)}
                  onChange={(e) =>
                    set(
                      e.target.checked
                        ? [...sources, n]
                        : sources.filter((x) => x !== n),
                    )
                  }
                />{" "}
                {feeds[n]}
              </label>
            ))}
          </div>
          <label className="block">
            <input
              type="checkbox"
              checked={auto}
              onChange={(e) => toggle(e.target.checked)}
            />{" "}
            Arka planda yaklaşık altı saatte bir sıradaki konuyu tara
          </label>
          <p className="text-xs">
            Sorgular seçili platformlara gönderilir. X yakın tarihli gönderiler,
            YouTube video başlıkları ve açıklamalarını döndürür. Ücret ve API
            kotası uygulanabilir. Her kaynaktan en fazla 10 sonuç, profilde en
            fazla 100 kayıt tutulur.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              className={button}
              onClick={() =>
                send({
                  kind: "watch",
                  terms: [
                    ...new Set(
                      term
                        .split("\n")
                        .map((t) => t.trim())
                        .filter(Boolean),
                    ),
                  ],
                  sources,
                  enabled: auto,
                })
              }
            >
              Ayarları kaydet
            </button>
            <button
              className={button}
              disabled={!m?.terms.length || !m.sources.length}
              onClick={() => send({ kind: "scan" })}
            >
              Kaydedilen sıradaki konuyu tara
            </button>
          </div>
          {m?.enabled && !m.approvedAt && (
            <p role="alert">
              Otomatik tarama duraklatıldı. Devam etmek için ayarları kaydedip
              API kullanımını onaylayın.
            </p>
          )}
          {m?.last && (
            <p>
              Son tarama · {new Date(m.last).toLocaleString("tr-TR")} {m.error}
            </p>
          )}
        </>
      ) : (
        <>
          <h3 className="text-lg font-bold">
            Özel mesajlar, yorumlar ve bahsetmeler
          </h3>
          <div className="rounded-lg bg-blue-50 p-3">
            <button
              className={button}
              onClick={() => send({ kind: "sync", enabled: !info.syncing })}
            >
              {info.syncing
                ? "Otomatik okumayı durdur"
                : "7/24 kutu kontrolünü aç"}
            </button>
            {info.syncing && !info.syncing.approvedAt && (
              <p role="alert">
                Otomatik okuma duraklatıldı.{" "}
                <button
                  className={button}
                  onClick={() => send({ kind: "sync", enabled: true })}
                >
                  API kullanımını incele ve devam et
                </button>
              </p>
            )}
            <p className="mt-2 text-xs">
              Açıldığında sunucu yaklaşık yarım saatte bir izinli kaynaklardan
              birini sırayla okur. Özel mesajlar dahil son 100 kayıt saklanır.
              API ücreti oluşabilir.{" "}
              {info.syncing?.last
                ? "Son deneme · " +
                  new Date(info.syncing.last).toLocaleString("tr-TR") +
                  (info.syncing.failed
                    ? " · İzin veya kota kontrolü gerekli"
                    : "")
                : ""}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <select
              className={field}
              aria-label="Kaynak"
              value={feed}
              onChange={(e) => {
                select(e.target.value);
                pick("");
              }}
            >
              {Object.entries(feeds).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            {meta && (
              <select
                aria-label="Sayfa"
                className={field}
                value={page}
                onChange={(e) => pick(e.target.value)}
              >
                <option value="">Sayfa seçin</option>
                {info.pages
                  ?.filter((x) => feed === "facebook" || x.instagramId)
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {feed === "facebook" ? x.name : x.instagram}
                    </option>
                  ))}
              </select>
            )}
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              className={button}
              disabled={
                meta
                  ? !page || !info.metaComments
                  : !info.social?.[feed]?.subject
              }
              onClick={() =>
                send({
                  kind: "collect",
                  feed,
                  page: page || undefined,
                  private: false,
                })
              }
            >
              {feed === "x" ? "Bahsetmeleri getir" : "Yorumları getir"}
            </button>
            {feed !== "youtube" && (
              <button
                className={button}
                disabled={
                  meta ? !page || !info.metaMessages : !info.social?.x?.engage
                }
                onClick={() =>
                  send({
                    kind: "collect",
                    feed,
                    page: page || undefined,
                    private: true,
                  })
                }
              >
                Özel mesajları getir
              </button>
            )}
            <button
              className="text-red-700"
              onClick={() => {
                if (
                  confirm(
                    "Bu profildeki kutu kayıtları silinsin mi? Platformdaki içerikler korunur.",
                  )
                )
                  send({ kind: "clear" });
              }}
            >
              Yerel kutuyu temizle
            </button>
          </div>
          <p className="text-xs">
            İzinler için Hesaplar bölümünü açın. Son 100 etkileşim şifreli
            kasada tutulur. Özel mesajlar salt okunur. LinkedIn ve TikTok
            mesajlarını kendi platformlarında yönetin. Sorgular ücretli
            olabilir.
          </p>
          <select
            className={field}
            value={mode}
            aria-label="Etkileşim türü"
            onChange={(e) => filter(e.target.value)}
          >
            <option value="all">Tüm etkileşim türleri</option>
            <option value="dm">Özel mesajlar</option>
            <option value="public">Herkese açık etkileşimler</option>
          </select>
          <select
            className={field}
            value={folder}
            aria-label="Kutu görünümü"
            onChange={(e) => openFolder(e.target.value)}
          >
            <option value="inbox">Gelen kutusu</option>
            <option value="unread">Okunmamış</option>
            <option value="priority">Öncelikli</option>
            <option value="pending">Yanıt bekleyen yorumlar</option>
            <option value="archive">Arşiv</option>
          </select>
          <p className="text-xs">
            Okundu, öncelik ve arşiv yalnızca StellCodex içinde geçerlidir.
            Arşiv de son 100 kayıt sınırına dahildir.
          </p>
        </>
      )}
      <p role="status" className="text-blue-800">
        {busy ? "İşleniyor…" : note}
      </p>
      <input
        className={field}
        placeholder="Kayıtlarda ara"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      <div className="grid grid-cols-3 gap-2">
        {["Olumlu", "Belirsiz", "Olumsuz"].map((k, i) => (
          <div
            key={k}
            className={
              [
                "rounded-lg bg-emerald-50 p-3",
                "rounded-lg bg-slate-100 p-3",
                "rounded-lg bg-rose-50 p-3",
              ][i]
            }
          >
            {k}
            <strong className="block text-xl">
              {
                (watch ? rows : interactions).filter(
                  (r) => sentiment(r.text) === k,
                ).length
              }
            </strong>
          </div>
        ))}
      </div>
      <p className="text-xs">
        Duygu sınıfları Türkçe ve İngilizce sözcüklerden tahmin edilir. İroni ve
        bağlam hatalı yorumlanabilir. Yanıt taslakları onay olmadan gönderilmez.
      </p>
      {(watch ? rows : interactions).map((row) => (
        <article
          key={row.source + row.id + row.topic}
          className="space-y-2 break-words border-t py-3"
        >
          <strong>
            {feeds[row.source]} · {row.author}{" "}
            {row.topic ||
              ((row as Interaction).private ? " · Özel" : " · Açık")}
          </strong>
          <p className="text-xs">
            {row.time} · {sentiment(row.text)}
          </p>
          <p className="whitespace-pre-wrap">{row.text}</p>
          {row.link && (
            <a
              className="text-blue-700 underline"
              href={row.link}
              target="_blank"
              rel="noreferrer"
            >
              İçeriği aç ↗
            </a>
          )}
          {!watch && isInteraction(row) && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {(["read", "priority", "archived"] as const).map((flag) => (
                <button
                  type="button"
                  key={flag}
                  className="rounded-lg border px-3 py-2 text-blue-800"
                  aria-pressed={!!row[flag]}
                  onClick={() =>
                    send({ kind: "mark", id: row.id, flag, value: !row[flag] })
                  }
                >
                  {flag === "read"
                    ? row.read
                      ? "Okunmadı işaretle"
                      : "Okundu işaretle"
                    : flag === "priority"
                      ? row.priority
                        ? "Önceliği kaldır"
                        : "Öncelik ver"
                      : row.archived
                        ? "Gelen kutusuna taşı"
                        : "Arşivle"}
                </button>
              ))}
              {row.answeredAt && Date.parse(row.time) <= row.answeredAt && (
                <span>
                  Yanıt süresi ·{" "}
                  {Math.ceil((row.answeredAt - Date.parse(row.time)) / 60000)}{" "}
                  dk
                </span>
              )}
            </div>
          )}
          {!watch &&
            !(row as Interaction).private &&
            ((row as Interaction).answer || (
              <Reply row={row as Interaction} send={send} />
            ))}
        </article>
      ))}
    </fieldset>
  );
}
