import { useState } from "react";
import { save, type DocumentBody } from "./engine";
import { rebuild, type Action } from "./history";
export default function Operations({
  body,
  apply,
  candidate,
  preview,
  busy,
  wait,
  warn,
}: {
  body: DocumentBody;
  apply: (v: DocumentBody) => void;
  candidate?: DocumentBody;
  preview: (v?: DocumentBody) => void;
  busy: boolean;
  wait: (v: boolean) => void;
  warn: (s: string) => void;
}) {
  const [size, set] = useState(4);
  const [action, choose] = useState<Action>("Hole");
  const step = body.result.format === "step";
  async function execute() {
    wait(true);
    warn("");
    try {
      preview(await rebuild(body, action, size));
    } catch (e) {
      warn(e instanceof Error ? e.message : "İşlem başarısız");
    } finally {
      wait(false);
    }
  }
  const changed =
    candidate?.history.findIndex((label, i) => label !== body.history[i]) ?? -1;
  return (
    <section>
      <strong>{step ? "OCCT" : "Manifold"}</strong>
      {candidate ? (
        <>
          <span>
            {body.result.after.toFixed(3)} → {candidate.result.after.toFixed(3)}{" "}
            mm³ · {candidate.history.slice(Math.max(0, changed)).join(" · ")}
          </span>
          <button
            disabled={busy}
            onClick={() => {
              apply(candidate);
              preview();
            }}
          >
            Uygula
          </button>
          <button disabled={busy} onClick={() => preview()}>
            İptal
          </button>
        </>
      ) : (
        <>
          <select
            aria-label="İşlem"
            disabled={busy}
            value={action}
            onChange={(e) => choose(e.target.value as Action)}
          >
            <option value="Hole">Merkez delik · Z</option>
            <option value="union">Silindirle birleştir</option>
            <option value="intersection">Silindirle kesişim</option>
            {step && (
              <>
                <option>Fillet</option>
                <option>Chamfer</option>
              </>
            )}
          </select>
          {action === "Fillet" || action === "Chamfer"
            ? "Tüm kenarlar · mm"
            : "Merkez Ø mm"}
          <input
            type="number"
            min="0.01"
            step=".01"
            disabled={busy}
            value={size || ""}
            onChange={(e) => set(Number(e.target.value))}
          />
          <button disabled={busy || size <= 0} onClick={execute}>
            Önizle
          </button>
          <button disabled={busy} onClick={() => save(body)}>
            İndir · {body.result.format.toUpperCase()}
          </button>
        </>
      )}
    </section>
  );
}
