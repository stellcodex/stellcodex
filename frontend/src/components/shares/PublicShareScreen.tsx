"use client";
import Link from "next/link";

import * as React from "react";
import { Canvas, useLoader } from "@react-three/fiber";
import { FileTools } from "../viewer/FileTools";
import { FlatView } from "../viewer/FlatView";
import { format } from "../viewer/format";
import { Bounds, OrbitControls } from "@react-three/drei";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import { RouteLoadingState } from "@/components/states/RouteLoadingState";
import { resolvePublicShare } from "@/lib/api/shares";
import { ApiError } from "@/lib/api/fetch";
import {
  mapPublicShareRecord,
  mapPublicShareTerminalState,
} from "@/lib/mappers/shareMappers";

import { PublicShareTerminalState } from "./PublicShareTerminalState";

export interface PublicShareScreenProps {
  token: string;
}

function ModelPreview({ url }: { url: string }) {
  function PublicModelScene({ modelUrl }: { modelUrl: string }) {
    const gltf = useLoader(GLTFLoader, modelUrl);
    const scene = React.useMemo(() => gltf.scene.clone(true), [gltf.scene]);

    return (
      <>
        <ambientLight intensity={0.9} />
        <directionalLight intensity={1.1} position={[6, 8, 6]} />
        <Bounds fit clip observe margin={1.25}>
          <primitive object={scene} />
        </Bounds>
        <OrbitControls makeDefault />
      </>
    );
  }

  return (
    <div className="h-[72vh] overflow-hidden rounded-[12px] border border-[#eeeeee] bg-white">
      <Canvas camera={{ position: [8, 8, 8], fov: 45 }}>
        <React.Suspense fallback={null}>
          <PublicModelScene modelUrl={url} />
        </React.Suspense>
      </Canvas>
    </div>
  );
}

export function PublicShareScreen({ token }: PublicShareScreenProps) {
  const [share, setShare] = React.useState<ReturnType<
    typeof mapPublicShareRecord
  > | null>(null);
  const [warn, tell] = React.useState("");
  const [state, setState] = React.useState<
    "locked" | "loading" | "valid" | "expired" | "revoked" | "invalid"
  >("loading");

  React.useEffect(() => {
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    setState("loading");
    void resolvePublicShare(token)
      .then((response) => {
        if (!active) return;
        const mapped = mapPublicShareRecord(response);
        const expire = () => {
          const left = Date.parse(mapped.expiresAt) - Date.now();
          if (left > 0) timer = setTimeout(expire, Math.min(left, 86400000));
          else setState("expired");
        };
        setShare(mapped);
        setState("valid");
        expire();
      })
      .catch((caughtError) => {
        if (caughtError instanceof ApiError) {
          setState(
            caughtError.status === 423
              ? "locked"
              : mapPublicShareTerminalState(caughtError.status),
          );
          return;
        }
        setState("invalid");
      });
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [token]);

  if (state === "locked")
    return (
      <form
        className="mx-auto mt-16 grid max-w-sm gap-4 rounded-xl border p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          const password = new FormData(e.currentTarget).get("password");
          try {
            const r = await fetch(
              "/api/v1/share/" + encodeURIComponent(token) + "/unlock",
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ password }),
              },
            );
            if (r.ok) location.reload();
            else
              tell(
                r.status === 429
                  ? "5 dakika sonra yeniden deneyin."
                  : "Parola yanlış veya bağlantı kapalı.",
              );
          } catch {
            tell("Bağlantı kurulamadı.");
          }
        }}
      >
        <strong>StellCodex · Parolalı paylaşım</strong>
        <input
          type="password"
          name="password"
          aria-label="Parola"
          placeholder="Parola"
          required
          className="rounded border p-2"
        />
        <button className="rounded bg-blue-700 text-white">Kilidi aç</button>
        <p role="alert">{warn}</p>
      </form>
    );
  if (state === "loading")
    return <RouteLoadingState title="Paylaşım açılıyor…" />;
  if (state === "expired")
    return (
      <PublicShareTerminalState
        description="Dosya sahibinden yeni bağlantı isteyin."
        title="Bağlantının süresi doldu"
      />
    );
  if (state === "revoked")
    return (
      <PublicShareTerminalState
        description="Erişim kapatıldı veya tek indirme hakkı kullanıldı."
        title="Paylaşım kaldırıldı"
      />
    );
  if (state === "invalid" || !share)
    return (
      <PublicShareTerminalState
        description="Bu bağlantı artık geçerli değil."
        title="Dosya bulunamadı"
      />
    );
  if (!share.canView && !share.canDownload) {
    return (
      <PublicShareTerminalState
        description="View access is not permitted for this share token."
        title="Access not permitted"
      />
    );
  }
  const name = share.originalFilename;
  const mode = format(name);
  const url = "/api/v1/share/" + encodeURIComponent(token) + "/content";
  return (
    <main className="min-h-screen bg-slate-100 p-3 text-slate-900 md:p-7">
      <div className="mx-auto max-w-6xl overflow-hidden rounded-xl border bg-white shadow-sm">
        <header className="flex flex-wrap items-center gap-4 p-4">
          <Link href="/" className="font-bold text-blue-700">
            StellCodex
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="break-all font-semibold">{name}</h1>
            <p className="text-xs text-slate-500">
              {new Date(share.expiresAt).toLocaleString("tr")} tarihine kadar
              geçerli
            </p>
          </div>
          {share.canDownload && (
            <a
              download={name}
              href={url}
              className="rounded-lg bg-blue-700 px-4 py-3 text-white"
            >
              Dosyayı indir
            </a>
          )}
        </header>
        <div className="h-[72dvh] min-h-96">
          {share.permission === "once" ? (
            <p className="p-6">
              Tek indirme hakkı var. İndirme başladığında bağlantı kapanır.
              Kesinti durumunda yeni bağlantı gerekir.
            </p>
          ) : share.gltfUrl ? (
            <ModelPreview url={share.gltfUrl} />
          ) : share.canDownload &&
            mode &&
            ["image", "pdf", "drawing"].includes(mode) ? (
            <FlatView key={token} id={token} name={name} shared={url} />
          ) : share.canDownload &&
            mode &&
            ["video", "audio", "archive", "office", "text"].includes(mode) ? (
            <FileTools
              key={token}
              id={token}
              name={name}
              mode={mode}
              shared={url}
            />
          ) : (
            <p className="p-6">Bu biçim için web önizlemesi yok.</p>
          )}
        </div>
      </div>
    </main>
  );
}
