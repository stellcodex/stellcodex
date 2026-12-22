import { useState } from "react";
export default function FeatureSidebar({
  badge = "M",
  name,
  history,
  select,
  parameters,
  disabled,
  edit,
}: {
  badge?: string;
  name: string;
  history: string[];
  select: () => void;
  parameters: (number | undefined)[];
  disabled: boolean;
  edit: (index: number, value: number) => void;
}) {
  const [active, choose] = useState(-1);
  const [size, set] = useState("");
  return (
    <aside>
      <details open>
        <summary>Gövdeler</summary>
        <button onClick={select}>
          [{badge}] {name}
        </button>
      </details>
      <details open>
        <summary>İşlem Geçmişi</summary>
        {history.map((label, i) => (
          <p key={i}>
            {i + 1} · {label}
            {parameters[i] != null && (
              <button
                disabled={disabled}
                aria-label={i + 1 + ". işlemi düzenle"}
                onClick={() => {
                  choose(i);
                  set(String(parameters[i]));
                }}
              >
                Düzenle
              </button>
            )}
            {active === i && !disabled && (
              <span className="cad-edit">
                <input
                  aria-label="Yeni ölçü (mm)"
                  type="number"
                  min="0.01"
                  step=".01"
                  value={size}
                  onChange={(e) => set(e.target.value)}
                />{" "}
                mm
                <button
                  disabled={
                    !(Number(size) > 0) || Number(size) === parameters[i]
                  }
                  onClick={() => {
                    choose(-1);
                    edit(i, Number(size));
                  }}
                >
                  Yeniden çalıştır
                </button>
                <button onClick={() => choose(-1)}>Vazgeç</button>
              </span>
            )}
          </p>
        ))}
      </details>
    </aside>
  );
}
