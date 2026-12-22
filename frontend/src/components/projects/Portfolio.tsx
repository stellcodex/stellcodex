"use client";
import * as React from "react";
import Link from "next/link";
import { apiJson } from "@/lib/api/fetch";
type Profile = {
  name: string;
  company: string;
  role: string;
  bio: string;
  published: boolean;
  selected: string[];
};
type Data = {
  profile: Profile | null;
  slug: string | null;
  links: {
    id: string;
    token: string;
    name: string;
    expires: string;
    protected: boolean;
    permission: string;
  }[];
};
const empty: Profile = {
  name: "",
  role: "",
  company: "",
  bio: "",
  published: false,
  selected: [],
};
const style = "rounded-lg border border-slate-200 px-3 py-2";
export default function Portfolio({ slug }: { slug?: string }) {
  const [data, load] = React.useState<Data>(),
    [profile, edit] = React.useState(empty),
    [message, tell] = React.useState(""),
    [busy, lock] = React.useState(false);
  React.useEffect(() => {
    let alive = true;
    apiJson<Data>(
      slug ? "/portfolio/public/" + encodeURIComponent(slug) : "/portfolio/me",
      { cache: "no-store" },
    )
      .then((r) => {
        if (!alive) return;
        load(r);
        if (r.profile)
          edit({
            ...r.profile,
            selected:
              r.profile.selected?.filter((id) =>
                r.links.some((l) => l.id === id),
              ) || [],
          });
      })
      .catch(() => {
        if (alive)
          tell(slug ? "Bu portföy yayında değil." : "Profil yüklenemedi.");
      });
    return () => {
      alive = false;
    };
  }, [slug]);
  if (!data) return <p className="p-8">{message || "Yükleniyor…"}</p>;
  async function save() {
    lock(true);
    try {
      const r = await apiJson<{ slug: string }>("/portfolio/me", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(profile),
      });
      load({ ...data!, profile, slug: r.slug });
      tell(
        profile.published
          ? "Portföy yayında."
          : "Profil özel olarak kaydedildi.",
      );
    } catch {
      tell("Kaydedilemedi. Paylaşımları ve adınızı kontrol edin.");
    } finally {
      lock(false);
    }
  }
  const url =
    data.slug && data.profile?.published
      ? location.origin + "/p/" + data.slug
      : "";
  return (
    <main className="mx-auto grid w-full max-w-3xl gap-5 px-4 py-6 text-slate-900">
      <Link className="text-sm text-blue-700" href={slug ? "/" : "/projects"}>
        {slug ? "StellCodex" : "← Diskim"}
      </Link>
      <header className="rounded-2xl bg-slate-900 p-7 text-white">
        <p className="mb-4 text-xs uppercase tracking-widest text-cyan-200">
          StellCodex · Portföy
        </p>
        <h1 className="break-words text-3xl font-semibold">
          {profile.name || "Profilim"}
        </h1>
        <p className="mt-2 break-words text-cyan-100">
          {[profile.role, profile.company].filter(Boolean).join(" · ")}
        </p>
        <p className="mt-4 whitespace-pre-wrap break-words">{profile.bio}</p>
      </header>
      {!slug && (
        <fieldset disabled={busy} className="grid gap-3">
          {(["name", "role", "company", "bio"] as const).map((k, i) => (
            <label className="grid gap-1 text-sm" key={k}>
              {["Görünen ad", "Uzmanlık", "Firma", "Hakkımda"][i]}
              <textarea
                className={style}
                rows={i === 3 ? 3 : 1}
                maxLength={[80, 100, 100, 600][i]}
                value={profile[k]}
                onChange={(e) => edit({ ...profile, [k]: e.target.value })}
              />
            </label>
          ))}
        </fieldset>
      )}
      <h2 className="font-semibold">Çalışmalar</h2>
      {!slug && (
        <p className="text-sm">
          Diskim’den süreli bağlantı oluşturun. Yalnızca seçtiğiniz bağlantılar
          mevcut izinleriyle yayımlanır. Parolalı dosya adları da görünür. Tek
          indirmelik bağlantılar listelenmez.
        </p>
      )}
      {!data.links.length && <p>Gösterilecek çalışma yok.</p>}
      {data.links.map((l) => {
        const label = (
          <span className="min-w-0 break-all">
            {l.name}
            <small className="block text-slate-600">
              {l.protected ? "Parolalı · " : ""}
              {l.permission === "view" ? "3D önizleme" : "İndirme"} ·{" "}
              {new Date(l.expires).toLocaleString("tr")}
            </small>
          </span>
        );
        return slug ? (
          <Link className={style} key={l.token} href={"/s/" + l.token}>
            {label}
          </Link>
        ) : (
          <label key={l.id} className={style + " flex items-center gap-3"}>
            <input
              type="checkbox"
              disabled={busy}
              checked={profile.selected.includes(l.id)}
              onChange={(e) =>
                edit({
                  ...profile,
                  selected: e.target.checked
                    ? [...profile.selected, l.id]
                    : profile.selected.filter((x) => x !== l.id),
                })
              }
            />
            {label}
          </label>
        );
      })}
      {!slug && (
        <>
          <p className="text-xs">
            En fazla 24 çalışma. Portföyü kapatmak önceden verilen dosya
            bağlantılarını iptal etmez.
          </p>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              disabled={busy}
              checked={profile.published}
              onChange={(e) =>
                edit({ ...profile, published: e.target.checked })
              }
            />
            Profil ve seçili çalışmaları herkese aç
          </label>
          <button
            disabled={busy}
            className="rounded-xl bg-blue-700 p-3 text-white"
            onClick={save}
          >
            Profili kaydet
          </button>
          <p role="status">{message}</p>
          {url && (
            <div className="flex flex-wrap items-center gap-4">
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                className="text-blue-700"
              >
                Portföyü aç
              </a>
              <button
                className={style}
                onClick={() =>
                  navigator.clipboard
                    .writeText(url)
                    .then(() => tell("Kopyalandı."))
                    .catch(() => tell(url))
                }
              >
                Adresi kopyala
              </button>
            </div>
          )}
        </>
      )}
    </main>
  );
}
