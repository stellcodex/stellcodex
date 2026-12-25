"use client";
import { useState } from "react";
import { channelNames, type Post } from "@/lib/admin/social";
export default function SocialCalendar({
  rows,
}: {
  rows: Omit<Post, "upload">[];
}) {
  const dayMs = 86400000;
  const localDay = (ms: number) => Math.floor((ms + 3 * 3600000) / dayMs);
  const today = localDay(Date.now());
  const [focus, set] = useState(today);
  const [view, change] = useState("Ay");
  const month = new Date(focus * dayMs);
  const year = month.getUTCFullYear(),
    m = month.getUTCMonth();
  const monthly = view === "Ay",
    weekly = view === "Hafta";
  const start = monthly
    ? Date.UTC(year, m, 1) / dayMs
    : weekly
      ? focus - ((month.getUTCDay() + 6) % 7)
      : focus;
  const first = monthly ? (new Date(start * dayMs).getUTCDay() + 6) % 7 : 0;
  const days = monthly
    ? Date.UTC(year, m + 1, 1) / dayMs - start
    : weekly
      ? 7
      : 1;
  const move = (by: number) =>
    set(monthly ? Date.UTC(year, m + by, 1) / dayMs : focus + days * by);
  return (
    <section className="rounded-xl border bg-white p-3">
      <div className="mb-2 flex flex-wrap gap-2">
        {["Gün", "Hafta", "Ay"].map((v) => (
          <button
            key={v}
            aria-pressed={view === v}
            className="rounded px-3 py-2 aria-pressed:bg-blue-700 aria-pressed:text-white"
            onClick={() => change(v)}
          >
            {v}
          </button>
        ))}
        <small className="self-center">Türkiye saati</small>
      </div>
      <div className="mb-4 flex items-center justify-between gap-2">
        <button
          className="rounded-lg border px-3 py-2"
          onClick={() => move(-1)}
          aria-label="Önceki dönem"
        >
          ←
        </button>
        <strong>
          {month.toLocaleString("tr-TR", {
            timeZone: "UTC",
            month: "long",
            year: "numeric",
            day: monthly ? undefined : "numeric",
          })}
        </strong>
        <button onClick={() => set(today)} className="text-blue-700">
          Bugün
        </button>
        <button
          className="rounded-lg border px-3 py-2"
          onClick={() => move(1)}
          aria-label="Sonraki dönem"
        >
          →
        </button>
      </div>
      <div
        className={
          "grid gap-1 text-center text-xs " +
          (days === 1 ? "grid-cols-1" : "grid-cols-7")
        }
      >
        {days > 1 &&
          ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"].map((x) => (
            <strong key={x}>{x}</strong>
          ))}
        {Array.from({ length: first + days }, (_, i) => {
          const day = i - first + 1;
          if (day < 1) return <span key={i} />;
          const date = start + day - 1;
          const posts = rows.filter((p) => localDay(p.planned) === date);
          return (
            <div
              key={i}
              className={
                "min-h-16 min-w-0 rounded-md border p-1 sm:min-h-24 " +
                (date === today
                  ? "border-blue-600 bg-blue-50"
                  : "border-slate-200")
              }
            >
              <span>
                {monthly
                  ? day
                  : new Date(date * dayMs).toLocaleDateString("tr-TR", {
                      timeZone: "UTC",
                      day: "numeric",
                      month: "numeric",
                    })}
              </span>
              {posts.map((p) => (
                <a
                  key={p.id}
                  href={"#post-" + p.id}
                  title={p.text}
                  className={
                    "mt-1 block truncate rounded px-1 py-1 " +
                    (p.status === "draft"
                      ? "bg-amber-100 text-amber-950"
                      : p.status === "scheduled"
                        ? "bg-blue-100 text-blue-900"
                        : "bg-slate-100 text-slate-800")
                  }
                >
                  {channelNames[p.channel]} ·{" "}
                  {new Date(p.planned).toLocaleTimeString("tr-TR", {
                    timeZone: "Europe/Istanbul",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </a>
              ))}
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-xs">
        Sarı · Taslak　 Mavi · Zamanlandı　 Gri · İşlem kaydı　 Saat dilimi ·{" "}
        {Intl.DateTimeFormat().resolvedOptions().timeZone}
      </p>
    </section>
  );
}
