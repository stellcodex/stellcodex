"use client";
import { useState, useEffect, type FormEvent } from "react";
import type { Board } from "@/lib/admin/projectBoard";
import { calculate } from "@/lib/admin/projectMath";
import ProjectHistory from "./ProjectHistory";
const tabs = [
  "Devir panosu",
  "İsteklerim",
  "Öneriler",
  "Aşamalar",
  "Ek özellik",
  "Geçmiş",
];
const categories = [
  "Yeni özellik",
  "Düzeltme",
  "Tasarım",
  "Altyapı",
  "Hızlandırma",
  "Diğer",
];
const priorities = ["Normal", "Acil", "Yüksek", "Düşük"];
const card = "rounded-2xl border border-slate-300 bg-white p-4 space-y-3";
const grid =
  "grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))]";
const fmt = (v: number) => +v.toFixed(1);
function field(
  label: string,
  name: string,
  value = "",
  required = true,
  type = "text",
) {
  return (
    <label>
      {label}
      <input
        name={name}
        defaultValue={value}
        required={required}
        type={type}
        maxLength={600}
        {...(type === "number" ? { min: 0, step: "any" } : {})}
      />
    </label>
  );
}
function select(
  label: string,
  name: string,
  options: string[],
  value?: string,
) {
  return (
    <label>
      {label}
      <select name={name} defaultValue={value}>
        {options.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </label>
  );
}
function estimates(p?: { o: number; m: number; p: number } | null) {
  return (
    <div className={grid}>
      {field("En kısa (gün)", "o", p?.o.toString(), false, "number")}
      {field("Olası (gün)", "m", p?.m.toString(), false, "number")}
      {field("En uzun (gün)", "p", p?.p.toString(), false, "number")}
    </div>
  );
}
function estimate(d: Record<string, string>) {
  return !d.o && !d.m && !d.p
    ? null
    : { o: d.o ? +d.o : null, m: d.m ? +d.m : null, p: d.p ? +d.p : null };
}
type Store = { board: Board; revision: string };
export default function ProjectProgress() {
  const [store, set] = useState<Store>(),
    [busy, wait] = useState(false),
    [msg, tell] = useState("Yükleniyor…"),
    [tab, open] = useState(0),
    [actor, who] = useState("Proje sahibi"),
    [filter, filterBy] = useState({
      status: "Tümü",
      priority: "Tümü",
      category: "Tümü",
    }),
    [scope, simulate] = useState<Record<string, string>>({}),
    [view, show] = useState("Tümü"),
    [phase, choose] = useState("");
  async function send(action?: object, form?: HTMLFormElement) {
    wait(true);
    tell(action ? "Kaydediliyor…" : "Yükleniyor…");
    try {
      const r = await fetch("/owner-connections/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          action
            ? { action, revision: store?.revision, actor }
            : { read: true },
        ),
      });
      if (!r.ok) {
        tell(
          r.status === 409
            ? "Başka bir sekme kaydetti. Yenileyip tekrar deneyin."
            : r.status === 422
              ? "Puan artırmak veya işi bitirmek için engeli kaldırıp GitHub kanıtı ekleyin. Günleri küçükten büyüğe girin. Gizli bilgi veya e-posta yazmayın."
              : r.status === 403
                ? (
                    {
                      session: "Oturum bulunamadı. Tekrar giriş yapın.",
                      owner:
                        "Yönetici oturumu doğrulanamadı. Tekrar giriş yapın.",
                      origin: "Paneli www.stellcodex.com üzerinden açın.",
                      aws: "AWS paneli sahip oturumunu doğrulayamadı.",
                    } as Record<string, string>
                  )[r.headers.get("X-Panel-Stage") || ""] ||
                  "Panel erişimi reddedildi."
                : r.status === 503
                  ? "Proje kayıt servisi şu anda kullanılamıyor. Değişiklik yaptıysanız yeniden göndermeden önce sayfayı yenileyip son kaydı kontrol edin."
                  : "Proje kaydına erişilemedi. Bağlantıyı kontrol edip yeniden deneyin.",
        );
        return false;
      }
      set(await r.json());
      form?.reset();
      tell(action ? "✓ Kaydedildi" : "✓ Güncel");
      return true;
    } catch {
      tell("Bağlantı kurulamadı. Yeniden deneyin.");
      return false;
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void send();
  }, []);
  function submit(fn: (d: Record<string, string>) => object, reset = false) {
    return (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      void send(
        fn(
          Object.fromEntries(new FormData(e.currentTarget)) as Record<
            string,
            string
          >,
        ),
        reset ? e.currentTarget : undefined,
      );
    };
  }
  const b = store?.board;
  if (!b)
    return (
      <div role="status">
        {msg}{" "}
        <button disabled={busy} onClick={() => send()}>
          Tekrar dene
        </button>
      </div>
    );
  const m = calculate(b.phases, b.velocity_sp_per_day),
    last = b.handoff_board[0],
    ideas = b.acceleration_recommendations;
  const current =
    b.phases.find((x) => x.id === (phase || last.phase_id)) || b.phases[0];
  const name = (id: string) =>
    b.phases.find((x) => x.id === id)?.name ||
    b.owner_requests.find((x) => x.id === id)?.title ||
    "Genel";
  const picker = (key: string, optional = true) => (
    <label>
      İlgili aşama
      <select
        name={key}
        {...(!optional
          ? { value: current.id, onChange: (e) => choose(e.target.value) }
          : {})}
      >
        {optional && <option value="">Genel</option>}
        {b.phases.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </select>
    </label>
  );
  const pct = (v: number) => "%" + fmt(v);
  const dates = (v: typeof m) =>
    v.p50 ? (
      <div>
        Orta (%50) {v.p50}
        <br />
        Temkinli (%84) {v.p84}
        <br />
        Geniş pay (%95) {v.p95}
      </div>
    ) : (
      <span>Kalan aşamaların gün tahminleri eksik</span>
    );
  const simPert = estimate(scope);
  const preview =
    scope.sp && +scope.sp > 0 && +scope.sp <= 10000
      ? calculate(
          [
            ...b.phases,
            {
              baseline_sp: 0,
              added_sp: +scope.sp,
              done_sp: 0,
              blocker_open: false,
              pert: simPert,
            },
          ],
          b.velocity_sp_per_day,
        )
      : null;
  const previous = b.history[b.history.length - 2];
  const change = previous
    ? m.dynamicPct - (previous.done / previous.scope) * 100
    : m.dynamicPct - m.baselinePct;
  const latest = b.handoff_board.find((h) => h.phase_id === current.id);
  return (
    <section className="progress215 space-y-4 text-sm text-slate-900 [overflow-wrap:anywhere]">
      <style>{`
.progress215 :is(input:not([type=checkbox]),select){display:block;width:100%;max-width:100%;padding:9px;border:1px solid #64748b;border-radius:8px;background:white;color:#0f172a;margin-top:4px}
.progress215 label{display:block;font-weight:600}
.progress215 button{padding:9px 13px;min-height:42px;border-radius:9px;border:1px solid #526784;color:#154477;background:white;font-weight:600}
.progress215 button:hover,.progress215 button[aria-pressed=true],.progress215 button.primary{background:#184e93;color:white}
.progress215 :focus-visible{outline:3px solid #2563eb;outline-offset:2px}
.progress215 h2{font-size:1.15rem;font-weight:700}
.progress215 summary{cursor:pointer;font-weight:600;padding-block:6px}
.progress215 fieldset,.progress215 *{min-width:0}
.progress215 button:disabled{opacity:.65;cursor:not-allowed}
`}</style>
      <div className="grid gap-3 xl:grid-cols-[1fr_2fr]">
        <div className="rounded-2xl bg-slate-900 p-5 text-white">
          <p>Stell AI · Kanıtlanan kontrol puanları</p>
          <div className="my-4 flex flex-wrap items-center gap-4">
            <div
              style={{
                background:
                  "conic-gradient(#5eead4 " + m.displayPct + "%,#475569 0)",
              }}
              className="grid size-32 place-items-center rounded-full"
            >
              <strong className="grid size-28 place-items-center rounded-full bg-slate-900 text-3xl">
                {pct(m.displayPct)}
              </strong>
            </div>
            <div>
              Temel plan {pct(m.baselinePct)}
              <br />
              {change > 0 ? "▲ +" : change < 0 ? "▼ " : "• "}
              {fmt(change)} puan
              <br />
              {m.done} / {m.scope} iş puanı
            </div>
          </div>
          {m.blockers > 0 && (
            <p className="text-amber-200">
              ⚠ Kritik engel nedeniyle üst sınır %95
            </p>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            ["Tahmini bitiş", dates(m)],
            ["Kalan iş", m.remaining + " puan"],
            ["Kritik engel", m.blockers + " açık"],
            ["Eklenen kapsam", "+" + m.added + " puan"],
          ].map(([label, value]) => (
            <div key={String(label)} className={card}>
              <span>{label}</span>
              <div
                className={
                  typeof value === "string"
                    ? "text-2xl font-bold"
                    : "font-semibold"
                }
              >
                {value}
              </div>
            </div>
          ))}
        </div>
      </div>
      <p>
        Başlangıç {b.baseline_date} · 15 alanda her temel kontrol bir puan. Ek
        işler onaylanan puanlarıyla hesaba katılır. Bu oran kontrol listesini
        gösterir. Toplam emek ve üretime hazır olma düzeyi ayrıca
        değerlendirilir. Son kayıt{" "}
        {new Date(b.last_updated).toLocaleString("tr-TR")}
      </p>
      <div className={card}>
        <h2>Şu an buradayız</h2>
        <strong>
          {last.agent_identity} · {last.action_type} · {name(last.phase_id)}
        </strong>
        <p>{last.stopped_at}</p>
        <p className="rounded-lg bg-blue-50 p-3 text-blue-950">
          <b>Sonraki adım → </b>
          {last.next_step}
        </p>
        <p>
          {
            b.owner_requests.filter(
              (r) => !["Tamamlandı", "Ertelendi"].includes(r.status),
            ).length
          }{" "}
          açık istek ·{" "}
          {ideas.filter((r) => r.status === "Karar bekliyor").length} öneri
          karar bekliyor
        </p>
      </div>
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 bg-slate-100 py-2">
        <span role="status">{msg}</span>
        <button disabled={busy} onClick={() => send()}>
          Panoyu yenile
        </button>
      </div>
      <fieldset disabled={busy} className="space-y-4">
        <nav aria-label="Proje süreci" className="flex flex-wrap gap-2">
          {tabs.map((t, i) => (
            <button key={t} aria-pressed={tab === i} onClick={() => open(i)}>
              {t}
            </button>
          ))}
        </nav>
        {tab !== 5 && (
          <label>
            Çalışan veya ajan etiketi · Sahip oturumu
            <input
              value={actor}
              maxLength={80}
              onChange={(e) => who(e.target.value)}
            />
          </label>
        )}
        {tab === 0 && (
          <>
            <form
              className={card}
              onSubmit={submit((d) => ({ kind: "note", ...d }), true)}
            >
              <h2>Ortak konuşma ve devir teslim</h2>
              {picker("id", false)}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    send({
                      kind: "note",
                      id: current.id,
                      action: "Devraldım",
                      what_i_did: current.name + " · Devraldım",
                      stopped_at:
                        latest?.stopped_at || current.business_summary,
                      next_step: latest?.next_step || current.business_summary,
                    })
                  }
                >
                  İşi devral
                </button>{" "}
              </div>
              {select("Durum", "action", [
                "Devrediyorum",
                "Başladım",
                "Takıldım",
                "Devraldım",
                "Tamamladım",
              ])}
              {field("Ne yaptım?", "what_i_did")}
              {field(
                "GitHub kanıtı (tamamlarken zorunlu)",
                "evidence",
                "",
                false,
                "url",
              )}
              {field("Nerede kaldım?", "stopped_at")}
              {field("Sonraki adım", "next_step")}
              <button className="primary">Not bırak / devret</button>
            </form>
            {b.handoff_board.map((h) => (
              <article className={card} key={h.id}>
                <h2>
                  {h.agent_identity} · {h.action_type}
                </h2>
                <p>
                  {name(h.phase_id)} ·{" "}
                  {new Date(h.created_at).toLocaleString("tr-TR")}
                </p>
                <p>{h.what_i_did}</p>
                <p>
                  <b>Nerede kaldım? </b>
                  {h.stopped_at}
                </p>
                <p>
                  <b>Sonraki adım </b>
                  {h.next_step}
                </p>
                <button
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(
                        [
                          h.agent_identity,
                          name(h.phase_id),
                          h.what_i_did,
                          h.stopped_at,
                          "Sonraki adım → " + h.next_step,
                        ].join("\n"),
                      );
                      tell("✓ Devir özeti kopyalandı");
                    } catch {
                      tell("Panoya erişilemedi");
                    }
                  }}
                >
                  Devir özetini kopyala
                </button>
              </article>
            ))}
          </>
        )}
        {tab === 1 && (
          <>
            <form
              className={card}
              onSubmit={submit((d) => ({ kind: "request", ...d }), true)}
            >
              <h2>Benim isteklerim</h2>
              {field("Başlık", "title")}
              {field("Açıklama", "description")}
              <div className={grid}>
                {select("Öncelik", "priority", priorities)}
                {select("Kategori", "category", categories)}
              </div>
              <details>
                <summary>Detay ekle</summary>
                {field("Beklenen sonuç", "expected_outcome", "", false)}
                {field("Hedef tarih", "target_deadline", "", false, "date")}
                {picker("related_phase_id")}
                {field("Dosya veya ekran", "attachment_or_ref", "", false)}
              </details>
              <button className="primary">İstek ekle</button>
            </form>
            <div className={grid}>
              {(["status", "priority", "category"] as const).map((k, i) => (
                <label key={k}>
                  {["Durum", "Öncelik", "Kategori"][i]}
                  <select
                    value={filter[k]}
                    onChange={(e) =>
                      filterBy({ ...filter, [k]: e.target.value })
                    }
                  >
                    {[
                      "Tümü",
                      ...new Set(b.owner_requests.map((r) => r[k])),
                    ].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            {b.owner_requests
              .filter((r) =>
                Object.entries(filter).every(
                  ([k, v]) => v === "Tümü" || r[k as keyof typeof filter] === v,
                ),
              )
              .map((r) => (
                <article className={card} key={r.id}>
                  <h2>{r.title}</h2>
                  <p>
                    ● {r.status} · {r.priority} · {r.category} ·{" "}
                    {r.assigned_to || "Atanmadı"}
                  </p>
                  <p>{r.description}</p>
                  <p>
                    {[
                      r.expected_outcome,
                      r.target_deadline,
                      r.attachment_or_ref,
                      name(r.related_phase_id),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {["Üstlenildi", "Yapılıyor", "Tamamlandı", "Ertelendi"].map(
                      (status, i) => (
                        <button
                          key={status}
                          disabled={status === r.status}
                          onClick={() =>
                            send({ kind: "assign", status, id: r.id })
                          }
                        >
                          {["Üstlen", "Başla", "✓ Tamamlandı", "Ertele"][i]}
                        </button>
                      ),
                    )}
                    {!r.converted_scope_event_id && (
                      <button
                        onClick={() => {
                          simulate({
                            title: r.title,
                            reason: r.description,
                            requestId: r.id,
                          });
                          open(4);
                        }}
                      >
                        Ek özellik olarak hesapla
                      </button>
                    )}
                  </div>
                </article>
              ))}
          </>
        )}
        {tab === 2 && (
          <>
            <p>
              {["Karar bekliyor", "Onaylandı", "Uygulandı", "Ertelendi"]
                .map(
                  (s) => s + " " + ideas.filter((x) => x.status === s).length,
                )
                .join(" · ")}
            </p>
            <details className={card}>
              <summary>Yeni hızlandırma önerisi ekle</summary>
              <form
                className="space-y-3"
                onSubmit={submit(
                  (d) => ({
                    kind: "idea",
                    ...d,
                    linked_phase_ids: d.phase ? [d.phase] : [],
                  }),
                  true,
                )}
              >
                {field("Başlık", "title")}
                {select("Kategori", "category", [
                  "Ek AI ajanı",
                  "Uzman desteği",
                  "AI aracı",
                  "Sunucu",
                  "Donanım",
                  "Otomasyon",
                  "Diğer",
                ])}
                {select("Öncelik", "priority", [
                  "Orta",
                  "Kritik",
                  "Yüksek",
                  "Düşük",
                ])}
                {picker("phase")}
                {field("Darboğaz", "problem_observed")}
                {field("Öneri", "recommendation")}
                {field("Kazanç", "expected_gain", "Ölçüm bekleniyor")}
                {field("Maliyet", "estimated_cost_note", "Araştırılacak")}
                <button>Öneriyi kaydet</button>
              </form>
            </details>
            {ideas.map((x) => (
              <article className={card} key={x.id + b.last_updated}>
                <h2>{x.title}</h2>
                <p>
                  ● {x.status} · {x.category} · {x.priority} · {x.created_by} ·{" "}
                  {x.linked_phase_ids.map(name).join(", ")}
                </p>
                <div className={grid}>
                  {[
                    x.problem_observed,
                    x.recommendation,
                    x.expected_gain,
                    x.estimated_cost_note,
                  ].map((v, i) => (
                    <p key={i}>
                      <b>{["Darboğaz", "Öneri", "Kazanç", "Maliyet"][i]}</b>
                      <br />
                      {v}
                    </p>
                  ))}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void send({
                      kind: "decide",
                      id: x.id,
                      status: (
                        (e.nativeEvent as SubmitEvent)
                          .submitter as HTMLButtonElement
                      ).value,
                      owner_decision_note: new FormData(e.currentTarget).get(
                        "decision",
                      ),
                    });
                  }}
                >
                  {field(
                    "Karar notu",
                    "decision",
                    x.owner_decision_note,
                    false,
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {["Onaylandı", "Ertelendi", "Uygulandı"].map((s, i) => (
                      <button key={s} value={s}>
                        {["Onayla", "Ertele / reddet", "✓ Uygulandı"][i]}
                      </button>
                    ))}
                  </div>
                </form>
              </article>
            ))}
          </>
        )}
        {tab === 3 && (
          <>
            <form
              className={card}
              onSubmit={submit((d) => ({
                kind: "speed",
                velocity: d.speed ? +d.speed : null,
              }))}
            >
              {field(
                "Günlük hız (iş puanı)",
                "speed",
                b.velocity_sp_per_day?.toString(),
                false,
                "number",
              )}
              <button>Hızı kaydet</button>{" "}
              {m.velocityDays !== null && (
                <span>Yaklaşık {fmt(m.velocityDays)} iş günü</span>
              )}
            </form>
            <div className="flex flex-wrap gap-2">
              {["Tümü", "Başardıklarımız", "Eksiklerimiz"].map((t) => (
                <button
                  key={t}
                  aria-pressed={view === t}
                  onClick={() => show(t)}
                >
                  {t}
                </button>
              ))}
            </div>
            {b.phases
              .filter(
                (p) =>
                  view === "Tümü" ||
                  (view === "Başardıklarımız") === (p.status === "Tamamlandı"),
              )
              .map((p) => (
                <article className={card} key={p.id + b.last_updated}>
                  <h2>
                    {p.blocker_open
                      ? "⚠ "
                      : p.status === "Tamamlandı"
                        ? "✓ "
                        : "● "}
                    {p.name}
                  </h2>
                  <p>
                    {p.status} · {p.owner} · {p.tier} · {p.done_sp}/
                    {p.baseline_sp + p.added_sp} puan
                  </p>
                  <p>{p.business_summary}</p>
                  {p.evidence_links.map((url) => (
                    <a
                      className="block text-blue-800 underline"
                      key={url}
                      href={url}
                    >
                      GitHub kaydı {url.split("/").pop()}
                    </a>
                  ))}
                  <details>
                    <summary>Aşamayı ve kalan günleri düzenle</summary>
                    <form
                      className="space-y-3"
                      onSubmit={submit((d) => ({
                        kind: "phase",
                        id: p.id,
                        done: +d.done,
                        owner: d.owner,
                        tier: d.tier,
                        blocked: !!d.blocked,
                        pert: estimate(d),
                        evidence: d.evidence,
                      }))}
                    >
                      {field("Sorumlu", "owner", p.owner)}
                      {field(
                        "Biten puan",
                        "done",
                        String(p.done_sp),
                        true,
                        "number",
                      )}
                      {select(
                        "Hazırlık düzeyi",
                        "tier",
                        ["Bronz", "Gümüş", "Altın"],
                        p.tier,
                      )}
                      <p>
                        Bronz · planlandı / Gümüş · doğrulandı / Altın · üretim
                        kontrolleri tamamlandı
                      </p>
                      <label>
                        <input
                          type="checkbox"
                          name="blocked"
                          defaultChecked={p.blocker_open}
                        />{" "}
                        Kritik engel açık
                      </label>
                      {estimates(p.pert)}
                      {field(
                        "GitHub kanıtı (puan artırırken zorunlu)",
                        "evidence",
                        "",
                        false,
                        "url",
                      )}
                      <button>Aşamayı kaydet</button>
                    </form>
                  </details>
                </article>
              ))}
          </>
        )}
        {tab === 4 && (
          <>
            <form
              key={scope.requestId || "new"}
              className={card}
              onChange={(e) =>
                simulate({
                  ...scope,
                  ...(Object.fromEntries(
                    new FormData(e.currentTarget),
                  ) as Record<string, string>),
                })
              }
              onSubmit={async (e) => {
                e.preventDefault();
                const d = Object.fromEntries(
                  new FormData(e.currentTarget),
                ) as Record<string, string>;
                if (
                  await send({
                    kind: "scope",
                    title: d.title,
                    reason: d.reason,
                    sp: +d.sp,
                    pert: estimate(d),
                    requestId: scope.requestId || "",
                  })
                ) {
                  simulate({});
                  open(3);
                }
              }}
            >
              <h2>Ek özellik ekle</h2>
              <p>Onaylayana kadar plan değişmez. Üç gün tahminini de girin.</p>
              {field("Başlık", "title", scope.title)}
              {field("Gerekçe", "reason", scope.reason)}
              {field("Ek iş puanı", "sp", scope.sp, true, "number")}
              {estimates(simPert as { o: number; m: number; p: number } | null)}
              {preview && (
                <div
                  aria-live="polite"
                  className="space-y-2 rounded-xl bg-blue-50 p-3"
                >
                  <b>
                    {pct(m.displayPct)} → {pct(preview.displayPct)} (
                    {fmt(preview.displayPct - m.displayPct)} puan)
                  </b>
                  {simPert &&
                    simPert.o !== null &&
                    simPert.m !== null &&
                    simPert.p !== null &&
                    simPert.o <= simPert.m &&
                    simPert.m <= simPert.p && (
                      <p>
                        Ek süre{" "}
                        {fmt((simPert.o + 4 * simPert.m + simPert.p) / 6)} gün
                      </p>
                    )}
                  {dates(preview)}
                </div>
              )}
              <button className="primary" disabled={!preview}>
                Onayla ve kapsama ekle
              </button>{" "}
              {scope.requestId && (
                <button type="button" onClick={() => simulate({})}>
                  İstekten vazgeç
                </button>
              )}
            </form>
            {b.scope_events.map((x) => (
              <p key={x.id} className={card}>
                {x.date.slice(0, 10)} · {x.title} · +{x.sp_delta} puan ·{" "}
                {x.approved_by} · {x.reason}
              </p>
            ))}
          </>
        )}
        {tab === 5 && (
          <ProjectHistory history={b.history} days={m.expectedDays} />
        )}
      </fieldset>
    </section>
  );
}
