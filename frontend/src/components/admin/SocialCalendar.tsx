"use client";
import { useState } from "react";
import { channelNames, type Post } from "@/lib/admin/social";
export default function SocialCalendar({
  rows,
}: {
  rows: Omit<Post, "upload">[];
}) {
  const [month, set] = useState(() => new Date());
  const year = month.getFullYear(),
    m = month.getMonth();
  const first = (new Date(year, m, 1).getDay() + 6) % 7;
  const days = new Date(year, m + 1, 0).getDate();
  const today = new Date().toDateString();
  return (
    <section className="rounded-xl border bg-white p-3">
      <div className="mb-4 flex items-center justify-between gap-2">
        <button
          className="rounded-lg border px-3 py-2"
          onClick={() => set(new Date(year, m - 1, 1))}
          aria-label="Önceki ay"
        >
          ←
        </button>
        <strong>
          {month.toLocaleString("tr-TR", { month: "long", year: "numeric" })}
        </strong>
        <button onClick={() => set(new Date())} className="text-blue-700">
          Bugün
        </button>
        <button
          className="rounded-lg border px-3 py-2"
          onClick={() => set(new Date(year, m + 1, 1))}
          aria-label="Sonraki ay"
        >
          →
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs">
        {["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"].map((x) => (
          <strong key={x}>{x}</strong>
        ))}
        {Array.from({ length: first + days }, (_, i) => {
          const day = i - first + 1;
          if (day < 1) return <span key={i} />;
          const date = new Date(year, m, day).toDateString();
          const posts = rows.filter(
            (p) => new Date(p.planned).toDateString() === date,
          );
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
              <span>{day}</span>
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
