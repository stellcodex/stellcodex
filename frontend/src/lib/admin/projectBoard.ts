import { z } from "zod";
const clean = z
  .string()
  .trim()
  .max(600)
  .refine(
    (v) =>
      !/(?:bearer|password|parola|şifre|token|api.?key)\s*[:= ]\s*\S+|[\w.+-]+@[\w.-]+\.\w+|:\/\/[^/ ]+@|gh[pous]_|github_pat_|AKIA[A-Z0-9]{16}|BEGIN [A-Z ]*PRIVATE KEY|ssh-(rsa|ed25519)|\b(?:\d{1,3}\.){3}\d{1,3}\b|\b(?:\d[ -]?){13,19}\b|\.env\b|sk-[\w-]{12}/i.test(
        v,
      ),
  );
const req = clean.refine(Boolean);
const num = z.number().min(0).max(10000);
const pert = z
  .object({ o: num, m: num, p: num })
  .refine((t) => t.o <= t.m && t.m <= t.p && t.p > 0);
const base = { title: req, category: req, priority: req };
const note = { what_i_did: req, stopped_at: req, next_step: req };
const request = {
  ...base,
  description: req,
  expected_outcome: clean,
  target_deadline: z.union([z.literal(""), z.iso.date()]),
  related_phase_id: clean,
  attachment_or_ref: clean,
};
const idea = {
  ...base,
  problem_observed: req,
  recommendation: req,
  expected_gain: req,
  estimated_cost_note: req,
  linked_phase_ids: z.array(req).max(20),
};
const actions = z.enum([
  "Başladım",
  "Devrediyorum",
  "Devraldım",
  "Tamamladım",
  "Takıldım",
]);
const decisions = z.enum(["Onaylandı", "Ertelendi", "Uygulandı"]);
const states = z.enum([
  "Açık",
  "Üstlenildi",
  "Yapılıyor",
  "Tamamlandı",
  "Ertelendi",
]);
export const command = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("note"), id: req, action: actions, ...note }),
  z.object({ kind: z.literal("request"), ...request }),
  z.object({ kind: z.literal("assign"), id: req, status: states }),
  z.object({ kind: z.literal("idea"), ...idea }),
  z.object({
    kind: z.literal("decide"),
    id: req,
    status: decisions,
    owner_decision_note: clean,
  }),
  z.object({ kind: z.literal("speed"), velocity: num.positive().nullable() }),
  z.object({
    kind: z.literal("scope"),
    title: req,
    reason: req,
    sp: num.positive(),
    pert,
    requestId: clean,
  }),
  z.object({
    kind: z.literal("phase"),
    id: req,
    done: num,
    owner: req,
    blocked: z.boolean(),
    pert: pert.nullable(),
    tier: z.enum(["Bronz", "Gümüş", "Altın"]),
    evidence: clean.refine(
      (v) =>
        !v ||
        /^https:\/\/github\.com\/stellcodex\/stellcodex\/(pull|commit|actions\/runs)\/[a-f0-9]+$/.test(
          v,
        ),
    ),
  }),
]);
export const envelope = z.object({
  actor: req,
  revision: z.string().max(150),
  action: command,
});
const phase = z.object({
  id: req,
  name: req,
  baseline_sp: num,
  added_sp: num,
  done_sp: num,
  owner: req,
  tier: req,
  blocker_open: z.boolean(),
  pert: pert.nullable(),
  business_summary: req,
  evidence_links: z.array(clean),
  exception_expires_at: z.iso.date().nullable(),
  status: req,
});
const stamp = { id: req, created_at: req };
export const schema = z.object({
  baseline_date: req,
  last_updated: req,
  velocity_sp_per_day: num.nullable(),
  phases: z.array(phase),
  history: z.array(
    z.object({ date: req, scope: z.number(), done: z.number() }),
  ),
  scope_events: z.array(
    z.object({
      id: req,
      date: req,
      title: req,
      sp_delta: num,
      pert_delta: pert,
      reason: req,
      approved_by: req,
    }),
  ),
  handoff_board: z.array(
    z.object({
      ...stamp,
      ...note,
      agent_identity: req,
      phase_id: req,
      action_type: actions,
      status: req,
    }),
  ),
  owner_requests: z.array(
    z.object({
      ...stamp,
      ...request,
      updated_at: req,
      status: states,
      assigned_to: clean,
      converted_scope_event_id: clean,
    }),
  ),
  acceleration_recommendations: z.array(
    z.object({
      ...stamp,
      ...idea,
      created_by: req,
      status: req,
      owner_decision_note: clean,
    }),
  ),
});
export type Board = z.infer<typeof schema>;
const date = "2027-01-01";
export function initial(): Board {
  const phases = [
    [
      "cad",
      "Montaj görüntüleyicisi",
      "Canlı sürümde beş dosya yayınla eşleşti.",
    ],
    [
      "copy",
      "Yerel veritabanı kopyası",
      "919 kayıt ve 34 tablo geri yüklendi.",
    ],
    ["objects", "CAD dosya kontrolü", "150 dosyanın boyutu doğrulandı."],
    [
      "backup",
      "AWS kalıcı kurtarma kopyası",
      "Geçici prova geçti. Kalıcı kopyanın geri yüklenmesi bekleniyor.",
    ],
    [
      "merge",
      "Veri birleştirme",
      "Hedef ve farklı dosya kimlikleri doğrulanmalı.",
    ],
  ].map(([id, name, business_summary], i) => ({
    id,
    name,
    business_summary,
    baseline_sp: 1,
    added_sp: 0,
    done_sp: i < 3 ? 1 : 0,
    blocker_open: i >= 3,
    status: i < 3 ? "Tamamlandı" : "Engelli",
    tier: i < 3 ? "Gümüş" : "Bronz",
    pert: null,
    owner: "Codex",
    exception_expires_at: null,
    evidence_links:
      i === 0 ? ["https://github.com/stellcodex/stellcodex/pull/214"] : [],
  }));
  return schema.parse({
    phases,
    baseline_date: date,
    last_updated: date,
    velocity_sp_per_day: null,
    history: [{ date, scope: 5, done: 3 }],
    scope_events: [],
    handoff_board: [
      {
        id: "first",
        created_at: date,
        phase_id: "backup",
        agent_identity: "Codex",
        action_type: "Takıldım",
        status: "Devredildi",
        what_i_did:
          "AWS geri yükleme provasını ve CAD dosyalarını kontrol ettim.",
        stopped_at: "Kalıcı AWS yedeği doğrulanmadı.",
        next_step:
          "Kalıcı yedeği ayrı ortamda geri yükleyip kayıtları karşılaştır.",
      },
    ],
    owner_requests: [
      {
        id: "merge-request",
        created_at: date,
        updated_at: date,
        title: "Neon ve AWS kayıtlarını kayıpsız birleştir",
        description: "Kasa ve dosya sahiplerini koru. Ek harcama yapma.",
        category: "Altyapı",
        priority: "Yüksek",
        related_phase_id: "merge",
        expected_outcome: "Kayıp ve çakışma olmaması",
        target_deadline: "",
        attachment_or_ref: "",
        status: "Açık",
        assigned_to: "",
        converted_scope_event_id: "merge",
      },
    ],
    acceleration_recommendations: [
      {
        id: "check",
        created_at: date,
        created_by: "Codex",
        category: "Otomasyon",
        priority: "Yüksek",
        title: "Yedek kontrolünü eşitlemeye bağla",
        problem_observed: "Dosya boyutu ve içerik denetimi elle yapılıyor.",
        recommendation:
          "Her yerel kopyadan sonra sıkıştırılmış dosyaları açarak karşılaştır.",
        expected_gain: "Elle kontrol azalır. Süre ölçülmedi.",
        estimated_cost_note: "Mevcut bilgisayar. Ek bütçe ayrılmadı.",
        linked_phase_ids: ["copy"],
        status: "Karar bekliyor",
        owner_decision_note: "",
      },
    ],
  });
}
export function change(
  b: Board,
  { actor, action: a }: z.infer<typeof envelope>,
) {
  const now = new Date().toISOString(),
    id = crypto.randomUUID(),
    stamp = { id, created_at: now };
  function log(
    phase_id: string,
    action_type: z.infer<typeof actions>,
    n: { what_i_did: string; stopped_at: string; next_step: string },
  ) {
    b.handoff_board.unshift({
      ...n,
      ...stamp,
      agent_identity: actor,
      phase_id,
      action_type,
      status:
        action_type === "Tamamladım"
          ? "Bitti"
          : action_type === "Devrediyorum"
            ? "Devredildi"
            : "Aktif",
    });
  }
  if (a.kind === "speed") b.velocity_sp_per_day = a.velocity;
  if (a.kind === "request")
    b.owner_requests.unshift({
      ...a,
      ...stamp,
      updated_at: now,
      status: "Açık",
      assigned_to: "",
      converted_scope_event_id: "",
    });
  if (a.kind === "idea")
    b.acceleration_recommendations.unshift({
      ...a,
      ...stamp,
      created_by: actor,
      status: "Karar bekliyor",
      owner_decision_note: "",
    });
  if (a.kind === "decide")
    Object.assign(b.acceleration_recommendations.find((x) => x.id === a.id)!, {
      status: a.status,
      owner_decision_note: a.owner_decision_note,
    });
  if (a.kind === "assign") {
    const r = b.owner_requests.find((x) => x.id === a.id)!;
    r.status = a.status;
    r.updated_at = now;
    if (["Üstlenildi", "Yapılıyor"].includes(a.status)) r.assigned_to = actor;
    log(
      r.related_phase_id || r.id,
      a.status === "Tamamlandı"
        ? "Tamamladım"
        : a.status === "Ertelendi"
          ? "Devrediyorum"
          : "Devraldım",
      {
        what_i_did: r.title,
        stopped_at: a.status,
        next_step:
          a.status === "Tamamlandı" ? "Sonucu kontrol et" : r.description,
      },
    );
  }
  if (a.kind === "scope") {
    if (a.requestId) {
      const r = b.owner_requests.find((x) => x.id === a.requestId)!;
      if (r.converted_scope_event_id) throw Error();
      r.converted_scope_event_id = id;
      r.related_phase_id = id;
      r.updated_at = now;
    }
    b.scope_events.unshift({
      id,
      date: now,
      title: a.title,
      reason: a.reason,
      approved_by: actor,
      sp_delta: a.sp,
      pert_delta: a.pert,
    });
    b.phases.push({
      id,
      name: a.title,
      business_summary: a.reason,
      baseline_sp: 0,
      added_sp: a.sp,
      done_sp: 0,
      owner: actor,
      tier: "Bronz",
      pert: a.pert,
      status: "Planlandı",
      blocker_open: false,
      exception_expires_at: null,
      evidence_links: [],
    });
  }
  if (a.kind === "phase" || a.kind === "note") {
    const p = b.phases.find((x) => x.id === a.id)!;
    const total = p.baseline_sp + p.added_sp;
    if (a.kind === "phase") {
      if (a.done > total) throw Error();
      Object.assign(p, {
        done_sp: a.done,
        owner: a.owner,
        blocker_open: a.blocked,
        tier: a.tier,
        pert: a.pert,
      });
      if (a.evidence && !p.evidence_links.includes(a.evidence))
        p.evidence_links.push(a.evidence);
    } else {
      log(p.id, a.action, a);
      if (a.action !== "Devrediyorum") p.owner = actor;
      if (a.action === "Takıldım") p.blocker_open = true;
      if (a.action === "Tamamladım") {
        if (p.blocker_open) throw Error();
        p.done_sp = total;
      }
    }
    p.status = p.blocker_open
      ? "Engelli"
      : p.done_sp === total
        ? "Tamamlandı"
        : "Yapılıyor";
  }
  const scope = b.phases.reduce((s, p) => s + p.baseline_sp + p.added_sp, 0),
    done = b.phases.reduce((s, p) => s + p.done_sp, 0);
  const prev = b.history[b.history.length - 1];
  if (scope !== prev.scope || done !== prev.done)
    b.history.push({ date: now, scope, done });
  return schema.parse({ ...b, last_updated: now });
}
