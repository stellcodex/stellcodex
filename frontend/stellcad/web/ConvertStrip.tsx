import type { DocumentBody as Preview } from "./engine";
import {
  profiles,
  type Material,
} from "../core-engine/validators/tolerance_engine";
export default function ConvertStrip({
  convert,
  file,
  material,
  change,
  busy,
}: {
  file: Preview;
  convert: () => void;
  material: Material;
  busy: boolean;
  change: (v: Material) => void;
}) {
  return (
    <section className="cad-convert">
      <strong>Dönüştür</strong>
      <button
        disabled={
          busy ||
          (file.result.editable &&
            file.result.format !== "step" &&
            file.count > 500)
        }
        onClick={convert}
      >
        {file.result.editable
          ? file.result.format === "step"
            ? "STL önizle"
            : "Fasetli STEP (≤500)"
          : "Onarım önizle"}
      </button>
      <span>
        {file.result.topology?.solidCount
          ? file.result.topology.solidCount + " katı · "
          : ""}
        {file.count} üçgen · Kaynak tahmini {file.origin}
      </span>
      <select
        disabled={busy}
        aria-label="Malzeme"
        value={material}
        onChange={(e) => change(e.target.value as Material)}
      >
        {Object.keys(profiles).map((key) => (
          <option key={key}>{key}</option>
        ))}
      </select>
      {profiles[material][2]}
    </section>
  );
}
