"use client";

import { useId, useState } from "react";
import changes from "@/lib/admin/projectChanges.json";

type Snapshot = { date: string; scope: number; done: number };
type Props = { history: Snapshot[]; days: number | null };
type Change = {
  version: string;
  date: string;
  type: string;
  plain_summary: string;
  commit_ref: string;
};
const records: Change[] = [...(changes as Change[])].sort((a, b) =>
  b.date.localeCompare(a.date),
);
const versions = Array.from(new Set(records.map((r) => r.version)));
const types = Array.from(new Set(records.map((r) => r.type)));
const formatter = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const stamp = (date: string) => Date.parse(date.slice(0, 10) + "T00:00:00Z");
const label = (date: string) =>
  Number.isFinite(stamp(date)) ? formatter.format(stamp(date)) : date;
const field =
  "mt-1 block w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm text-slate-900 focus-visible:ring-2 focus-visible:ring-blue-600";

function Progress({ history, days }: Props) {
  const id = useId();
  const rows = history
    .map((row) => ({ ...row, t: stamp(row.date) }))
    .filter(
      (r) =>
        Number.isFinite(r.t) &&
        Number.isFinite(r.done) &&
        Number.isFinite(r.scope),
    )
    .sort((a, b) => a.t - b.t);
  const last = rows.at(-1);
  if (!last)
    return <p className="text-sm text-slate-600">Henüz ilerleme kaydı yok.</p>;
  const start = rows[0].t;
  const estimate =
    days !== null && Number.isFinite(days) && days > 0 && last.scope > last.done
      ? Math.max(last.t, stamp(new Date().toISOString())) +
        Math.ceil(days) * 86400000
      : last.t;
  const end = Number.isFinite(new Date(estimate).getTime()) ? estimate : last.t;
  const projected = end > last.t;
  const max = rows.reduce((v, r) => Math.max(v, r.scope, r.done), 1);
  const x = (t: number) =>
    start === end ? 280 : 54 + (452 * (t - start)) / (end - start);
  const y = (n: number) => 168 - (148 * n) / max;
  const line = (k: "scope" | "done") =>
    rows.map((r) => x(r.t) + "," + y(r[k])).join(" ");
  const info = projected
    ? "Kapsam sabit kalırsa tahmini bitiş " + formatter.format(end) + "."
    : last.done >= last.scope && last.scope > 0
      ? "Mevcut kapsam tamamlandı."
      : "Bitiş tahmini henüz yok.";
  return (
    <>
      <p className="text-sm text-slate-700">
        {label(last.date)} itibarıyla{" "}
        <strong>
          {last.scope} işten {last.done} tanesi tamamlandı.
        </strong>{" "}
        {info}
      </p>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-700">
        <li>■ Toplam kapsam</li>
        <li className="text-blue-800">● Tamamlanan</li>
        {projected && <li className="text-teal-800">┄ Tahmin</li>}
      </ul>
      <svg
        viewBox="0 0 540 204"
        className="mx-auto block w-full max-w-3xl"
        role="img"
        aria-labelledby={id}
      >
        <title id={id}>
          Kapsam ve tamamlanan iş sayısı. {info} Gerçek değerler aşağıdaki
          tabloda.
        </title>
        {Array.from(new Set([0, Math.round(max / 2), max])).map((n) => (
          <g key={n}>
            <line x1={54} x2={506} y1={y(n)} y2={y(n)} stroke="#e2e8f0" />
            <text
              x={46}
              y={y(n) + 5}
              textAnchor="end"
              fontSize={14}
              fill="#475569"
            >
              {n}
            </text>
          </g>
        ))}
        <polyline
          points={line("scope")}
          stroke="#334155"
          fill="none"
          strokeWidth={2}
        />
        <polyline
          points={line("done")}
          stroke="#1d4ed8"
          fill="none"
          strokeWidth={3}
        />
        {projected && (
          <g strokeDasharray="6 5" strokeWidth={2}>
            <line
              x1={x(last.t)}
              x2={x(end)}
              y1={y(last.scope)}
              y2={y(last.scope)}
              stroke="#64748b"
            />
            <line
              x1={x(last.t)}
              x2={x(end)}
              y1={y(last.done)}
              y2={y(last.scope)}
              stroke="#0f766e"
            />
          </g>
        )}
        {rows.map((r, i) => (
          <g key={i}>
            <title>
              {label(r.date)} · {r.done} / {r.scope}
            </title>
            <rect
              x={x(r.t) - 4}
              y={y(r.scope) - 4}
              width={8}
              height={8}
              fill="#334155"
            />
            <circle cx={x(r.t)} cy={y(r.done)} r={4} fill="#1d4ed8" />
          </g>
        ))}
        <text
          x={x(start)}
          y={193}
          textAnchor={start === end ? "middle" : "start"}
          fontSize={15}
          fill="#475569"
        >
          {formatter.format(start)}
        </text>
        {end > start && (
          <text
            x={x(end)}
            y={193}
            textAnchor="end"
            fontSize={15}
            fill="#475569"
          >
            {formatter.format(end)}
          </text>
        )}
      </svg>
      <details>
        <summary className="cursor-pointer text-sm font-medium text-blue-800">
          İlerleme tablosu ({rows.length})
        </summary>
        <table className="mt-2 w-full text-left text-sm">
          <caption className="sr-only">
            Tarihe göre gerçekleşen iş sayıları
          </caption>
          <thead>
            <tr>
              <th scope="col">Tarih</th>
              <th scope="col">Kapsam</th>
              <th scope="col">Tamamlanan</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-slate-200">
                <th scope="row" className="py-2 font-normal">
                  {label(r.date)}
                </th>
                <td>{r.scope}</td>
                <td>{r.done}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

export default function ProjectHistory(props: Props) {
  const [version, setVersion] = useState("");
  const [type, setType] = useState("");
  const [date, setDate] = useState("");
  const filtered = records.filter(
    (r) =>
      (!version || r.version === version) &&
      (!type || r.type === type) &&
      (!date || r.date.slice(0, 10) === date),
  );
  return (
    <div className="min-w-0 space-y-4 text-slate-900">
      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <h3 className="mb-2 text-lg font-semibold">Proje ilerlemesi</h3>
        <Progress {...props} />
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <h3 className="mb-3 text-lg font-semibold">Sürüm geçmişi</h3>
        <div className="grid gap-3 text-sm sm:grid-cols-3">
          <label className="min-w-0">
            Sürüm
            <select
              className={field}
              value={version}
              onChange={(e) => setVersion(e.target.value)}
            >
              <option value="">Tüm sürümler</option>
              {versions.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label className="min-w-0">
            Tarih
            <input
              className={field}
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <label className="min-w-0">
            Tür
            <select
              className={field}
              value={type}
              onChange={(e) => setType(e.target.value)}
            >
              <option value="">Tüm türler</option>
              {types.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="my-3 flex flex-wrap items-center justify-between gap-2 text-sm">
          <p role="status">
            {filtered.length
              ? filtered.length + " kayıt"
              : "Eşleşen kayıt yok."}
          </p>
          <button
            type="button"
            className="rounded px-1 py-2 font-medium text-blue-800 underline"
            onClick={() => {
              setVersion("");
              setType("");
              setDate("");
            }}
          >
            Filtreleri temizle
          </button>
        </div>
        <ol className="ml-1 border-l border-slate-200">
          {filtered.map((r, i) => (
            <li key={i} className="relative break-words pb-5 pl-4 last:pb-0">
              <span
                aria-hidden="true"
                className="absolute -left-1.5 top-1.5 h-3 w-3 rounded-full bg-blue-700"
              />
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <strong>{r.version}</strong>
                <time dateTime={r.date} className="text-slate-600">
                  {label(r.date)}
                </time>
                <span className="rounded bg-slate-100 px-2 py-1 text-xs">
                  {r.type}
                </span>
              </div>
              <p className="my-1 text-sm">{r.plain_summary}</p>
              {r.commit_ref && (
                <code className="break-all text-xs text-slate-600">
                  {r.commit_ref}
                </code>
              )}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
