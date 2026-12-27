"use client";
import { coverage } from "@/lib/admin/socialHealth";
import { useState } from "react";
import type { VaultClient } from "./ConnectionVault";
import {
  activity,
  headers,
  topicShares,
  workbook,
  csv,
} from "@/lib/admin/socialReport";
import {
  profileNetworks as channels,
  channelNames as publishingNames,
  profileOnly,
} from "@/lib/admin/social";
const channelNames = { ...publishingNames, ...profileOnly };
const date = (at: number) =>
  at
    ? new Date(at).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })
    : "Kayıt yok";
const btn =
  "rounded-lg border px-3 py-2 text-blue-800 aria-pressed:bg-blue-700 aria-pressed:text-white";
export function WorkerPanel({ info }: { info: VaultClient["info"] }) {
  const log = info.background,
    events = log?.events ?? [];
  const [errors, filter] = useState(false);
  const [copyNote, message] = useState("");
  const report = log ? coverage(log) : undefined;
  const stale = log && Date.now() - (log.last || log.since) > 3600000;
  const accounts =
    info.identities.find((p) => p.id === info.profile)?.accounts ?? [];
  const targets = channels.map((n) => {
    const meta = n === "facebook" || n === "instagram";
    const entry = accounts.find((a) => a.platform === (meta ? "meta" : n));
    const count = meta
      ? (info.pages ?? []).filter((p) => n === "facebook" || p.instagramId)
          .length
      : info.social?.[n]?.subject
        ? 1
        : 0;
    const state =
      !entry || !count
        ? "Hedef kaydı yok"
        : entry.failed
          ? "Kontrol başarısız"
          : entry.expires <= Date.now()
            ? "Erişim süresi doldu"
            : !entry.checked
              ? "Kontrol bekliyor"
              : Date.now() - entry.checked > 86400000
                ? "Kontrol 24 saatten eski"
                : "Son 24 saatte kontrol edildi";
    return [
      channelNames[n],
      count,
      state,
      entry?.checked ? date(entry.checked) : "—",
    ].join(" · ");
  });
  const summary = [
    "StellCodex · kayıtlı hesap durumu · TSİ",
    "Tüm profiller · " +
      info.identities.length +
      " profil, aynı hedef birden fazla sayılabilir",
    ...channels.map(
      (n) =>
        channelNames[n] +
        " · " +
        info.identities.reduce(
          (sum, p) =>
            sum +
            p.accounts.reduce((total, a) => total + (a.targets?.[n] ?? 0), 0),
          0,
        ) +
        " kayıt",
    ),
    "Etkin profil",
    ...targets,
    log ? "Son sunucu denemesi · " + date(log.last) : "Kuyruk kapalı",
    log ? "Son başarılı işlem · " + date(log.success) : "",
    report
      ? "Son 48 tam dilim · " +
        report.observed +
        " kayıtlı · " +
        report.missing +
        " ölçüm eksik · " +
        report.failures +
        " görev hatası"
      : "",
  ]
    .filter(Boolean)
    .join("\n");
  return (
    <section className="rounded-xl border bg-white p-4 space-y-3">
      <h3 className="font-bold">Sunucu ve bildirimler · tüm profiller</h3>
      <p role="status">
        {!log
          ? "Kuyruk kapalı"
          : stale
            ? "Bir saattir çalışma doğrulanamadı. Durumu yenileyin."
            : !log.last
              ? "İlk çalışma bekleniyor."
              : "Son saat içinde kuyruk etkinliği var."}
      </p>
      {log && (
        <>
          <p>
            Son deneme · {date(log.last)}
            <br />
            Son başarılı işlem · {date(log.success)}
            <br />
            Sonraki kuyruk çağrısı için hedef · {date(log.next)} TSİ
          </p>
          <h4 className="font-semibold">
            Son 24 saat · tamamlanan yarım saatler
          </h4>
          <div className="grid grid-cols-8 gap-1 sm:grid-cols-12">
            {report.windows.map((w) => (
              <span
                key={w.start}
                title={date(w.start)}
                aria-label={
                  date(w.start) +
                  " · " +
                  (w.slot
                    ? w.slot.runs + " çalışma, " + w.slot.failures + " hata"
                    : "Kayıt yok")
                }
                className={
                  "rounded py-2 text-center text-xs " +
                  (w.state === "ok"
                    ? "bg-emerald-100 text-emerald-900"
                    : w.state === "error"
                      ? "bg-red-100 text-red-900"
                      : w.state === "before"
                        ? "bg-slate-100"
                        : "bg-amber-100 text-amber-900")
                }
              >
                {w.state === "before"
                  ? "—"
                  : w.state === "missing"
                    ? "?"
                    : w.state === "error"
                      ? "!"
                      : "✓"}
              </span>
            ))}
          </div>
          <p>
            {report.observed}/48 dilimde kayıt · {report.missing} eksik ölçüm ·{" "}
            {report.failures} görev hatası
          </p>
          <p className="text-xs">
            ✓ Çalıştı · ! Hata kaydedildi · ? Ölçüm yok · — Etkinleştirme
            öncesi. Soldan sağa en eskiden yeniye. Ölçüm eksikliği tek başına
            kesinti kanıtı değildir.
          </p>
          <button
            className={btn}
            aria-pressed={errors}
            onClick={() => filter(!errors)}
          >
            Yalnızca hatalar ({events.filter((e) => !e.ok).length})
          </button>
          <div className="max-h-64 overflow-auto">
            {events
              .filter((e) => !errors || !e.ok)
              .map((e, i) => (
                <p
                  key={i}
                  className={"border-b py-2 " + (e.ok ? "" : "text-red-800")}
                >
                  {date(e.at)} · {e.task} · {e.ok ? "Başarılı" : "Başarısız"}{" "}
                  {e.detail}
                </p>
              ))}
          </div>
          <small>
            Etkin çalışma döneminin son 60 kaydı. Kasa veya kuyruk erişimi
            kesildiğinde kayıt oluşmayabilir.
          </small>
        </>
      )}
      <details className="rounded-lg border p-3">
        <summary className="cursor-pointer font-semibold">
          Kimlik bilgisi içermeyen durum özeti
        </summary>
        <p>Yalnızca kayıtlı durum okunur. Sağlayıcılara istek gönderilmez.</p>
        <textarea
          aria-label="Durum özeti"
          readOnly
          rows={11}
          className="w-full text-xs mt-2"
          value={summary}
        />
        <button
          type="button"
          className={btn}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(summary);
              message("Özet kopyalandı.");
            } catch {
              message("Metni seçerek kopyalayın.");
            }
          }}
        >
          Özeti kopyala
        </button>
        <span role="status">{copyNote}</span>
      </details>
      <h3 className="font-bold">Bu profilin izin ve kullanım özeti</h3>
      {channels.map((n) => {
        const meta = n === "facebook" || n === "instagram";
        const a = accounts.find((a) => a.platform === (meta ? "meta" : n));
        const linked = meta
          ? info.pages?.some((p) => n === "facebook" || p.instagramId)
          : !!info.social?.[n]?.subject;
        const write = meta ? info.metaPublishing : info.social?.[n]?.publishing;
        return (
          <div key={n} className="border-t py-2">
            <strong>{channelNames[n]}</strong> ·{" "}
            {!a || !linked
              ? "Hedef hesap bulunamadı"
              : a.failed
                ? "Bağlantı kontrolü başarısız"
                : a.expires <= Date.now()
                  ? "Erişim süresi doldu"
                  : a.checked
                    ? "Son kontrol kaydedildi"
                    : "Doğrulama bekliyor"}
            {a && linked && (
              <>
                <p>
                  {n in profileOnly
                    ? "Yalnızca hesap bilgisi"
                    : "Yayın izni · " +
                      (write ? "Kayıtlı" : "Doğrulanmadı")}{" "}
                  · Yenileme anahtarı ·{" "}
                  {a.renewable ? "Var" : "Yok veya süresi doldu"}
                </p>
                <p>
                  Kontrol · {date(a.checked)} · Bitiş · {date(a.expires)}
                </p>
                <p>
                  Günlük yerel kullanım · {a.used} / {a.limit || "Sınır yok"}{" "}
                  {meta && "· Ortak Meta sayacı"}
                </p>
              </>
            )}
          </div>
        );
      })}
      <small>
        Sayaçlar panelin okuma işlemlerini izler. Sağlayıcı kotası, bakiye ve
        fatura verisi bulunmuyor.
      </small>
    </section>
  );
}
export function ActivityReport({ info }: { info: VaultClient["info"] }) {
  const [days, set] = useState(7),
    [metric, choose] = useState(3);
  const end = Date.now(),
    start = end - days * 86400000;
  const report = (from: number, to: number) =>
    activity(info.posts ?? [], info.interactions ?? [], from, to);
  const rows = report(start, end),
    prev = report(start - (end - start), start);
  const total = (data: typeof rows) =>
    data.reduce((s, r) => s + Number(r[metric]), 0);
  const peak = Math.max(1, ...rows.map((r) => Number(r[metric])));
  const terms = topicShares(
    (info.monitor?.rows ?? []).filter(
      (r) => Date.parse(r.time) >= start && Date.parse(r.time) < end,
    ),
  );
  const period = date(start) + " – " + date(end) + " TSİ";
  function download(excel: boolean) {
    const matrix = [
      ["StellCodex · kayıt özeti", period],
      headers,
      ...rows,
      ["Önceki eşit dönem"],
      headers,
      ...prev,
    ];
    const blob = excel
      ? new Blob([new Uint8Array(workbook(matrix))], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        })
      : new Blob([csv(matrix)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "stellcodex-" + days + "-gun." + (excel ? "xlsx" : "csv");
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  return (
    <section className="space-y-3 mb-6 break-words" id="social-report">
      <style>
        {
          "@media print { body:has(#social-report) * {visibility:hidden} #social-report,#social-report * {visibility:visible!important} #social-report {position:absolute;top:0;left:0;width:100%} #social-report button,#social-report select {display:none} #social-report table {font-size:9pt} }"
        }
      </style>
      <h3 className="font-bold">Profil hareketleri · son {days} gün</h3>
      <div className="flex flex-wrap gap-2">
        {[1, 7, 30, 365].map((d) => (
          <button
            className={btn}
            key={d}
            aria-pressed={days === d}
            onClick={() => set(d)}
          >
            {d} gün
          </button>
        ))}
      </div>
      <p>{period}</p>
      <select
        aria-label="Grafik ölçütü"
        className="max-w-full rounded border p-2"
        value={metric}
        onChange={(e) => choose(Number(e.target.value))}
      >
        {[1, 2, 3, 4, 5, 7].map((i) => (
          <option key={i} value={i}>
            {headers[i]}
          </option>
        ))}
      </select>
      <p>
        {headers[metric]} · {total(rows)} kayıt · Önceki eşit dönem{" "}
        {total(prev)}
      </p>
      {rows.map((r) => (
        <div
          key={r[0]}
          className="grid grid-cols-[6rem_1fr_3rem] items-center gap-2 text-sm"
        >
          <span>{r[0]}</span>
          <div className="rounded bg-slate-100">
            <div
              className="h-3 rounded bg-blue-600"
              style={{ width: (Number(r[metric]) * 100) / peak + "%" }}
            />
          </div>
          {r[metric]}
        </div>
      ))}
      <div className="overflow-auto">
        <table className="text-sm text-left">
          <thead>
            <tr>
              {headers.map((h) => (
                <th className="p-2" key={h}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr className="border-t" key={r[0]}>
                {r.map((v, i) => (
                  <td key={i} className="p-2">
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs">
        Yalnızca kasada tutulan son 100 gönderi ve 100 etkileşim. Sıfır, eşleşen
        kayıt bulunmadığını gösterir. Yayınlar tamamlanma tarihi kaydedilen
        doğrulanmış gönderilerdir. Yanıt süresi bu dönemde alınan ve yanıtlanan
        kayıtlar içindir. Olumsuzluk sözcüklerden tahmin edilir.
      </p>
      {terms.length > 0 && (
        <>
          <h4 className="font-bold">İzlenen konuların örneklemdeki payı</h4>
          {terms.map((t) => (
            <p key={t.topic}>
              {t.topic} · {t.count} eşleşme · %{t.share}
            </p>
          ))}
          <small>
            Yalnızca kayıtlı X ve YouTube arama sonuçları. Aynı içerik birden
            çok konuyla eşleşebilir. Pazar payı ölçülmez.
          </small>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <button className={btn} onClick={() => download(false)}>
          CSV indir
        </button>
        <button className={btn} onClick={() => download(true)}>
          Excel indir
        </button>
        <button className={btn} onClick={() => window.print()}>
          Yazdır / PDF
        </button>
      </div>
    </section>
  );
}
