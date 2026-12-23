import type { Model } from "./Viewport3D";
import type { Command } from "../core-engine/commands";
import { calculate, display, type DocumentBody } from "./engine";

export type Action =
  | "Shell"
  | "Sketch"
  | "Push"
  | "Pull"
  | "Extrude"
  | "Hole"
  | "Fillet"
  | "Chamfer"
  | "union"
  | "intersection";
export type Feature = {
  occurrence?: string | null;
  solid?: number | null;
  profile?: string | null;
  target?: string | null;
  x?: number | null;
  y?: number | null;
  action: Action;
  size: number;
  index: number;
};
export type PlateAction = "Height" | "Cut" | "Hole" | "Fillet" | "Chamfer";

export function plateStep(
  previous: Model,
  action: PlateAction,
  size: number,
): Model {
  if (!Number.isFinite(size) || size <= 0) throw Error("Ölçü pozitif olmalı");
  const next = { ...previous, action, size };
  switch (action) {
    case "Height":
      next.height = size;
      next.label = "İt/Çek · " + size.toFixed(2) + " mm";
      break;
    case "Cut":
      next.height -= size;
      next.label = "Kes · " + size + " mm";
      break;
    case "Hole":
      next.hole = true;
      next.diameter = size;
      next.label = "Delik · Ø" + size + " mm";
      break;
    default:
      next.corner = action;
      next.radius = size;
      next.label = action + " · " + size + " mm";
  }
  if (
    next.height < 1 ||
    next.height > 80 ||
    (next.diameter ?? 14) >= 44 ||
    (next.radius ?? 5) >= 22
  )
    throw Error("Ölçü plaka sınırlarının dışında");
  return next;
}
export function replayPlate(steps: Model[], index: number, size: number) {
  const result = steps.slice(0, index);
  for (let j = index; j < steps.length; j++) {
    const step = steps[j];
    if (!step.action || !result.length) throw Error("Eski adım düzenlenemiyor");
    try {
      result.push(
        plateStep(
          result[result.length - 1],
          step.action,
          j === index ? size : step.size!,
        ),
      );
    } catch {
      throw Error(j + 1 + ". işlem plaka sınırlarını aşıyor");
    }
  }
  return result;
}

export async function rebuild(
  body: DocumentBody,
  action: Action,
  size: number,
  edit?: number,
  run = calculate,
  target?: string,
  center?: { x: number; y: number },
  solid?: number,
) {
  if (!Number.isFinite(size) || size <= 0 || size > 1e9)
    throw Error("Geçersiz ölçü");
  const append = edit === undefined;
  if (
    append &&
    (body.result.topology?.solidCount ?? 0) > 1 &&
    solid === undefined
  )
    throw Error("Gövde seçin");
  const { features, source } = body;
  let last = 0;
  for (const f of features) {
    if (
      !Number.isInteger(f.index) ||
      f.index <= last ||
      f.index >= body.history.length ||
      !Number.isFinite(f.size) ||
      f.size <= 0 ||
      f.size > 1e9 ||
      ![
        "Sketch",
        "Shell",
        "Push",
        "Pull",
        "Extrude",
        "Hole",
        "union",
        "intersection",
        "Fillet",
        "Chamfer",
      ].includes(f.action) ||
      (body.result.format !== "step" &&
        [
          "Shell",
          "Sketch",
          "Push",
          "Pull",
          "Extrude",
          "Fillet",
          "Chamfer",
        ].includes(f.action)) ||
      (edit === f.index && f.action !== action)
    )
      throw Error("Geçersiz işlem geçmişi");
    last = f.index;
  }
  if (features.length && !source.length) throw Error("Kaynak eksik");
  const start = features[0]?.index ?? body.history.length;
  const history = body.history.slice(0, append ? body.history.length : start);
  const applied = append ? [...features] : [];
  if (!append && !features.some((f) => f.index === edit))
    throw Error("İşlem bulunamadı");
  const pending = append
    ? [
        {
          action,
          size,
          target,
          solid,
          occurrence:
            solid == null
              ? undefined
              : body.result.topology?.assembly?.ids[solid],
          ...center,
          profile: undefined,
        },
      ]
    : features.map((f) => (f.index === edit ? { ...f, size } : f));
  let bytes = append ? body.result.bytes : source;
  let result = body.result;
  for (const f of pending) {
    if (
      (f.x != null || f.y != null) &&
      (f.action !== "Hole" || !Number.isFinite(f.x) || !Number.isFinite(f.y))
    )
      throw Error("Delik konumu geçersiz");
    if (
      ["Push", "Pull", "Extrude"].includes(f.action) &&
      !f.target?.startsWith("face/plane/")
    )
      throw Error("Düz yüz seçimi gerekli");
    if (f.action === "Sketch" && (applied.length || !f.profile))
      throw Error("Çizim kaynağı eksik");
    if (f.action === "Shell" && !f.target?.startsWith("face/"))
      throw Error("Yüz seçin");
    if (
      (f.action === "Fillet" || f.action === "Chamfer") &&
      f.target &&
      !f.target.startsWith("edge/")
    )
      throw Error("Kenar seçin");
    const operation: Command["operation"] =
      f.action === "union" || f.action === "intersection"
        ? "Boolean"
        : f.action;
    const command = {
      operation,
      bodyId: body.name,
      id: crypto.randomUUID(),
      params: {
        ...(f.x != null && f.y != null ? { x: f.x, y: f.y } : {}),
        ...(f.occurrence ? { occurrence: f.occurrence } : {}),
        ...(f.solid != null ? { solid: f.solid } : {}),
        ...(f.profile ? { profile: f.profile } : {}),
        ...(f.target ? { target: f.target } : {}),
        diameter: f.size,
        size: f.size,
        mode: f.action,
      },
    };
    try {
      result = await run({ bytes, format: body.result.format, command });
    } catch {
      throw Error(
        applied.length +
          1 +
          ". komut (" +
          (f.profile ? JSON.parse(f.profile).method : f.action) +
          ") çalışmadı. Ölçüyü kontrol edin.",
      );
    }
    applied.push({ ...f, index: history.length });
    history.push(
      (f.solid != null ? "Gövde " + (f.solid + 1) + " · " : "") +
        (f.profile ? JSON.parse(f.profile).method : f.action) +
        " · " +
        f.size +
        " mm" +
        (f.x != null ? " · X " + f.x + " Y " + f.y : ""),
      ...result.reports,
    );
    if (history.length > 500) throw Error("500 geçmiş satırı sınırı");
    bytes = result.bytes;
  }
  return { ...display(body.name, result, history), features: applied, source };
}
