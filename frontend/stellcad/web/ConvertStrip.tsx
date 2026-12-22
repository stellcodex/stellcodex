import type { Preview } from "../core-engine/io/preview";
import {
  profiles,
  type Material,
} from "../core-engine/validators/tolerance_engine";
export default function ConvertStrip({
  file,
  material,
  change,
}: {
  file: Preview;
  material: Material;
  change: (v: Material) => void;
}) {
  return (
    <section>
      <strong>STELLO-CONVERT ENGINE</strong>
      <span>
        {file.count} üçgen · Kaynak tahmini {file.origin}
      </span>
      <select
        aria-label="Malzeme"
        value={material}
        onChange={(e) => change(e.target.value as Material)}
      >
        {Object.keys(profiles).map((key) => (
          <option key={key}>{key}</option>
        ))}
      </select>
      {profiles[material][2]} · Yalnız önizleme
    </section>
  );
}
