import { useState } from "react";
import { save, type DocumentBody } from "./engine";
import { rebuild, type Action } from "./history";
export default function Operations({
  action,
  choose,
  size,
  set,
  target,
  solid,
  body,
  apply,
  candidate,
  preview,
  busy,
  wait,
  warn,
}: {
  action: Action;
  choose: (v: Action) => void;
  size: number;
  set: (v: number) => void;
  target?: string;
  solid?: number;
  body: DocumentBody;
  apply: (v: DocumentBody) => void;
  candidate?: DocumentBody;
  preview: (v?: DocumentBody) => void;
  busy: boolean;
  wait: (v: boolean) => void;
  warn: (s: string) => void;
}) {
  const [x, setX] = useState(""),
    [y, setY] = useState("");
  const plane = target?.startsWith("face/plane/");
  const edge = target?.startsWith("edge/");

  const stretch =
    action === "Pull" ||
    action === "Push" ||
    action === "Shell" ||
    action === "Extrude";
  const round = action === "Fillet" || action === "Chamfer";
  const step = body.result.format === "step";
  async function execute() {
    wait(true);
    warn("");
    try {
      const positioned = action === "Hole" && (x !== "" || y !== "");
      if (positioned && (!x || !y)) throw Error("X ve Y birlikte girilmeli");
      preview(
        await rebuild(
          body,
          action,
          size,
          undefined,
          undefined,
          stretch || (edge && round) ? target : undefined,
          positioned ? { x: Number(x), y: Number(y) } : undefined,
          solid,
        ),
      );
    } catch (e) {
      warn(e instanceof Error ? e.message : "İşlem başarısız");
    } finally {
      wait(false);
    }
  }
  const changed =
    candidate?.history.findIndex((label, i) => label !== body.history[i]) ?? -1;
  const needSolid =
    (body.result.topology?.solidCount ?? 0) > 1 && solid == null;
  const Container = target ? "nav" : "section";
  return (
    <Container>
      <strong>
        {step ? "OCCT" : "Manifold"}
        {solid != null
          ? " · Gövde " + (solid + 1)
          : needSolid
            ? " · Gövde seçin"
            : ""}
      </strong>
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
            <option value="Hole">Delik · Z</option>
            <option value="union">Silindirle birleştir</option>
            <option value="intersection">Silindirle kesişim</option>
            {step && (
              <>
                {plane && (
                  <>
                    <option value="Pull">Çek</option>
                    <option value="Push">İt</option>
                    <option value="Extrude">Ekstrüzyon</option>
                    <option value="Shell">Kabuk</option>
                  </>
                )}
                <option value="Fillet">Radyüs</option>
                <option value="Chamfer">Pah</option>
              </>
            )}
          </select>
          {stretch
            ? "Seçili yüz · mm"
            : round
              ? edge
                ? "Seçili kenar · mm"
                : "Tüm kenarlar · mm"
              : "Ø mm"}
          {action === "Hole" && (
            <>
              {(["X", "Y"] as const).map((axis) => (
                <input
                  key={axis}
                  type="number"
                  step="any"
                  disabled={busy}
                  aria-label={"Delik " + axis + " (mm)"}
                  placeholder={axis + " merkez"}
                  value={axis === "X" ? x : y}
                  onChange={(e) => (axis === "X" ? setX : setY)(e.target.value)}
                />
              ))}
            </>
          )}
          <input
            type="number"
            aria-label="İşlem ölçüsü (mm)"
            min="0.01"
            step=".01"
            disabled={busy}
            value={size || ""}
            onChange={(e) => set(Number(e.target.value))}
          />
          <button
            disabled={
              busy ||
              !!body.result.topology?.assemblyWarning ||
              needSolid ||
              size <= 0
            }
            onClick={execute}
          >
            Önizle
          </button>
          <button disabled={busy} onClick={() => save(body)}>
            İndir · {body.result.format.toUpperCase()}
          </button>
        </>
      )}
    </Container>
  );
}
