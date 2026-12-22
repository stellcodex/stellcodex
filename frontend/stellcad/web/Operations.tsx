import { useState } from "react";
import { calculate, display, save, type DocumentBody } from "./engine";
import type { Command } from "../core-engine/commands";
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
  const [action, choose] = useState("Hole");
  const step = body.result.format === "step";
  async function execute() {
    wait(true);
    warn("");
    try {
      const { bytes, format } = body.result;
      const operation: Command["operation"] =
        action === "Hole" || action === "Fillet" || action === "Chamfer"
          ? action
          : "Boolean";
      const command = {
        operation,
        bodyId: body.name,
        id: crypto.randomUUID(),
        params: { diameter: size, size, mode: action },
      };
      const result = await calculate({ bytes, format, command });
      preview(
        display(body.name, result, [
          ...body.history,
          action + " · " + size + " mm",
          ...result.reports,
        ]),
      );
    } catch (e) {
      warn(e instanceof Error ? e.message : "İşlem başarısız");
    } finally {
      wait(false);
    }
  }
  return (
    <section>
      <strong>{step ? "OCCT" : "Manifold"}</strong>
      {candidate ? (
        <>
          <span>
            {candidate.result.before.toFixed(3)} →{" "}
            {candidate.result.after.toFixed(3)} mm³ ·{" "}
            {candidate.history.slice(body.history.length).join(" · ")}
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
            onChange={(e) => choose(e.target.value)}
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
