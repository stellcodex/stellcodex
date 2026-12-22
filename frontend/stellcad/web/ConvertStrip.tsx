import type { DocumentBody as Preview } from "./engine";
import {
  profiles,
  type Material,
} from "../core-engine/validators/tolerance_engine";
export default function ConvertStrip({
  file,
  material,
  change,
  busy,
}: {
  file: Preview;
  material: Material;
  busy: boolean;
  change: (v: Material) => void;
}) {
  return (
    <section>
      <strong>STELLO-CONVERT ENGINE</strong>
      <span>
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
